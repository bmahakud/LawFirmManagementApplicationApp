"""Synthetic offline edit-policy regression tests; no paid HTTP calls."""
from unittest.mock import patch
from django.test import override_settings
from rest_framework.test import APITestCase
from clients.models import Client
from accounts.models import UserFirmRole
from cases.models import Case
from firms.models import Branch
from .test_confirmation import ConfirmHelpers


@override_settings(COURT_IMPORT_RATE='1000/min', ECOURTSINDIA_ENABLED=False)
class ImportedEditTests(ConfirmHelpers, APITestCase):
    def setUp(self):
        super().setUp()
        result = self.confirm(self.prepare(), client_id=None, representing=None, assigned_advocate_id=None, branch_id=None)
        self.assertEqual(result.status_code, 201, result.data)
        self.case = Case.objects.get(pk=result.data['case_id'])
        self.url = f'/api/cases/cases/{self.case.pk}/'
        self.source = self.case.court_import_provenance.original_court_fields

    def options(self, **params):
        return self.client.get(self.url + 'import-options/', params)

    def edit_body(self, **extra):
        return {'represented_party': {'side': 'petitioner', 'index': 0, 'source_version': self.options().data['source_version']},
                'assigned_advocate': str(self.advocate.pk), 'branch': str(self.branch.pk), **extra}

    def save_case(self, **extra):
        return self.client.patch(self.url, self.edit_body(**extra), format='json')

    def test_options_do_not_create_client_and_all_parties_are_available(self):
        count = Client.objects.count()
        result = self.options()
        self.assertEqual(result.status_code, 200)
        self.assertEqual(len(result.data['parties']), 3)
        self.assertEqual(Client.objects.count(), count)
        self.assertTrue(result.data['mapping_issues'])

    def test_create_minimal_client_only_on_save_and_preserve_source(self):
        count = Client.objects.count()
        result = self.save_case(description='Private notes', advocate_ref_no='REF-17')
        self.assertEqual(result.status_code, 200, result.data)
        self.case.refresh_from_db()
        self.assertEqual(Client.objects.count(), count + 1)
        self.assertEqual(self.case.client.get_full_name().strip(), 'Synthetic Petitioner Alpha')
        self.assertEqual(self.case.client.phone_number, '')
        self.assertEqual(self.case.branch, self.branch)
        self.assertEqual(self.case.description, 'Private notes')
        self.assertEqual(self.case.court_import_provenance.original_court_fields, self.source)
        self.assertEqual(Case.objects.count(), 1)
        self.assertEqual(self.save_case().status_code, 200)
        self.assertEqual(Client.objects.count(), count + 1)

    def test_link_existing_normalized_name_and_no_other_tenant_link(self):
        existing = Client.objects.create(firm=self.firm, first_name='SYNTHETIC', last_name=' Petitioner  Alpha ', assigned_advocate=self.advocate)
        Client.objects.create(firm=self.other_firm, first_name='Synthetic Petitioner Alpha')
        count = Client.objects.count()
        result = self.save_case()
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['client'], str(existing.pk))
        self.assertEqual(Client.objects.count(), count)

    def test_ambiguous_clients_require_selection(self):
        one = Client.objects.create(firm=self.firm, first_name='Synthetic Petitioner Alpha', assigned_advocate=self.advocate)
        Client.objects.create(firm=self.firm, first_name='Synthetic Petitioner Alpha', assigned_advocate=self.advocate)
        self.assertEqual(self.save_case().status_code, 400)
        self.assertEqual(self.save_case(client=str(one.pk)).status_code, 200)

    def test_arbitrary_client_and_stale_source_rejected(self):
        self.assertEqual(self.save_case(client=str(self.existing_client.pk)).status_code, 400)
        body = self.edit_body(); body['represented_party']['source_version'] = 'stale'
        self.assertEqual(self.client.patch(self.url, body, format='json').status_code, 400)
        self.assertIsNone(Case.objects.get(pk=self.case.pk).client)

    def test_invalid_party_and_assignment_rejected(self):
        body = self.edit_body(); body['represented_party']['index'] = 400
        self.assertEqual(self.client.patch(self.url, body, format='json').status_code, 400)
        self.assertEqual(self.save_case(assigned_advocate=str(self.other_owner.pk)).status_code, 400)
        self.assertEqual(self.save_case(assigned_paralegal=str(self.owner.pk)).status_code, 400)
        other = Branch.objects.create(firm=self.other_firm, branch_name='Foreign')
        self.assertEqual(self.save_case(branch=str(other.pk)).status_code, 400)

    def test_admin_and_owner_self_require_legal_registration(self):
        self.assertNotIn(str(self.owner.pk), [row['id'] for row in self.options().data['advocates']])
        self.owner.bar_council_registration = 'SYN-REG'; self.owner.save()
        self.assertIn(str(self.owner.pk), [row['id'] for row in self.options().data['advocates']])
        self.assertEqual(self.save_case(assigned_advocate=str(self.owner.pk)).status_code, 200)

    def as_owner(self, user):
        self.case.created_by = user; self.case.creator_role = user.user_type; self.case.save()
        self.client.force_authenticate(user)

    def test_admin_branch_scope_and_self_eligibility(self):
        self.as_owner(self.admin)
        self.admin.bar_council_registration = 'SYN-ADMIN'; self.admin.save()
        self.assertIn(str(self.admin.pk), [row['id'] for row in self.options().data['advocates']])
        branch = Branch.objects.create(firm=self.firm, branch_name='Elsewhere')
        other = self.user('other-advocate', 'advocate', self.firm)
        UserFirmRole.objects.filter(user=other, firm=self.firm).update(branch=branch)
        self.assertEqual(self.save_case(assigned_advocate=str(other.pk)).status_code, 400)
        result = self.save_case(assigned_advocate=str(self.admin.pk))
        self.assertEqual(result.status_code, 200, result.data)

    def test_advocate_forced_self_and_single_branch_auto_selected(self):
        self.as_owner(self.advocate)
        opts = self.options().data
        self.assertTrue(opts['advocate_locked'])
        self.assertEqual(opts['branch_id'], str(self.branch.pk))
        result = self.save_case(assigned_advocate=None, branch=None)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(str(result.data['assigned_advocate']), str(self.advocate.pk))
        self.assertEqual(self.save_case(assigned_advocate=str(self.owner.pk)).status_code, 400)

    def test_unassigned_advocate_can_choose_permitted_branch_and_resets_wrong_branch(self):
        second = Branch.objects.create(firm=self.firm, branch_name='Second')
        unassigned = self.user('unassigned', 'advocate', self.firm)
        opts = self.options(advocate=str(unassigned.pk)).data
        self.assertEqual(len(opts['branches']), 2)
        self.assertEqual(self.save_case(assigned_advocate=str(unassigned.pk), branch=str(second.pk)).status_code, 200)
        self.assertEqual(self.options(advocate=str(self.advocate.pk), branch=str(second.pk)).status_code, 400)

    def test_other_tenant_view_only_and_expired_subscription(self):
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.options().status_code, 404)
        self.client.force_authenticate(self.admin)
        self.assertIn(self.options().status_code, (403, 404))
        self.client.force_authenticate(self.owner)
        self.firm.is_active = False; self.firm.save()
        self.assertEqual(self.options().status_code, 403)

    def test_rollback_client_creation_when_case_save_fails(self):
        count = Client.objects.count()
        body = self.edit_body()
        with patch('cases.court_import.editing.Case.save', side_effect=RuntimeError('synthetic rollback')):
            with self.assertRaises(RuntimeError):
                self.client.patch(self.url, body, format='json')
        self.assertEqual(Client.objects.count(), count)
        self.case.refresh_from_db()
        self.assertIsNone(self.case.client)

    def test_respondent_sets_opposite_counsel_without_mutating_parties(self):
        body = self.edit_body(); body['represented_party']['side'] = 'respondent'
        result = self.client.patch(self.url, body, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data['opposing_counsel'], 'Synthetic Counsel Delta')
        self.assertEqual(result.data['petitioner_name'], self.case.petitioner_name)

    def test_malformed_party_and_invalid_options_are_validation_errors(self):
        for value in ['wrong', [], {'side': 'petitioner', 'index': -1, 'source_version': 'x'}]:
            result = self.client.patch(self.url, {'represented_party': value}, format='json')
            self.assertEqual(result.status_code, 400)
        self.assertEqual(self.options(advocate='invalid-uuid').status_code, 400)

    def test_solo_client_isolation_and_optional_fields(self):
        self.case.firm = None; self.case.solo_advocate = self.solo
        self.case.created_by = self.solo; self.case.creator_role = 'advocate'; self.case.save()
        self.client.force_authenticate(self.solo)
        result = self.save_case(assigned_advocate=None, branch=None, description='', advocate_ref_no=None)
        self.assertEqual(result.status_code, 200, result.data)
        self.case.refresh_from_db()
        self.assertIsNone(self.case.client.firm_id)
        self.assertEqual(self.case.client.assigned_advocate_id, self.solo.pk)
        self.assertIsNone(self.case.advocate_ref_no)

    def test_same_name_outside_admin_branch_is_not_duplicated(self):
        self.as_owner(self.admin)
        outside = self.user('outside-branch', 'advocate', self.firm)
        Client.objects.create(firm=self.firm, first_name='Synthetic Petitioner Alpha', assigned_advocate=outside)
        count = Client.objects.count()
        result = self.save_case()
        self.assertEqual(result.status_code, 400)
        self.assertEqual(Client.objects.count(), count)

    def test_reordered_refreshed_parties_keep_the_selected_name(self):
        self.assertEqual(self.save_case().status_code, 200)
        self.case.refresh_from_db()
        source = self.case.court_import_provenance
        import copy
        latest = copy.deepcopy(source.original_court_fields)
        latest['parties']['petitioners'].reverse()
        source.latest_court_fields = latest
        source.save(update_fields=['latest_court_fields'])
        result = self.options()
        self.assertEqual(result.data['representation'], {'side': 'petitioner', 'index': 1})
        self.assertEqual(source.original_court_fields, self.source)

    def test_representation_save_rejects_unrelated_court_changes(self):
        original = self.case.cnr_number
        result = self.save_case(cnr_number='ODHC010434472025')
        self.assertEqual(result.status_code, 400)
        self.case.refresh_from_db()
        self.assertEqual(self.case.cnr_number, original)

    def test_inactive_membership_branch_and_unauthenticated_requests(self):
        self.as_owner(self.admin)
        self.branch.is_active = False; self.branch.save()
        self.assertEqual(self.options().status_code, 403)
        self.branch.is_active = True; self.branch.save()
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(is_active=False)
        self.assertIn(self.options().status_code, (403, 404))
        self.client.force_authenticate(None)
        self.assertIn(self.client.get(self.url + 'import-options/').status_code, (401, 403))

    def test_completed_import_supports_standard_case_edit_without_changing_source(self):
        self.assertFalse(self.client.get(self.url).data['import_setup_complete'])
        saved = self.save_case()
        self.assertEqual(saved.status_code, 200)
        self.assertTrue(saved.data['import_setup_complete'])
        self.assertTrue(saved.data['court_import_details']['refresh_metadata']['representation'])
        self.assertTrue(self.client.get(self.url).data['import_setup_complete'])
        result = self.client.patch(self.url, {'case_title': 'Reviewed imported matter', 'court_name': 'Reviewed court',
            'stage': 'evidence', 'status': 'on_hold', 'total_fee': '1250.00'}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.case.refresh_from_db()
        self.assertEqual(self.case.case_title, 'Reviewed imported matter')
        self.assertEqual(self.case.stage, 'evidence')
        self.assertEqual(str(self.case.total_fee), '1250.00')
        self.assertEqual(self.case.court_import_provenance.original_court_fields, self.source)
        self.assertEqual(Case.objects.count(), 1)
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.patch(self.url, {'case_title': 'Unauthorized'}, format='json').status_code, 404)

    def test_later_settings_save_preserves_manually_edited_opposing_counsel(self):
        body = self.edit_body()
        body['represented_party']['side'] = 'respondent'
        result = self.client.patch(self.url, body, format='json')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.client.patch(self.url, {'opposing_counsel': 'Reviewed manual counsel'}, format='json').status_code, 200)
        result = self.client.patch(self.url, body, format='json')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data['opposing_counsel'], 'Reviewed manual counsel')


