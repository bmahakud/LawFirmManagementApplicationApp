from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from threading import Barrier
from unittest import skipUnless
from unittest.mock import patch

from django.core.management import call_command
from django.db import connection, connections, IntegrityError, transaction
from django.test import TransactionTestCase, override_settings
from django.utils import timezone
from rest_framework.test import APITestCase, APIClient

from accounts.models import UserFirmRole, AdvocateParalegalAssignment
from cases.models import Case, CaseActivity, Hearing, CaseCourtIdentity, CaseCourtProvenance
from clients.models import Client
from calendar_events.models import CalendarEvent
from .models import CourtImportSession
from . import test_api as phase2
from .identity import CaseIdentityConflict


class ConfirmHelpers:
    base = phase2.CourtImportAPITests.base
    cnr = phase2.CourtImportAPITests.cnr
    user = phase2.CourtImportAPITests.user
    search = phase2.CourtImportAPITests.search
    capture = phase2.CourtImportAPITests.capture
    existing_case = phase2.CourtImportAPITests.existing_case

    def setUp(self):
        phase2.CourtImportAPITests.setUp(self)
        UserFirmRole.objects.filter(user=self.advocate, firm=self.firm).update(branch=self.branch)
        self.existing_client = Client.objects.create(firm=self.firm, assigned_advocate=self.advocate,
            first_name='Synthetic', last_name='Import Client', phone_number='9000000011')

    def prepare(self, text=None, cnr=None):
        session = self.search(cnr_number=cnr or self.cnr).data
        result = self.capture(session['id'], text)
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.data['preview_version'])
        return result.data

    def body(self, session, **extra):
        return {'preview_version': session['preview_version'], 'reviewed': True,
                'client_id': str(self.existing_client.pk), 'representing': 'petitioner',
                'assigned_advocate_id': str(self.advocate.pk), 'branch_id': str(self.branch.pk), **extra}

    def confirm(self, session, **extra):
        return self.client.post(self.base + session['id'] + '/confirm/', self.body(session, **extra), format='json')


