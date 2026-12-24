"""Synthetic court form authentication regression; no external requests."""
from django.test import TestCase
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token
from accounts.models import CustomUser
from firms.models import Firm
from clients.models import Client
from cases.models import Case
from .models_templates import CourtFormTemplate, FilledCourtForm


class CourtFormHtmlTests(TestCase):
    def setUp(self):
        self.firm = Firm.objects.create(firm_name='Synthetic court form firm', firm_code='SYN-FORM')
        self.owner = CustomUser.objects.create_user(username='synthetic-form-owner', phone_number='9000000801', user_type='advocate', firm=self.firm)
        client = Client.objects.create(firm=self.firm, first_name='Synthetic', last_name='Client')
        case = Case.objects.create(firm=self.firm, client=client, created_by=self.owner, creator_role='advocate', assigned_advocate=self.owner, case_title='Synthetic form case')
        template = CourtFormTemplate.objects.create(name='Synthetic editable form', category='drafting', content_structure={'sections': [{'type': 'paragraph', 'content': 'Applicant: {applicant_name}'}]})
        self.form = FilledCourtForm.objects.create(template=template, case=case, client=client, created_by=self.owner, field_values={'applicant_name': 'Synthetic Applicant'}, is_in_filing_pack=False)
        self.url = f'/api/documents/filled-court-forms/{self.form.pk}/docx_html/'
        self.api = APIClient()

    def authenticate(self, user):
        self.api.credentials(HTTP_AUTHORIZATION='Token ' + Token.objects.get_or_create(user=user)[0].key)

    def test_anonymous_cannot_load_form(self):
        self.assertEqual(self.api.get(self.url).status_code, 401)

    def test_token_authenticated_owner_receives_editable_private_html(self):
        self.authenticate(self.owner)
        response = self.api.get(self.url)
        self.assertEqual(response.status_code, 200)
        self.assertIn('text/html', response['Content-Type'])
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertContains(response, 'Synthetic Applicant')
        self.assertContains(response, 'data-field="applicant_name"')
        self.assertContains(response, 'GET_COURT_FORM_VALUES')

    def test_other_tenant_receives_404_not_internal_error(self):
        other_firm = Firm.objects.create(firm_name='Other synthetic firm', firm_code='OTHER-FORM')
        other = CustomUser.objects.create_user(username='other-synthetic-owner', phone_number='9000000802', user_type='super_admin', firm=other_firm)
        self.authenticate(other)
        self.assertEqual(self.api.get(self.url).status_code, 404)

    def test_unknown_form_returns_404(self):
        self.authenticate(self.owner)
        self.assertEqual(self.api.get('/api/documents/filled-court-forms/00000000-0000-4000-8000-000000000099/docx_html/').status_code, 404)

    def test_sandboxed_form_browser_edit_and_save_bridge(self):
        import os
        if os.environ.get('RUN_SHARED_HISTORY_BROWSER') != '1':
            self.skipTest('Opt-in local browser regression')
        from pathlib import Path
        from subprocess import run
        self.authenticate(self.owner)
        response = self.api.get(self.url)
        self.assertEqual(response.status_code, 200)
        result = run(['node', 'tests/court-form-html.browser.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend', input=response.content.decode(), capture_output=True, text=True, timeout=60)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_pdf_requires_authentication(self):
        self.assertEqual(self.api.get(self.url.replace('docx_html/', 'pdf/')).status_code, 401)

    def test_pdf_authenticated_bytes_and_revision(self):
        from unittest.mock import patch
        self.authenticate(self.owner)
        with patch('documents.services.pdf_merger.generate_court_form_pdf', return_value=b'%PDF-1.4\nSynthetic fixture') as render:
            response = self.api.get(self.url.replace('docx_html/', 'pdf/') + '?revision=2026-12-24T08%3A32%3A17Z', HTTP_ACCEPT='*/*')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response['Content-Type'], 'application/pdf')
        self.assertEqual(response['Cache-Control'], 'private, no-store')
        self.assertTrue(response.content.startswith(b'%PDF-'))
        render.assert_called_once()

    def test_pdf_other_tenant_cannot_trigger_rendering(self):
        from unittest.mock import patch
        other_firm = Firm.objects.create(firm_name='Other PDF firm', firm_code='OTHER-PDF')
        other = CustomUser.objects.create_user(username='other-pdf-owner', phone_number='9000000803', user_type='super_admin', firm=other_firm)
        self.authenticate(other)
        with patch('documents.services.pdf_merger.generate_court_form_pdf') as render:
            self.assertEqual(self.api.get(self.url.replace('docx_html/', 'pdf/')).status_code, 404)
        render.assert_not_called()

    def test_authenticated_pdf_blob_browser_render_and_download(self):
        import os
        if os.environ.get('RUN_SHARED_HISTORY_BROWSER') != '1':
            self.skipTest('Opt-in local PDF browser regression')
        from pathlib import Path
        from subprocess import run
        from unittest.mock import patch
        from .test_shared_history_browser import synthetic_pdf
        self.authenticate(self.owner)
        with patch('documents.services.pdf_merger.generate_court_form_pdf', return_value=synthetic_pdf()):
            response = self.api.get(self.url.replace('docx_html/', 'pdf/'))
        self.assertEqual(response.status_code, 200)
        result = run(['node', 'tests/court-form-pdf.browser.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend', input=response.content, capture_output=True, timeout=60)
        self.assertEqual(result.returncode, 0, (result.stdout + result.stderr).decode())

    def test_pdf_only_accept_reproduces_renderer_negotiation_error(self):
        from unittest.mock import patch
        self.authenticate(self.owner)
        with patch('documents.services.pdf_merger.generate_court_form_pdf') as render:
            response = self.api.get(self.url.replace('docx_html/', 'pdf/'), HTTP_ACCEPT='application/pdf')
        self.assertEqual(response.status_code, 406)
        render.assert_not_called()


from django.test import LiveServerTestCase


class CourtFormPdfHttpTests(LiveServerTestCase):
    setUp = CourtFormHtmlTests.setUp

    def test_real_frontend_service_http_and_browser(self):
        import os
        if os.environ.get('RUN_SHARED_HISTORY_BROWSER') != '1':
            self.skipTest('Opt-in actual HTTP and browser regression')
        import json
        from pathlib import Path
        from subprocess import run
        # Unknown synthetic template uses the existing local ReportLab fallback;
        # no remote fonts, API calls, private records or PDF-generation mocks.
        template = self.form.template
        template.content_structure = {'sections': [{'type': 'header', 'content': 'SYNTHETIC COURT FORM'}, {'type': 'paragraph', 'content': 'Synthetic applicant record'}]}
        template.save(update_fields=['content_structure'])
        token = Token.objects.get_or_create(user=self.owner)[0].key
        payload = json.dumps({'api_url': self.live_server_url, 'id': str(self.form.pk), 'token': token})
        result = run(['node', 'tests/court-form-pdf.http.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend', input=payload, capture_output=True, text=True, timeout=90)
        # Never print request headers or the synthetic token if the subprocess fails.
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)


class CompletePartyApiTests(TestCase):
    setUp = CourtFormHtmlTests.setUp
    authenticate = CourtFormHtmlTests.authenticate
    def test_case_api_returns_complete_names_and_retains_summary(self):
        from uuid import uuid4
        from django.utils import timezone
        from cases.court_import.models import CaseCourtProvenance
        from cases.court_import.test_party_display import NAMES, FULL
        case = self.form.case
        case.court_imported = True
        case.respondent_name = FULL[:254] + '…'
        case.save(update_fields=['court_imported', 'respondent_name'])
        CaseCourtProvenance.objects.create(case=case, imported_by=self.owner, source_mode='provider', captured_at=timezone.now(), preview_version=uuid4(), original_court_fields={'identifiers': {}, 'parties': {'respondents': NAMES}, 'court': {}, 'status': {}})
        self.authenticate(self.owner)
        response = self.api.get(f'/api/cases/cases/{case.pk}/')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['party_details']['respondents'], NAMES)
        self.assertEqual(response.data['respondent_name'], FULL[:254] + '…')
        case.refresh_from_db()
        self.assertEqual(case.respondent_name, FULL[:254] + '…')
