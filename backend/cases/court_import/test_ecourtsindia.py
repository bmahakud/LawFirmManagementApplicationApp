"""Sanitized real schema and mocked HTTP only. No external API charges."""
import json
from pathlib import Path
from unittest.mock import MagicMock, patch

from django.test import SimpleTestCase, override_settings

from .ecourtsindia import ECourtsIndiaProvider, ECourtsIndiaError, preview_response
from .models import CourtImportSession, CaseCourtProvenance
from .providers import get_provider
from . import test_api as api_tests
from rest_framework.test import APITestCase
from calendar_events.models import CalendarEvent
from cases.models import Case
from clients.models import Client

FIXTURE = Path(__file__).parent / 'fixtures' / 'ecourtsindia_case.sanitized.json'


def payload():
    return json.loads(FIXTURE.read_text())


def response(data=None, status=200):
    result = MagicMock()
    result.__enter__.return_value = result
    result.status_code = status
    result.iter_content.return_value = [json.dumps(data if data is not None else payload()).encode()]
    return result


@override_settings(ECOURTSINDIA_ENABLED=True, ECOURTSINDIA_API_KEY='synthetic-test-token',
                   ECOURTSINDIA_BASE_URL='https://provider.example.test/api/partner')
class ECourtsIndiaMappingTests(SimpleTestCase):
    def test_real_schema_uses_registration_not_internal_number_and_preserves_all_source_fields(self):
        raw = payload()['data']['courtCaseData']
        preview = preview_response(payload(), raw['cnr'])
        self.assertTrue(preview['accepted'])
        self.assertEqual(preview['identifiers']['case_number'], raw['registrationNumber'].split('/')[0])
        self.assertNotEqual(preview['identifiers']['case_number'], raw['caseNumber'])
        self.assertEqual(preview['identifiers']['case_type'], raw['caseTypeRaw'])
        self.assertEqual(preview['provider_data']['court_record'], raw)
        self.assertEqual(preview['parties']['petitioners'], raw['petitioners'])
        self.assertEqual(preview['court']['judges'], raw['judges'])
        self.assertEqual(len(preview['hearing_history']), len(raw['historyOfCaseHearings']))
        self.assertEqual(len(preview['orders']), len(raw['judgmentOrders']))
        self.assertEqual(len(preview['filed_documents']), len(raw['filedDocuments']))
        self.assertEqual(len(preview['interlocutory_applications']), len(raw['interlocutoryApplications']))

    def test_zeroes_missing_optional_fields_and_ambiguous_dates(self):
        data = payload()
        raw = data['data']['courtCaseData']
        raw.update(registrationNumber='00012/2025', nextHearingDate='01/02/2026',
                   judges=[], petitioners=['Synthetic one', 'Synthetic two'], respondents=[], listingDates=['2099-01-01'])
        preview = preview_response(data, raw['cnr'])
        self.assertEqual(preview['identifiers']['case_number'], '00012')
        self.assertIsNone(preview['hearing_dates']['next_hearing_date'])
        self.assertIsNone(preview['hearing_dates']['listing_date'])
        self.assertIsNone(preview['court']['judges'])
        self.assertEqual(len(preview['parties']['petitioners']), 2)
        self.assertTrue(preview['warnings'])

    def test_invalid_or_missing_case_never_accepted(self):
        for data in [{}, {'data': {'courtCaseData': None}}, {'data': {'courtCaseData': {'cnr': 'ODHC010434472025'}}}]:
            with self.assertRaises(ECourtsIndiaError):
                preview_response(data, 'ODHC010611802025')

    def test_single_http_request_for_search_and_capture(self):
        cnr = payload()['data']['courtCaseData']['cnr']
        criteria = {'method': 'cnr', 'cnr_number': cnr}
        with patch('cases.court_import.ecourtsindia.requests.get', return_value=response()) as http:
            provider = get_provider()
            found = provider.search(criteria)
            captured = provider.capture({**criteria, '_provider_capture': provider.prepared_capture}, found['candidates'][0]['id'])
        self.assertEqual(http.call_count, 1)
        self.assertTrue(captured['preview']['accepted'])
        self.assertFalse(http.call_args.kwargs['allow_redirects'])
        self.assertEqual(http.call_args.kwargs['timeout'], (5, 25))

    def test_http_errors_are_safe_and_never_retried(self):
        codes = {401: 'provider_authentication_failed', 402: 'provider_insufficient_credits',
                 403: 'provider_access_denied', 404: 'provider_case_not_found',
                 429: 'provider_rate_limited', 500: 'provider_unavailable', 302: 'provider_unavailable'}
        for status, code in codes.items():
            with self.subTest(status=status), patch('cases.court_import.ecourtsindia.requests.get', return_value=response(status=status)) as http:
                with self.assertRaises(ECourtsIndiaError) as failure:
                    ECourtsIndiaProvider()._lookup('ODHC010611802025')
                self.assertEqual(failure.exception.code, code)
                self.assertNotIn('synthetic-test-token', str(failure.exception))
                self.assertEqual(http.call_count, 1)

    def test_timeout_invalid_json_and_oversized_record(self):
        import requests
        with patch('cases.court_import.ecourtsindia.requests.get', side_effect=requests.Timeout):
            with self.assertRaises(ECourtsIndiaError) as failure:
                ECourtsIndiaProvider()._lookup('ODHC010611802025')
            self.assertEqual(failure.exception.code, 'provider_timeout')
        for body in [b'invalid json', b'x' * 2_000_001]:
            mock = response()
            mock.iter_content.return_value = [body]
            with patch('cases.court_import.ecourtsindia.requests.get', return_value=mock):
                with self.assertRaises(ECourtsIndiaError):
                    ECourtsIndiaProvider()._lookup('ODHC010611802025')

    def test_disabled_or_missing_key_never_calls_network(self):
        for config in [{'ECOURTSINDIA_ENABLED': False}, {'ECOURTSINDIA_API_KEY': ''}, {'ECOURTSINDIA_API_KEY': 'your_private_api_token'}]:
            with override_settings(**config), patch('cases.court_import.ecourtsindia.requests.get') as http:
                with self.assertRaises(ECourtsIndiaError):
                    ECourtsIndiaProvider()._lookup('ODHC010611802025')
                http.assert_not_called()

    def test_case_number_search_uses_manual_fallback(self):
        with patch('cases.court_import.ecourtsindia.requests.get') as http:
            self.assertEqual(ECourtsIndiaProvider().search({'method': 'case_number'})['mode'], 'manual_capture_required')
            http.assert_not_called()


