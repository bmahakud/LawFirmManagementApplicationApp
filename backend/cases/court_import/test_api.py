"""Synthetic authenticated API tests; no external court records or requests."""
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
import uuid

from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.authtoken.models import Token
from rest_framework.test import APITestCase

from accounts.models import CustomUser, UserFirmRole
from cases.models import Case, Hearing
from clients.models import Client
from firms.models import Branch, Firm
from .models import CourtImportSession


class BlockedProvider:
    requires_live_access = True

    def __init__(self):
        raise AssertionError('Must not initialize an unapproved provider')


class BrokenProvider:
    requires_live_access = False

    def search(self, criteria):
        raise RuntimeError('SYNTHETIC_PRIVATE_PROVIDER_ERROR')


class FakeProvider:
    requires_live_access = False

    def search(self, criteria):
        return {'mode': 'candidates', 'candidates': [{'id': 'fake', 'label': 'Synthetic result',
                'private_upstream_field': 'must be discarded'}], 'private_data': 'discard'}

    def capture(self, criteria, candidate_id):
        return {'text': (Path(__file__).parent / 'fixtures' / 'synthetic_wa.txt').read_text()}


class FakeLiveProvider(FakeProvider):
    requires_live_access = True


class InvalidProvider:
    requires_live_access = False

    def search(self, criteria):
        return {'mode': 'invalid', 'candidates': []}


