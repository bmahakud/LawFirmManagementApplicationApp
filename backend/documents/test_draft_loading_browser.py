"""Opt-in local two-app transport test. Synthetic records and isolated test DB only."""
import json
import os
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory, NamedTemporaryFile
from unittest import skipUnless
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.test import LiveServerTestCase, override_settings
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token

from accounts.models import CustomUser
from firms.models import Firm
from clients.models import Client
from cases.models import Case
from .models import UserDocument, PdfAnnotationShare
from .test_shared_history_browser import synthetic_pdf


@skipUnless(os.environ.get('RUN_DRAFT_LOADING_BROWSER') == '1', 'Opt-in local browser transport test')
class DraftLoadingBrowserTests(LiveServerTestCase):
    def test_parallel_worker_progress_and_expired_excerpt_recovery(self):
        from hashlib import sha256
        print('Synthetic loading check: preparing isolated fixture', flush=True)
        with TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            firm = Firm.objects.create(firm_name='Synthetic Loading Firm', firm_code='SYN-LOAD')
            owner = CustomUser.objects.create_user(username='loading-owner', user_type='advocate', firm=firm, phone_number='9000000911')
            viewer = CustomUser.objects.create_user(username='loading-viewer', user_type='client', phone_number='9000000912')
            client = Client.objects.create(firm=firm, first_name='Synthetic Client', user_account=viewer)
            case = Case.objects.create(firm=firm, client=client, created_by=owner, creator_role='advocate', assigned_advocate=owner, case_title='Synthetic loading case')
            pdf = synthetic_pdf()
            document = UserDocument.objects.create(firm=firm, case=case, uploaded_by=owner, document_title='Synthetic Loading PDF', document_type='evidence', document_file=ContentFile(pdf, name='synthetic-loading.pdf'))
            identifier = f'doc-case-{document.pk}'
            old = f'https://assets.synthetic.invalid/media/draft_versions/excerpts/{case.pk}/fixture.png?expired=1'
            snapshot = {'workspaceId': 'synthetic-load', 'activeDocumentId': identifier, 'activeWorkspaceBoardId': 'default-board',
                'workspaceBoards': [{'id': 'default-board', 'documentId': identifier, 'name': 'Workspace 1', 'createdAt': '2026-12-28T00:00:00Z', 'updatedAt': '2026-12-28T00:00:00Z'}],
                'nodes': [{'id': 'loading-picture', 'workspaceId': 'synthetic-load', 'kind': 'excerpt', 'documentId': identifier, 'workspaceBoardId': 'default-board',
                           'title': 'Synthetic picture', 'imageUrl': old, 'x': 40, 'y': 40, 'width': 300, 'height': 160, 'sourcePageNumber': 1, 'targetSurface': 'workspace'}]}
            print('Synthetic loading check: fixture ready', flush=True)
            api = APIClient(); api.force_authenticate(owner)
            result = api.post('/api/documents/annotation-shares/', {'case_id': str(case.pk), 'document_identifier': identifier, 'source_digest': sha256(pdf).hexdigest(),
                'annotations': [], 'workspace_snapshot': snapshot, 'recipients': [{'user_id': str(viewer.pk), 'access': 'view'}]}, format='json')
            self.assertEqual(result.status_code, 201, result.data)
            print('Synthetic loading check: shared draft created', flush=True)
            share = PdfAnnotationShare.objects.get(pk=result.data['id'])
            revision = share.revision
            api.force_authenticate(viewer)
            payload = {'api_url': self.live_server_url, 'share_id': str(share.pk), 'actor': {'user': api.get('/api/users/me/').data, 'token': Token.objects.create(user=viewer).key}}
            from urllib.request import Request, urlopen
            probe = Request(self.live_server_url + '/api/documents/annotation-shares/' + str(share.pk) + '/pdf/', headers={'Authorization': 'Token ' + payload['actor']['token']})
            with urlopen(probe, timeout=10) as response:
                self.assertEqual(response.read(), pdf)
            print('Synthetic loading check: authenticated PDF HTTP stream passed', flush=True)
            def fake_url(name, request=None):
                return 'https://assets.synthetic.invalid/excerpt.png?attempt=' + ('1' if request and request.path.endswith('/excerpt-url/') else '0')
            print('Synthetic loading check: launching local browser', flush=True)
            with patch('documents.excerpt_assets.excerpt_url', side_effect=fake_url), patch('documents.views_annotation_shares.excerpt_url', side_effect=fake_url):
                with NamedTemporaryFile(mode='w+', prefix='draft-loading-browser-', suffix='.log', delete=False) as output:
                    print('Synthetic browser diagnostics: ' + output.name, flush=True)
                    process = run(['node', 'tests/draft-loading.live.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend', input=json.dumps(payload, default=str), text=True, stdout=output, stderr=output, timeout=150, close_fds=False)
                    output.seek(0)
                    diagnostics = output.read()
            if process.returncode:
                self.fail('Draft loading browser check failed: ' + diagnostics[-2500:])
            share.refresh_from_db()
            self.assertEqual(share.revision, revision)
            self.assertEqual(share.workspace_snapshot['nodes'][0]['imageUrl'], old)