# Reuse account setup, without inheriting and repeating the Phase 1–5 test methods.
@override_settings(ECOURTSINDIA_ENABLED=True, ECOURTSINDIA_API_KEY='synthetic-test-token',
                   ECOURTSINDIA_BASE_URL='https://provider.example.test/api/partner', COURT_IMPORT_RATE='1000/min')
class ECourtsIndiaWorkflowTests(APITestCase):
    setUp = api_tests.CourtImportAPITests.setUp
    user = api_tests.CourtImportAPITests.user
    base = api_tests.CourtImportAPITests.base

    def search_record(self, data=None, refresh=None):
        raw = data or payload()
        cnr = raw['data']['courtCaseData']['cnr']
        with patch('cases.court_import.ecourtsindia.requests.get', return_value=response(raw)) as http:
            found = self.client.post(self.base + 'search/', {'method': 'cnr', 'source_mode': 'provider',
                'cnr_number': cnr, **({'refresh_case_id': str(refresh.pk)} if refresh else {})}, format='json')
        self.assertEqual(found.status_code, 201, found.data)
        self.assertEqual(http.call_count, 1)
        with patch('cases.court_import.ecourtsindia.requests.get') as http:
            captured = self.client.post(self.base + found.data['id'] + '/capture/', {
                'candidate_id': cnr, 'permitted_use_confirmed': True}, format='json')
            http.assert_not_called()
        self.assertEqual(captured.status_code, 200, captured.data)
        return captured.data

    def test_import_refresh_metadata_disposal_and_duplicate_scope(self):
        session = self.search_record()
        self.assertEqual(Case.objects.count(), 0)
        client = Client.objects.create(firm=self.firm, first_name='Synthetic client')
        request = {'preview_version': session['preview_version'], 'reviewed': True,
                   'client_id': str(client.pk), 'representing': 'petitioner'}
        url = self.base + session['id'] + '/confirm/'
        result = self.client.post(url, request, format='json')
        self.assertEqual(result.status_code, 201, result.data)
        case = Case.objects.get(pk=result.data['case_id'])
        self.assertEqual(case.status, 'disposed')
        self.assertTrue(case.case_number.startswith('WP(C)/41478/'))
        source = CaseCourtProvenance.objects.get(case=case)
        self.assertEqual(source.original_court_fields['provider_data']['court_record'], payload()['data']['courtCaseData'])
        self.assertFalse(CalendarEvent.objects.filter(case=case).exists())
        self.assertEqual(self.client.post(url, request, format='json').status_code, 200)
        duplicate = self.search_record()
        duplicate_result = self.client.post(self.base + duplicate['id'] + '/confirm/', {
            **request, 'preview_version': duplicate['preview_version']}, format='json')
        self.assertEqual(duplicate_result.status_code, 409)
        case.description = 'Preserve manually entered notes'
        case.save()
        refresh = self.search_record(refresh=case)
        applied = self.client.post(self.base + refresh['id'] + '/apply-refresh/', {
            'preview_version': refresh['preview_version'], 'reviewed': True}, format='json')
        self.assertEqual(applied.status_code, 200, applied.data)
        self.assertFalse(CalendarEvent.objects.filter(case=case).exists())
        case.refresh_from_db()
        self.assertEqual(case.description, 'Preserve manually entered notes')
        self.client.force_authenticate(self.other_owner)
        self.assertEqual(self.client.get(self.base + refresh['id'] + '/preview/').status_code, 404)

    def test_provider_error_uses_fallback_without_private_response(self):
        with patch('cases.court_import.ecourtsindia.requests.get', return_value=response(status=402)):
            result = self.client.post(self.base + 'search/', {'method': 'cnr', 'source_mode': 'provider',
                'cnr_number': 'ODHC010611802025'}, format='json')
        self.assertEqual(result.status_code, 503)
        self.assertEqual(result.data['code'], 'provider_insufficient_credits')
        self.assertEqual(result.data['fallback'], 'pasted_plain_text')
        self.assertEqual(CourtImportSession.objects.count(), 0)