@override_settings(COURT_IMPORT_RATE='1000/min')
class CourtImportAPITests(APITestCase):
    base = '/api/cases/court-imports/'
    cnr = 'ODHC010611802025'

    def setUp(self):
        cache.clear()
        self.firm = Firm.objects.create(firm_name='Synthetic Firm A', firm_code='SYN-A')
        self.other_firm = Firm.objects.create(firm_name='Synthetic Firm B', firm_code='SYN-B')
        self.branch = Branch.objects.create(firm=self.firm, branch_name='Synthetic Branch A')
        self.owner = self.user('owner', 'super_admin', self.firm)
        self.admin = self.user('admin', 'admin', self.firm)
        self.advocate = self.user('advocate', 'advocate', self.firm)
        self.solo = self.user('solo', 'advocate', None)
        self.other_owner = self.user('other-owner', 'super_admin', self.other_firm)
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(branch=self.branch)
        self.client.force_authenticate(self.owner)
        self.text = (Path(__file__).parent / 'fixtures' / 'synthetic_wa.txt').read_text()
        self.network = patch('socket.socket', side_effect=AssertionError('External networking is forbidden'))
        self.network.start()
        self.addCleanup(self.network.stop)

    def user(self, name, role, firm):
        return CustomUser.objects.create_user(username=name, user_type=role, firm=firm,
                                             phone_number=str(9000000000 + CustomUser.objects.count()))

    def search(self, **extra):
        return self.client.post(self.base + 'search/', {'method': 'cnr', 'cnr_number': self.cnr, **extra}, format='json')

    def capture(self, session_id, text=None, **extra):
        return self.client.post(self.base + str(session_id) + '/capture/',
                                {'text': self.text if text is None else text, 'permitted_use_confirmed': True, **extra}, format='json')

    def test_cnr_search_capture_preview_cancel(self):
        response = self.search()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['search']['mode'], 'manual_capture_required')
        session_id = response.data['id']
        self.assertEqual(self.capture(session_id).status_code, 200)
        response = self.client.get(self.base + session_id + '/preview/')
        self.assertEqual(response.data['state'], 'preview_ready')
        self.assertTrue(response.data['preview']['accepted'])
        self.assertTrue(response.data['persistence_enabled'])
        self.assertEqual(self.client.post(self.base + session_id + '/cancel/', {}, format='json').status_code, 200)
        self.assertEqual(self.client.get(self.base + session_id + '/preview/').status_code, 410)
        self.assertEqual(self.capture(session_id).status_code, 410)
        row = CourtImportSession.objects.get(pk=session_id)
        self.assertEqual(row.criteria, {})
        self.assertIsNone(row.preview)

    def case_search(self):
        return self.client.post(self.base + 'search/', {
            'method': 'case_number', 'high_court': 'High Court of Orissa',
            'bench': 'Synthetic Bench A', 'case_type': 'wa', 'case_number': '1502', 'year': '2025',
        }, format='json')

    def test_case_number_method(self):
        response = self.case_search()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.capture(response.data['id']).status_code, 200)

    def test_case_search_requires_matching_court_and_bench(self):
        for old, new in [('High Court of Orissa', 'Synthetic Other Court'),
                         ('Bench: Synthetic Bench A', ''), ('Synthetic Bench A', 'Synthetic Other Bench')]:
            with self.subTest(field=old):
                session_id = self.case_search().data['id']
                self.assertEqual(self.capture(session_id, self.text.replace(old, new)).status_code, 422)

    def test_normalized_cnr(self):
        response = self.search(cnr_number='odhc-01 0611802025')
        self.assertEqual(response.data['criteria']['cnr_number'], self.cnr)

    def test_invalid_search(self):
        for data in [
            {}, {'method': 'cnr', 'cnr_number': 'invalid'},
            {'method': 'cnr', 'cnr_number': self.cnr, 'firm': str(self.other_firm.pk)},
            {'method': 'cnr', 'cnr_number': self.cnr, 'year': '2025'},
            {'method': 'case_number', 'case_type': 'WA', 'case_number': '1502', 'year': '2025'},
            {'method': 'case_number', 'high_court': 'X', 'bench': 'Y', 'case_type': 'WA', 'case_number': 5, 'year': '2025'},
        ]:
            with self.subTest(data=data):
                self.assertEqual(self.client.post(self.base + 'search/', data, format='json').status_code, 400)

    def test_leading_zeros_preserved(self):
        response = self.client.post(self.base + 'search/', {
            'method': 'case_number', 'high_court': 'Synthetic Court', 'bench': 'Synthetic Bench',
            'case_type': 'TEST', 'case_number': '00007', 'year': '2024',
        }, format='json')
        self.assertEqual(response.data['criteria']['case_number'], '00007')
        text = 'Case Number: TEST/00007/2024\nCourt: Synthetic Court\nBench: Synthetic Bench'
        captured = self.capture(response.data['id'], text)
        self.assertEqual(captured.status_code, 200)
        self.assertIsNone(captured.data['duplicate_cnr'])
        self.assertFalse(captured.data['duplicate_check_complete'])

    def test_rejected_capture_does_not_replace_valid_preview(self):
        session_id = self.search().data['id']
        self.capture(session_id)
        previous = CourtImportSession.objects.get(pk=session_id).preview
        for text in [self.text.replace(self.cnr, 'ODHC010434472025'), self.text + '\n' + self.text,
                     self.text.replace('2027-01-20', '01/02/2027')]:
            self.assertEqual(self.capture(session_id, text).status_code, 422)
        self.assertEqual(CourtImportSession.objects.get(pk=session_id).preview, previous)

    def test_capture_validation_and_attestation(self):
        session_id = self.search().data['id']
        for extra in [{'permitted_use_confirmed': False}, {'text': 'x' * 100001}, {'firm': str(self.other_firm.pk)}, {'text': {}}]:
            self.assertEqual(self.capture(session_id, **extra).status_code, 400)

    def test_missing_dates_remain_null(self):
        response = self.capture(self.search().data['id'], 'CNR: ' + self.cnr + '\nListing Date: 2027-01-20')
        self.assertIsNone(response.data['preview']['hearing_dates']['next_hearing_date'])

    def test_authentication_required_and_real_token(self):
        self.client.force_authenticate(None)
        self.assertEqual(self.search().status_code, 401)
        token = Token.objects.create(user=self.owner)
        self.client.credentials(HTTP_AUTHORIZATION='Token ' + token.key)
        self.assertEqual(self.search().status_code, 201)

    def test_denied_roles(self):
        for role in ['client', 'paralegal', 'platform_owner', 'partner_manager']:
            user = self.user('blocked-' + role, role, self.firm)
            self.client.force_authenticate(user)
            self.assertEqual(self.search().status_code, 403)

    def test_allowed_roles(self):
        for user in [self.owner, self.admin, self.advocate, self.solo]:
            self.client.force_authenticate(user)
            self.assertEqual(self.search().status_code, 201)

    def test_inactive_membership_and_user(self):
        UserFirmRole.objects.filter(user=self.owner).update(is_active=False)
        self.assertEqual(self.search().status_code, 403)
        self.owner.is_active = False
        self.assertEqual(self.search().status_code, 403)

    def test_no_firm_admin_denied(self):
        self.client.force_authenticate(self.user('unaffiliated', 'admin', None))
        self.assertEqual(self.search().status_code, 403)

    def test_subscription_restriction(self):
        self.firm.is_active = False
        self.firm.save()
        self.owner.refresh_from_db()
        self.client.force_authenticate(self.owner)
        self.assertEqual(self.search().status_code, 403)

    def test_isolation_between_firms_and_users(self):
        session_id = self.search().data['id']
        self.capture(session_id)
        for user in [self.other_owner, self.advocate, self.solo]:
            self.client.force_authenticate(user)
            self.assertEqual(self.client.get(self.base + session_id + '/preview/').status_code, 404)
            self.assertEqual(self.capture(session_id).status_code, 404)
            self.assertEqual(self.client.post(self.base + session_id + '/cancel/', {}, format='json').status_code, 404)

    def test_firm_switch_cannot_read_old_session(self):
        session_id = self.search().data['id']
        self.owner.firm = self.other_firm
        self.owner.save()
        UserFirmRole.objects.update_or_create(user=self.owner, firm=self.other_firm,
                                             defaults={'user_type': 'super_admin', 'is_active': True})
        self.assertEqual(self.client.get(self.base + session_id + '/preview/').status_code, 404)

    def test_branch_switch_cannot_read_old_session(self):
        self.client.force_authenticate(self.admin)
        session_id = self.search().data['id']
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(branch=None)
        self.assertEqual(self.client.get(self.base + session_id + '/preview/').status_code, 404)

    def test_expired_session_scrubbed(self):
        session_id = self.search().data['id']
        self.capture(session_id)
        CourtImportSession.objects.filter(pk=session_id).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.client.get(self.base + session_id + '/preview/').status_code, 410)
        self.assertIsNone(CourtImportSession.objects.get(pk=session_id).preview)

    def test_cancel_idempotent(self):
        url = self.base + self.search().data['id'] + '/cancel/'
        for _ in range(2):
            self.assertEqual(self.client.post(url, {}, format='json').status_code, 200)

    def test_unknown_session_and_no_save_endpoint(self):
        self.assertEqual(self.client.get(self.base + str(uuid.uuid4()) + '/preview/').status_code, 404)
        self.assertIn(self.client.post(self.base, {}, format='json').status_code, [404, 405])
        self.assertEqual(self.client.post(self.base + self.search().data['id'] + '/save/', {}, format='json').status_code, 404)

    def existing_case(self, firm, advocate=None, cnr=None):
        client = Client.objects.create(firm=firm, first_name='Synthetic', last_name='Client', phone_number='9000000000')
        return Case.objects.create(firm=firm, solo_advocate=advocate, client=client,
                                   case_title='Synthetic Existing Case', case_number=str(uuid.uuid4()), cnr_number=cnr or self.cnr)

    def test_duplicate_cnr_same_firm_normalizes_legacy_format(self):
        self.existing_case(self.firm, cnr='odhc-01 0611802025')
        response = self.search()
        self.assertTrue(response.data['duplicate_cnr'])
        self.assertNotIn('existing_case', response.data)

    def test_other_firm_duplicates_do_not_leak(self):
        self.existing_case(self.other_firm)
        self.assertFalse(self.search().data['duplicate_cnr'])

    def test_solo_duplicates_are_owner_scoped(self):
        self.existing_case(None, self.solo)
        self.assertFalse(self.search().data['duplicate_cnr'])
        self.client.force_authenticate(self.solo)
        self.assertTrue(self.search().data['duplicate_cnr'])

    def test_duplicate_rechecked_at_preview(self):
        session_id = self.search().data['id']
        self.capture(session_id)
        self.existing_case(self.firm)
        self.assertTrue(self.client.get(self.base + session_id + '/preview/').data['duplicate_cnr'])

    def test_no_cases_hearings_or_events_created(self):
        from django.apps import apps
        Event = apps.get_model('calendar_events', 'CalendarEvent')
        before = [model.objects.count() for model in [Case, Hearing, Event]]
        session_id = self.search().data['id']
        self.capture(session_id)
        self.client.get(self.base + session_id + '/preview/')
        self.client.post(self.base + session_id + '/cancel/', {}, format='json')
        self.assertEqual(before, [model.objects.count() for model in [Case, Hearing, Event]])

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.BlockedProvider')
    def test_unverified_provider_not_initialized(self):
        with patch.object(BlockedProvider, '__init__', return_value=None) as constructor:
            response = self.search()
            constructor.assert_not_called()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(CourtImportSession.objects.count(), 0)
        # Explicit pasted mode remains available regardless of external configuration.
        self.assertEqual(self.search(source_mode='pasted_plain_text').status_code, 201)

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeLiveProvider')
    def test_live_adapter_requires_both_explicit_approvals(self):
        for access, cost, status_code in [(False, False, 503), (True, False, 503), (False, True, 503), (True, True, 201)]:
            with self.subTest(access=access, cost=cost), override_settings(
                COURT_IMPORT_PROVIDER_ACCESS_VERIFIED=access,
                COURT_IMPORT_PROVIDER_NO_CHARGE_VERIFIED=cost,
            ):
                self.assertEqual(self.search().status_code, status_code)

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.InvalidProvider')
    def test_invalid_provider_response_is_rejected(self):
        self.assertEqual(self.search().status_code, 503)
        self.assertEqual(CourtImportSession.objects.count(), 0)

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.BrokenProvider')
    def test_provider_errors_are_sanitized(self):
        response = self.search()
        self.assertEqual(response.status_code, 503)
        self.assertNotIn('SYNTHETIC_PRIVATE_PROVIDER_ERROR', str(response.data))

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeProvider')
    def test_provider_is_configurable_and_allowlisted(self):
        response = self.search()
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data['search']['candidates'], [{'id': 'fake', 'label': 'Synthetic result', 'cnr_number': None}])
        self.assertNotIn('private_data', response.data['search'])

    @override_settings(COURT_IMPORT_RATE='1/min')
    def test_rate_limit(self):
        self.assertEqual(self.search().status_code, 201)
        self.assertEqual(self.search().status_code, 429)

    def test_non_object_json_and_control_characters(self):
        self.assertEqual(self.client.post(self.base + 'search/', ['invalid'], format='json').status_code, 400)
        session_id = self.search().data['id']
        self.assertEqual(self.capture(session_id, 'CNR: ' + self.cnr + '\nPetitioner: invalid\x00').status_code, 400)

    def test_invalid_session_id_returns_404(self):
        self.assertEqual(self.client.get(self.base + '-' * 36 + '/preview/').status_code, 404)

    def test_cleanup_only_removes_inactive_sessions(self):
        from io import StringIO
        from django.core.management import call_command
        keep_id = self.search().data['id']
        expired_id = self.search().data['id']
        cancelled_id = self.search().data['id']
        CourtImportSession.objects.filter(pk=expired_id).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.client.post(self.base + cancelled_id + '/cancel/', {}, format='json')
        call_command('purge_court_imports', stdout=StringIO())
        self.assertEqual(list(CourtImportSession.objects.values_list('pk', flat=True)), [uuid.UUID(keep_id)])

    def test_captured_raw_text_not_stored_and_no_browser_caching(self):
        session_id = self.search().data['id']
        raw = self.text + '\nUnsupported extra prose: synthetic confidential note'
        response = self.capture(session_id, raw)
        self.assertEqual(response['Cache-Control'], 'no-store')
        row = CourtImportSession.objects.get(pk=session_id)
        self.assertNotIn('synthetic confidential note', str(row.preview))

    def test_wrong_role_and_cross_firm_branch_membership_denied(self):
        foreign = Branch.objects.create(firm=self.other_firm, branch_name='Synthetic Foreign Branch')
        self.client.force_authenticate(self.admin)
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(branch=foreign)
        self.assertEqual(self.search().status_code, 403)
        UserFirmRole.objects.filter(user=self.admin, firm=self.firm).update(branch=None, user_type='advocate')
        self.assertEqual(self.search().status_code, 403)

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeProvider')
    def test_provider_candidate_capture(self):
        session_id = self.search().data['id']
        response = self.client.post(self.base + session_id + '/capture/',
                                    {'candidate_id': 'fake', 'permitted_use_confirmed': True}, format='json')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['preview']['source_mode'], 'configured_provider')
        self.assertNotIn('_provider', response.data['criteria'])
        self.assertFalse(any('User-pasted' in value for value in response.data['preview']['warnings']))

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeProvider')
    def test_unknown_candidate_never_reaches_provider(self):
        session_id = self.search().data['id']
        with patch.object(FakeProvider, 'capture') as capture:
            response = self.client.post(self.base + session_id + '/capture/',
                                        {'candidate_id': 'wrong', 'permitted_use_confirmed': True}, format='json')
            self.assertEqual(response.status_code, 400)
            capture.assert_not_called()

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeProvider')
    def test_changed_provider_cannot_capture_previous_candidates(self):
        session_id = self.search().data['id']
        with override_settings(COURT_IMPORT_PROVIDER='cases.court_import.providers.ManualCourtProvider'):
            response = self.client.post(self.base + session_id + '/capture/',
                                        {'candidate_id': 'fake', 'permitted_use_confirmed': True}, format='json')
            self.assertEqual(response.status_code, 503)

    @override_settings(COURT_IMPORT_PROVIDER='cases.court_import.test_api.FakeProvider')
    def test_provider_capture_still_validates_record_identity(self):
        session_id = self.search().data['id']
        with patch.object(FakeProvider, 'capture', return_value={'text': 'CNR: ODHC010434472025'}):
            response = self.client.post(self.base + session_id + '/capture/',
                                        {'candidate_id': 'fake', 'permitted_use_confirmed': True}, format='json')
            self.assertEqual(response.status_code, 422)

    def test_capture_cannot_mix_paste_and_candidate(self):
        session_id = self.search().data['id']
        self.assertEqual(self.capture(session_id, candidate_id='fake').status_code, 400)

    def test_options_checks_permissions_without_creating_a_session(self):
        for user in [self.owner, self.admin, self.advocate, self.solo]:
            self.client.force_authenticate(user)
            self.assertEqual(self.client.options(self.base + 'search/').status_code, 200)
        denied = self.user('options-denied', 'platform_owner', None)
        self.client.force_authenticate(denied)
        self.assertEqual(self.client.options(self.base + 'search/').status_code, 403)
        self.client.force_authenticate(self.owner)
        UserFirmRole.objects.filter(user=self.owner).update(is_active=False)
        self.assertEqual(self.client.options(self.base + 'search/').status_code, 403)
        self.assertEqual(CourtImportSession.objects.count(), 0)
