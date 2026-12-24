"""Opt-in real Next.js -> Django HTTP integration in the runner's disposable DB.

ANTLEGAL_COURT_E2E=1 venv/bin/python -m cases.court_import.run_postgres_tests
Uses an already-running local Next server; no API mocks or external court calls.
"""
import json
import os
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile
from unittest import skipUnless

from django.test import LiveServerTestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import CustomUser
from calendar_events.models import CalendarEvent
from cases.models import Case
from clients.models import Client
from .models import CaseCourtProvenance


@skipUnless(os.environ.get('ANTLEGAL_COURT_E2E') == '1', 'Opt-in real local browser integration')
@override_settings(COURT_IMPORT_RATE='1000/min', COURT_IMPORT_PROVIDER='cases.court_import.providers.ManualCourtProvider',
                   COURT_IMPORT_PROVIDER_ACCESS_VERIFIED=False, COURT_IMPORT_PROVIDER_NO_CHARGE_VERIFIED=False,
                   ALLOWED_HOSTS=['localhost', '127.0.0.1', 'testserver'])
class RefreshBrowserTests(LiveServerTestCase):
    def test_real_api_refresh_and_calendar(self):
        actor = CustomUser.objects.create_user(username='synthetic-refresh-browser', user_type='advocate',
                                               phone_number='9000000991', first_name='Synthetic', last_name='Reviewer')
        client = Client.objects.create(first_name='Synthetic', last_name='Client', assigned_advocate=actor)
        api = APIClient()
        api.force_authenticate(actor)
        base = '/api/cases/court-imports/'
        text = (Path(__file__).parent / 'fixtures' / 'synthetic_wa.txt').read_text()
        search = api.post(base + 'search/', {'method': 'cnr', 'cnr_number': 'ODHC010611802025',
                                            'source_mode': 'pasted_plain_text'}, format='json')
        self.assertEqual(search.status_code, 201)
        capture = api.post(base + search.data['id'] + '/capture/', {'text': text, 'permitted_use_confirmed': True}, format='json')
        result = api.post(base + search.data['id'] + '/confirm/', {
            'preview_version': capture.data['preview_version'], 'reviewed': True,
            'client_id': str(client.pk), 'representing': 'petitioner'}, format='json')
        self.assertEqual(result.status_code, 201)
        case = Case.objects.get(pk=result.data['case_id'])
        # Verify manual data remains untouched by the real browser request chain.
        case.description = 'Synthetic manual notes to preserve'
        case.save()
        user = api.get('/api/users/me/').data
        payload = {'api_url': self.live_server_url, 'ui_url': 'http://localhost:3000',
                   'case_id': str(case.pk), 'case_title': case.case_title, 'token': Token.objects.create(user=actor).key, 'user': user,
                   'text': text.replace('Pending', 'Open').replace('2027-01-20', '2027-02-20') +
                   '\nJudges: Synthetic Refreshed Judge\nHearing History:\n1. 2026-12-17 — Synthetic hearing\n'
                   'Order Metadata:\n1. 2026-12-17 — Synthetic order (no document supplied)\n'}
        root = Path(__file__).resolve().parents[3]
        process = subprocess.run(['node', 'tests/ecourts-refresh.live.cjs'], cwd=root / 'frontend',
                                 input=json.dumps(payload, default=str), text=True, capture_output=True, timeout=180)
        if process.returncode:
            # Never echo tokens, headers or server debugging into the report.
            with NamedTemporaryFile(mode='w', prefix='antlegal-refresh-browser-', suffix='.log', delete=False) as log:
                log.write(process.stdout + process.stderr)
            self.fail('Real browser integration failed; private diagnostic log: ' + log.name)
        case.refresh_from_db()
        self.assertEqual(case.status, 'open')
        self.assertEqual(case.judge_name, 'Synthetic Refreshed Judge')
        self.assertEqual(case.description, 'Synthetic manual notes to preserve')
        self.assertEqual(case.client_id, client.pk)
        self.assertEqual(case.assigned_advocate_id, actor.pk)
        self.assertIsNone(case.next_hearing_date)
        self.assertEqual(CalendarEvent.objects.filter(case=case).count(), 1)
        self.assertTrue(CalendarEvent.objects.get(case=case).all_day)
        source = CaseCourtProvenance.objects.get(case=case)
        self.assertEqual(source.original_court_fields['status']['case_status'], 'Pending')
        self.assertEqual(source.latest_court_fields['status']['case_status'], 'Open')
