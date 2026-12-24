"""Actual Next.js/Django flow with only the upstream paid provider mocked."""
import json
import os
from pathlib import Path
import subprocess
from tempfile import NamedTemporaryFile
from unittest import skipUnless
from unittest.mock import patch

from django.test import LiveServerTestCase, override_settings
from rest_framework.authtoken.models import Token
from rest_framework.test import APIClient

from accounts.models import CustomUser, UserFirmRole
from firms.models import Firm, Branch
from calendar_events.models import CalendarEvent
from cases.models import Case
from clients.models import Client
from .models import CaseCourtProvenance
from .test_ecourtsindia import payload, response


@skipUnless(os.environ.get('ANTLEGAL_COURT_E2E') == '1', 'Opt-in local frontend integration')
@override_settings(ECOURTSINDIA_ENABLED=True, ECOURTSINDIA_API_KEY='synthetic-browser-token',
                   ECOURTSINDIA_BASE_URL='https://provider.example.test/api/partner',
                   COURT_IMPORT_RATE='1000/min', ALLOWED_HOSTS=['localhost', '127.0.0.1', 'testserver'])
class ECourtsIndiaBrowserTests(LiveServerTestCase):
    def test_provider_import_and_refresh_through_existing_ui(self):
        self.workflow('advocate')

    def test_super_admin_import_and_edit(self):
        self.workflow('super_admin')

    def test_admin_import_and_edit_creates_client(self):
        self.workflow('admin', create_client=True)

    def workflow(self, role, create_client=False):
        actor = CustomUser.objects.create_user(username='synthetic-provider-browser', user_type=role,
            phone_number='9000000982', first_name='Synthetic', last_name='Provider')
        firm = None
        advocate = actor
        if role != 'advocate':
            firm = Firm.objects.create(firm_name='Synthetic Browser Firm', firm_code='BROWSER')
            branch = Branch.objects.create(firm=firm, branch_name='Synthetic Browser Branch')
            actor.firm = firm; actor.save()
            UserFirmRole.objects.update_or_create(user=actor, firm=firm, defaults={'user_type': role, 'is_active': True, 'branch': branch if role == 'admin' else None})
            advocate = CustomUser.objects.create_user(username='synthetic-team-advocate', user_type='advocate', firm=firm, phone_number='9000000983')
            UserFirmRole.objects.filter(user=advocate, firm=firm).update(branch=branch)
        client = None if create_client else Client.objects.create(firm=firm, first_name='Synthetic petitioners 1', last_name='', assigned_advocate=advocate)
        api = APIClient()
        api.force_authenticate(actor)
        initial = payload()
        refreshed = payload()
        refreshed['data']['courtCaseData']['judges'] = ['Synthetic Updated Judge']
        cnr = initial['data']['courtCaseData']['cnr']
        data = {'api_url': self.live_server_url, 'ui_url': 'http://localhost:3000',
                'advocate_id': str(advocate.pk), 'role': role, 'cnr': cnr,
                'portal': {'advocate': '/advocate', 'admin': '/firm-admin', 'super_admin': '/super-admin'}[role],
                'token': Token.objects.create(user=actor).key, 'user': api.get('/api/users/me/').data}
        root = Path(__file__).resolve().parents[3]
        with patch('cases.court_import.ecourtsindia.requests.get',
                   side_effect=[response(initial), response(refreshed)]) as provider:
            process = subprocess.run(['node', 'tests/ecourtsindia.live.cjs'], cwd=root / 'frontend',
                input=json.dumps(data, default=str), text=True, capture_output=True, timeout=180)
        if process.returncode:
            with NamedTemporaryFile(mode='w', prefix='antlegal-phase6-browser-', suffix='.log', delete=False) as log:
                log.write(process.stdout + '\n' + process.stderr)
            self.fail('Local provider workflow failed; private log: ' + log.name)
        self.assertEqual(provider.call_count, 2)
        case = Case.objects.get(cnr_number=cnr)
        self.assertEqual(case.status, 'disposed')
        if client:
            self.assertEqual(case.client_id, client.pk)
        else:
            self.assertEqual(case.client.get_full_name().strip(), 'Synthetic petitioners 1')
            self.assertEqual(Client.objects.count(), 1)
        self.assertEqual(case.assigned_advocate_id, advocate.pk)
        self.assertEqual(case.judge_name, 'Synthetic Updated Judge')
        self.assertEqual(case.case_title, 'Synthetic reviewed imported case')
        self.assertEqual(case.court_name, 'Synthetic Reviewed Court')
        self.assertEqual(case.stage, 'evidence')
        self.assertEqual(str(case.total_fee), '1200.00')
        self.assertFalse(CalendarEvent.objects.filter(case=case).exists())
        source = CaseCourtProvenance.objects.get(case=case)
        self.assertTrue(source.original_court_fields['filed_documents'])
        self.assertTrue(source.latest_court_fields['interlocutory_applications'])