from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.test import APIClient


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks')
@override_settings(COURT_IMPORT_RATE='1000/min', ECOURTSINDIA_ENABLED=False)
class ImportedEditConcurrencyTests(ConfirmHelpers, TransactionTestCase):
    client_class = APIClient

    def test_concurrent_different_cases_link_one_new_client(self):
        ids = []
        for cnr in (self.cnr, 'ODHC010611812025'):
            text = self.text.replace(self.cnr, cnr)
            session = self.prepare(text, cnr)
            result = self.confirm(session, client_id=None, assigned_advocate_id=None)
            self.assertEqual(result.status_code, 201)
            ids.append(result.data['case_id'])
        barrier = Barrier(2)
        def worker(case_id):
            connections.close_all()
            try:
                client = APIClient(); client.force_authenticate(self.owner)
                url = f'/api/cases/cases/{case_id}/'
                options = client.get(url + 'import-options/').data
                body = {'represented_party': {'side': 'petitioner', 'index': 0, 'source_version': options['source_version']},
                        'assigned_advocate': str(self.advocate.pk), 'branch': str(self.branch.pk)}
                barrier.wait(timeout=10)
                result = client.patch(url, body, format='json')
                return result.status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            result = list(pool.map(worker, ids))
        self.assertEqual(result, [200, 200])
        self.assertEqual(Client.objects.filter(first_name='Synthetic Petitioner Alpha').count(), 1)
        self.assertEqual(len(set(Case.objects.filter(pk__in=ids).values_list('client_id', flat=True))), 1)


from django.test import SimpleTestCase
from .mapping import compatible_fields
from .ecourtsindia import preview_response
from .test_ecourtsindia import payload


class ImportedFieldMappingTests(SimpleTestCase):
    def test_existing_fields_use_source_identifiers_not_internal_numbers(self):
        fixture = payload(); record = fixture['data']['courtCaseData']
        preview = preview_response(fixture, record['cnr'])
        mapped, issues = compatible_fields(preview)
        self.assertEqual(mapped['court_no'], str(record['courtNo']))
        self.assertEqual(mapped['district'], record['district'])
        self.assertEqual(mapped['state'], record['state'])
        self.assertIn('Synthetic petitioners 1', mapped['case_title'])
        self.assertEqual(mapped['stage'], '')
        self.assertTrue(issues)
        preview['status']['stage'] = 'Evidence'
        self.assertEqual(compatible_fields(preview)[0]['stage'], 'evidence')