@override_settings(COURT_IMPORT_RATE='1000/min')
class ConfirmationTests(ConfirmHelpers, APITestCase):
    def test_both_example_cnrs_import_without_calendar_or_history(self):
        for filename, cnr, case_type, number in [
            ('synthetic_wa.txt', self.cnr, 'WA', '1502'),
            ('synthetic_wpc.txt', 'ODHC010434472025', 'WP(C)', '17826'),
        ]:
            with self.subTest(fixture=filename):
                text = (Path(__file__).parent / 'fixtures' / filename).read_text()
                session = self.prepare(text, cnr)
                response = self.confirm(session)
                self.assertEqual(response.status_code, 201, response.data)
                case = Case.objects.get(pk=response.data['case_id'])
                self.assertEqual((case.cnr_number, case.case_type, case.case_no, case.case_year), (cnr, case_type, number, '2025'))
                self.assertTrue(case.court_imported)
                self.assertTrue(case.is_registered)
                self.assertEqual(case.filing_stage, 'registered')
                self.assertIsNone(case.advocate_ref_no)
                self.assertIsNone(case.registration_number)  # not explicitly provided
                self.assertIsNone(case.next_hearing_date)
                self.assertEqual(case.court_import_provenance.original_court_fields, session['preview'])
                self.assertEqual(str(case.court_import_provenance.preview_version), session['preview_version'])
        self.assertEqual(Case.objects.count(), 2)
        self.assertEqual(Hearing.objects.count(), 0)
        self.assertEqual(CalendarEvent.objects.count(), 0)
        self.assertEqual(CaseActivity.objects.count(), 2)

    def test_review_only_import_without_client_then_scoped_assignment(self):
        Client.objects.all().delete()
        for user in (self.owner, self.admin, self.advocate, self.solo):
            with self.subTest(role=user.user_type, solo=user.firm_id is None):
                self.client.force_authenticate(user)
                session = self.prepare()
                response = self.client.post(self.base + session['id'] + '/confirm/', {
                    'preview_version': session['preview_version'], 'reviewed': True,
                }, format='json')
                self.assertEqual(response.status_code, 201, response.data)
                case = Case.objects.get(pk=response.data['case_id'])
                self.assertIsNone(case.client_id)
                self.assertIsNone(case.representing)
                self.assertEqual(case.created_by_id, user.pk)
                self.assertEqual(Client.objects.count(), 0)
                self.assertTrue(case.court_imported)
                self.assertEqual(self.client.get('/api/cases/cases/' + str(case.pk) + '/').status_code, 200)
                # Release the CNR for the next role's independent scenario.
                case.delete()
        self.client.force_authenticate(self.advocate)
        session = self.prepare()
        result = self.client.post(self.base + session['id'] + '/confirm/', {
            'preview_version': session['preview_version'], 'reviewed': True,
        }, format='json')
        case = Case.objects.get(pk=result.data['case_id'])
        own = Client.objects.create(firm=self.firm, assigned_advocate=self.advocate, first_name='Later client')
        foreign = Client.objects.create(firm=self.other_firm, first_name='Outside client')
        url = '/api/cases/cases/' + str(case.pk) + '/'
        self.assertEqual(self.client.patch(url, {'client': str(foreign.pk)}, format='json').status_code, 400)
        updated = self.client.patch(url, {'client': str(own.pk), 'representing': 'respondent'}, format='json')
        self.assertEqual(updated.status_code, 200, updated.data)
        case.refresh_from_db()
        self.assertEqual(case.client_id, own.pk)
        self.assertEqual(case.representing, 'respondent')
        self.assertEqual(case.court_import_provenance.original_court_fields, session['preview'])

    def test_manual_creation_still_requires_client(self):
        self.client.force_authenticate(self.advocate)
        result = self.client.post('/api/cases/cases/', {
            'case_title': 'Manual without client', 'case_type': 'WA', 'client': None,
        }, format='json')
        self.assertEqual(result.status_code, 400)
        self.assertIn('client', result.data)

    def test_dates_and_original_complete_parties_preserved(self):
        long_name = 'Synthetic party ' * 40
        session = self.prepare(self.text + '\nPetitioner: ' + long_name + '\nRegistration Number: REG-00001\nRegistration Date: 2025-12-20\nFiling Number: FILE-001')
        response = self.confirm(session, internal_reference='INTERNAL-001')
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get(pk=response.data['case_id'])
        self.assertEqual(case.advocate_ref_no, 'INTERNAL-001')
        self.assertEqual(case.case_no, '1502')
        self.assertEqual(case.registration_number, 'REG-00001')
        self.assertEqual(str(case.court_next_hearing_date), '2027-01-20')
        self.assertEqual(str(case.court_previous_hearing_date), '2026-12-17')
        self.assertEqual(str(case.court_registration_date), '2025-12-20')
        self.assertEqual(case.court_filing_number, 'FILE-001')
        self.assertIn(long_name.strip(), case.court_import_provenance.original_court_fields['parties']['petitioners'])
        self.assertLessEqual(len(case.petitioner_name), 255)

    def test_same_confirmation_is_idempotent_even_after_session_expiry(self):
        session = self.prepare()
        first = self.confirm(session)
        CourtImportSession.objects.filter(pk=session['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
        again = self.confirm(session)
        self.assertEqual((first.status_code, again.status_code), (201, 200))
        self.assertTrue(again.data['replayed'])
        self.assertEqual(first.data['case_id'], again.data['case_id'])
        self.assertEqual(Case.objects.count(), 1)
        receipt = CourtImportSession.objects.get(pk=session['id'])
        self.assertIsNone(receipt.preview)
        self.assertEqual(receipt.criteria, {})

    def test_changed_confirmation_payload_rejected(self):
        session = self.prepare()
        self.assertEqual(self.confirm(session).status_code, 201)
        self.assertEqual(self.confirm(session, representing='respondent').status_code, 409)
        self.assertEqual(self.capture(session['id']).status_code, 409)
        self.assertEqual(self.client.post(self.base + session['id'] + '/cancel/', {}, format='json').status_code, 409)

    def test_stale_version_expired_cancelled_unreviewed(self):
        session = self.prepare()
        self.capture(session['id'])
        self.assertEqual(self.confirm(session).status_code, 409)
        current = self.client.get(self.base + session['id'] + '/preview/').data
        self.assertEqual(self.confirm(current, reviewed=False).status_code, 400)
        CourtImportSession.objects.filter(pk=session['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.confirm(current).status_code, 410)
        self.assertEqual(Case.objects.count(), 0)

    def test_duplicate_manual_case_in_same_scope_blocks_import(self):
        session = self.prepare()
        self.existing_case(self.firm, cnr='odhc-01 0611802025')
        self.assertEqual(self.confirm(session).status_code, 409)
        self.assertEqual(CaseCourtProvenance.objects.count(), 0)

    def test_different_firm_can_import_same_cnr(self):
        self.existing_case(self.other_firm)
        self.assertEqual(self.confirm(self.prepare()).status_code, 201)

    def test_cross_tenant_and_branch_assignment_rejected(self):
        session = self.prepare()
        foreign_client = Client.objects.create(firm=self.other_firm, first_name='Other', last_name='Client', phone_number='9000000022')
        self.assertEqual(self.confirm(session, client_id=str(foreign_client.pk)).status_code, 400)
        self.assertEqual(self.confirm(session, assigned_advocate_id=str(self.other_owner.pk)).status_code, 400)
        self.assertEqual(Case.objects.count(), 0)

    def test_admin_branch_and_advocate_self_scope(self):
        self.client.force_authenticate(self.admin)
        session = self.prepare()
        self.assertEqual(self.confirm(session).status_code, 201)
        case = Case.objects.get()
        self.assertEqual(case.branch_id, self.branch.pk)
        self.assertEqual(case.assigned_advocate_id, self.advocate.pk)

    def test_solo_assignment_and_isolation(self):
        self.client.force_authenticate(self.solo)
        solo_client = Client.objects.create(firm=None, assigned_advocate=self.solo, first_name='Solo', last_name='Client', phone_number='9000000044')
        session = self.prepare()
        response = self.confirm(session, client_id=str(solo_client.pk), assigned_advocate_id=None, branch_id=None)
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get()
        self.assertEqual(case.solo_advocate_id, self.solo.pk)
        self.assertIsNone(case.firm_id)
        self.assertIsNone(case.branch_id)

    def test_unauthorized_role_membership_subscription_and_other_owner(self):
        session = self.prepare()
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.confirm(session).status_code, 404)
        self.client.force_authenticate(self.owner)
        UserFirmRole.objects.filter(user=self.owner, firm=self.firm).update(is_active=False)
        self.assertEqual(self.confirm(session).status_code, 403)
        UserFirmRole.objects.filter(user=self.owner, firm=self.firm).update(is_active=True)
        self.firm.is_active = False; self.firm.save(); self.owner.refresh_from_db()
        self.assertEqual(self.confirm(session).status_code, 403)

    def test_atomic_rollback_of_case_identity_activity_and_client_assignment(self):
        session = self.prepare()
        self.existing_client.assigned_advocate = None; self.existing_client.save()
        with patch('cases.court_import.confirmation.CaseCourtProvenance.objects.create', side_effect=RuntimeError('Synthetic failure')):
            with self.assertRaises(RuntimeError):
                self.confirm(session, branch_id=None)
        self.assertEqual(Case.objects.count(), 0)
        self.assertEqual(CaseCourtIdentity.objects.count(), 0)
        self.assertEqual(CaseActivity.objects.count(), 0)
        self.existing_client.refresh_from_db()
        self.assertIsNone(self.existing_client.assigned_advocate_id)
        self.assertEqual(self.confirm(session, branch_id=None).status_code, 201)

    def test_paralegal_and_selections_endpoint_are_scoped(self):
        para = self.user('import-para', 'paralegal', self.firm)
        UserFirmRole.objects.filter(user=para, firm=self.firm).update(branch=self.branch)
        response = self.client.get(self.base + 'selections/', {'branch_id': str(self.branch.pk)})
        self.assertEqual(response.status_code, 200)
        self.assertIn(str(para.pk), [x['id'] for x in response.data['paralegals']])
        session = self.prepare()
        result = self.confirm(session, assigned_paralegal_id=str(para.pk))
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(Case.objects.get().assigned_paralegal_id, para.pk)

    def test_unknown_source_values_are_not_invented(self):
        session = self.prepare('CNR: ' + self.cnr + '\nDiary Number: DIARY-00001')
        response = self.confirm(session)
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get()
        self.assertIsNone(case.case_year)
        self.assertIsNone(case.case_no)
        self.assertIsNone(case.registration_number)
        self.assertIsNone(case.advocate_ref_no)
        self.assertEqual(case.case_number, '')
        self.assertEqual(case.filing_stage, 'checking')
        self.assertEqual(case.unregistered_no, 'DIARY-00001')

    def test_unknown_registration_lifecycle_requires_more_source_data(self):
        session = self.prepare('CNR: ' + self.cnr)
        self.assertTrue(session['confirmation_blockers'])
        self.assertEqual(self.confirm(session).status_code, 400)
        self.assertEqual(Case.objects.count(), 0)

    def test_expiry_during_creation_rolls_back_everything(self):
        from .confirmation import preview_blockers as original_blockers
        session = self.prepare()
        held = {}
        original_source_create = CaseCourtProvenance.objects.create
        def remember(locked_session):
            held['session'] = locked_session
            return original_blockers(locked_session)
        def expire_after_source(**kwargs):
            source = original_source_create(**kwargs)
            held['session'].expires_at = timezone.now() - timedelta(seconds=1)
            return source
        with patch('cases.court_import.confirmation.preview_blockers', side_effect=remember), patch(
            'cases.court_import.confirmation.CaseCourtProvenance.objects.create', side_effect=expire_after_source,
        ):
            self.assertEqual(self.confirm(session).status_code, 410)
        self.assertEqual(Case.objects.count(), 0)
        self.assertEqual(CaseCourtIdentity.objects.count(), 0)
        self.assertEqual(CaseCourtProvenance.objects.count(), 0)
        self.assertEqual(CaseActivity.objects.count(), 0)

    def test_legacy_import_and_sync_disabled_before_provider_calls(self):
        with patch('cases.ecourts.ECourtService') as provider:
            for endpoint in ['import_from_ecourts', 'search_ecourts_by_party', 'search_ecourts_by_advocate', 'search_ecourts_by_filing_number', 'get_cause_list']:
                response = self.client.post('/api/cases/drafts/' + endpoint + '/', {}, format='json')
                self.assertEqual(response.status_code, 410)
            provider.assert_not_called()

    def test_manual_case_creation_lifecycle_and_calendar_are_unchanged(self):
        payload = {'client': str(self.existing_client.pk), 'case_number': 'INTERNAL-007', 'case_type': 'WA',
                   'category': 'court_case', 'next_hearing_date': '2027-01-20T10:00:00Z'}
        response = self.client.post('/api/cases/cases/', payload, format='json')
        self.assertEqual(response.status_code, 201, response.data)
        case = Case.objects.get()
        self.assertFalse(case.court_imported)
        self.assertEqual(case.advocate_ref_no, 'INTERNAL-007')
        self.assertEqual(case.filing_stage, 'filing')
        self.assertEqual(CalendarEvent.objects.count(), 1)

    def test_manual_orm_duplicates_cannot_bypass_identity(self):
        self.existing_case(self.firm)
        with self.assertRaises(CaseIdentityConflict):
            self.existing_case(self.firm, cnr='odhc-01 0611802025')
        self.assertEqual(Case.objects.count(), 1)

    def test_partial_save_does_not_reserve_unsaved_cnr(self):
        case = self.existing_case(self.firm)
        case.cnr_number = 'ODHC010434472025'
        case.description = 'Only this field is saved'
        case.save(update_fields=['description'])
        self.assertTrue(CaseCourtIdentity.objects.filter(case=case, cnr=self.cnr).exists())
        self.assertFalse(CaseCourtIdentity.objects.filter(cnr='ODHC010434472025').exists())

    def test_confirmation_rejects_forbidden_roles_and_anonymous_requests(self):
        session = self.prepare()
        for role in ['platform_owner', 'partner_manager', 'paralegal', 'client']:
            self.client.force_authenticate(self.user('confirm-denied-' + role, role, self.firm))
            self.assertEqual(self.confirm(session).status_code, 403)
        self.client.force_authenticate(None)
        self.assertEqual(self.confirm(session).status_code, 401)
        self.assertEqual(Case.objects.count(), 0)

    def test_confirmed_replay_does_not_reveal_a_reassigned_case(self):
        self.client.force_authenticate(self.advocate)
        session = self.prepare()
        self.assertEqual(self.confirm(session).status_code, 201)
        case = Case.objects.get()
        case.assigned_advocate = None
        case.save(update_fields=['assigned_advocate'])
        self.assertEqual(self.confirm(session).status_code, 403)

    def test_cancelled_session_cannot_confirm_and_confirmed_receipt_survives_purge(self):
        from io import StringIO
        session = self.prepare()
        self.client.post(self.base + session['id'] + '/cancel/', {}, format='json')
        self.assertEqual(self.confirm(session).status_code, 410)
        current = self.prepare()
        self.assertEqual(self.confirm(current).status_code, 201)
        CourtImportSession.objects.filter(pk=current['id']).update(expires_at=timezone.now() - timedelta(days=1))
        call_command('purge_court_imports', stdout=StringIO())
        self.assertEqual(self.confirm(current).status_code, 200)
        self.assertEqual(CaseCourtProvenance.objects.count(), 1)

    def test_confirmation_rejects_extra_scope_or_court_fields(self):
        session = self.prepare()
        self.assertEqual(self.confirm(session, firm_id=str(self.other_firm.pk)).status_code, 400)
        self.assertEqual(self.confirm(session, cnr_number='ODHC010434472025').status_code, 400)
        self.assertEqual(Case.objects.count(), 0)

    def test_solo_paralegal_assignment_requires_active_link_and_case_assignment(self):
        para = self.user('solo-import-para', 'paralegal', None)
        link = AdvocateParalegalAssignment.objects.create(advocate=self.solo, paralegal=para, firm=None)
        client = Client.objects.create(firm=None, assigned_advocate=self.solo, first_name='Solo', last_name='Linked Client', phone_number='9000000099')
        self.client.force_authenticate(self.solo)
        session = self.prepare()
        response = self.confirm(session, client_id=str(client.pk), branch_id=None, assigned_advocate_id=None, assigned_paralegal_id=str(para.pk))
        self.assertEqual(response.status_code, 201, response.data)
        url = '/api/cases/cases/' + response.data['case_id'] + '/'
        self.client.force_authenticate(para)
        self.assertEqual(self.client.get(url).status_code, 200)
        link.is_active = False; link.save()
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_composite_search_confirms_leading_zero_court_number(self):
        response = self.client.post(self.base + 'search/', {
            'method': 'case_number', 'source_mode': 'pasted_plain_text',
            'high_court': 'High Court of Orissa', 'bench': 'Synthetic Bench A',
            'case_type': 'WA', 'case_number': '00007', 'year': '2025',
        }, format='json')
        self.assertEqual(response.status_code, 201)
        captured = self.capture(response.data['id'], self.text.replace('WA/1502/2025', 'WA/00007/2025'))
        self.assertEqual(captured.status_code, 200)
        confirmed = self.confirm(captured.data)
        self.assertEqual(confirmed.status_code, 201, confirmed.data)
        case = Case.objects.get()
        self.assertEqual(case.case_no, '00007')
        self.assertEqual(case.registered_case_no, 'WA/00007/2025')
        self.assertIsNone(case.advocate_ref_no)


@skipUnless(connection.vendor == 'postgresql', 'PostgreSQL concurrency/trigger tests require PostgreSQL')
@override_settings(COURT_IMPORT_RATE='1000/min')
class PostgreSQLConfirmationTests(ConfirmHelpers, TransactionTestCase):
    client_class = APIClient

    def race(self, calls):
        barrier = Barrier(len(calls))
        def worker(call):
            connections.close_all()
            try:
                barrier.wait(timeout=10)
                return call()
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=len(calls)) as pool:
            return list(pool.map(worker, calls))

    def request_call(self, session):
        def call():
            client = APIClient(); client.force_authenticate(self.owner)
            response = client.post(self.base + session['id'] + '/confirm/', self.body(session), format='json')
            return response.status_code
        return call

    def test_concurrent_same_session_replays_one_case(self):
        session = self.prepare()
        results = self.race([self.request_call(session), self.request_call(session)])
        self.assertEqual(sorted(results), [200, 201])
        self.assertEqual(Case.objects.count(), 1)

    def test_concurrent_different_sessions_conflict_one_case(self):
        a, b = self.prepare(), self.prepare()
        results = self.race([self.request_call(a), self.request_call(b)])
        self.assertEqual(sorted(results), [201, 409])
        self.assertEqual(CaseCourtProvenance.objects.count(), 1)
        self.assertEqual(Case.objects.count(), 1)

    def test_postgresql_bulk_insert_cannot_bypass_database_guard(self):
        self.existing_case(self.firm)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Case.objects.bulk_create([Case(firm=self.firm, client=self.existing_client, cnr_number='odhc-01 0611802025', case_type='WA')])
        self.assertEqual(Case.objects.count(), 1)

    def test_concurrent_manual_and_import_cannot_duplicate(self):
        session = self.prepare()
        def manual():
            try:
                self.existing_case(self.firm)
                return 201
            except (CaseIdentityConflict, IntegrityError):
                return 409
        results = self.race([self.request_call(session), manual])
        self.assertEqual(sorted(results), [201, 409])
        self.assertEqual(Case.objects.count(), 1)
