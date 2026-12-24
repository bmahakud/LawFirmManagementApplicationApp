import json
import os
from hashlib import sha256
from pathlib import Path
from subprocess import run
from tempfile import NamedTemporaryFile
from unittest import skipUnless

from django.core.files.base import ContentFile
from django.test import LiveServerTestCase
from rest_framework.test import APIClient
from rest_framework.authtoken.models import Token

from accounts.models import CustomUser
from firms.models import Firm
from clients.models import Client
from cases.models import Case
from .models import UserDocument
from .models_annotation_shares import PdfSharedVersion


def synthetic_pdf():
    stream = b'BT /F1 16 Tf 50 700 Td (SYNTHETIC SHARED HISTORY TEST) Tj ET'
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Length ' + str(len(stream)).encode() + b' >>\nstream\n' + stream + b'\nendstream']
    data = b'%PDF-1.4\n'; offsets = [0]
    for number, obj in enumerate(objects, 1):
        offsets.append(len(data)); data += str(number).encode() + b' 0 obj\n' + obj + b'\nendobj\n'
    xref = len(data); data += b'xref\n0 6\n0000000000 65535 f \n'
    for offset in offsets[1:]: data += f'{offset:010d} 00000 n \n'.encode()
    return data + f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF'.encode()


@skipUnless(os.environ.get('RUN_SHARED_HISTORY_BROWSER') == '1', 'Opt-in actual local two-app browser test')
class SharedHistoryBrowserTests(LiveServerTestCase):
    def test_four_roles_history_restore_and_collaboration(self):
        self.run_history_workflow('advocate')

    def test_super_admin_history_restore_and_collaboration(self):
        self.run_history_workflow('super_admin')

    def test_firm_admin_history_restore_and_collaboration(self):
        self.run_history_workflow('admin')

    def run_history_workflow(self, owner_role):
        firm = Firm.objects.create(firm_name='Synthetic History Firm', firm_code='SYN-HISTORY')
        actors = {}
        for i, (access, role) in enumerate([('owner', owner_role), ('editor', 'paralegal'), ('viewer', 'client'), ('commenter', 'admin')]):
            actors[access] = CustomUser.objects.create_user(username='synthetic-history-' + access, user_type=role,
                firm=firm, first_name='Synthetic', last_name=access.capitalize(), phone_number=str(9000000400 + i))
        client = Client.objects.create(firm=firm, first_name='Synthetic', last_name='Client', user_account=actors['viewer'])
        case = Case.objects.create(firm=firm, client=client, created_by=actors['owner'], creator_role=owner_role, assigned_advocate=actors['owner'] if owner_role == 'advocate' else None,
                                   assigned_paralegal=actors['editor'], case_title='Synthetic history case')
        pdf = synthetic_pdf()
        document = UserDocument.objects.create(firm=firm, case=case, uploaded_by=actors['owner'], document_title='Synthetic History PDF',
                         document_type='evidence', document_file=ContentFile(pdf, name='synthetic-history.pdf'))
        identifier = f'doc-case-{document.pk}'
        snapshot = {'workspaceId': 'synthetic-history', 'activeDocumentId': identifier, 'activeWorkspaceBoardId': 'default-board',
            'workspaceBoards': [{'id': 'default-board', 'documentId': identifier, 'name': 'Workspace 1',
                                'createdAt': '2026-12-21T00:00:00Z', 'updatedAt': '2026-12-21T00:00:00Z'}],
            'nodes': [{'id': 'history-note', 'workspaceId': 'synthetic-history', 'kind': 'text', 'documentId': identifier,
                       'workspaceBoardId': 'default-board', 'title': 'Synthetic shared note', 'text': 'Synthetic original text',
                       'x': 40, 'y': 60, 'width': 300, 'height': 140, 'targetSurface': 'workspace'}]}
        snapshot['nodes'].append({**snapshot['nodes'][0], 'id': 'history-note-2', 'title': 'Synthetic second note', 'text': 'Synthetic second original', 'y': 250})
        api = APIClient(); api.force_authenticate(actors['owner'])
        response = api.post('/api/documents/annotation-shares/', {'case_id': str(case.pk), 'document_identifier': identifier,
            'source_digest': sha256(pdf).hexdigest(), 'annotations': [], 'workspace_snapshot': snapshot,
            'recipients': [{'user_id': str(actors[name].pk), 'access': access} for name, access in [('editor', 'edit'), ('viewer', 'view'), ('commenter', 'comment')]]}, format='json')
        self.assertEqual(response.status_code, 201)
        # Real saved rows beyond one page, so the browser must reach old history.
        for i in range(22):
            snapshot['nodes'][0]['text'] = 'Synthetic original text' if i == 21 else f'Synthetic archive {i}'
            saved = api.put(f"/api/documents/annotation-shares/{response.data['id']}/workspace/", {
                'revision': i + 1, 'workspace_snapshot': snapshot}, format='json')
            self.assertEqual(saved.status_code, 200)
        payload = {'api_url': self.live_server_url, 'share_id': response.data['id'], 'case_id': str(case.pk), 'actors': {}}
        for name, actor in actors.items():
            api.force_authenticate(actor)
            payload['actors'][name] = {'user': api.get('/api/users/me/').data, 'token': Token.objects.create(user=actor).key}
        result = run(['node', 'tests/shared-history.live.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend',
                     input=json.dumps(payload, default=str), text=True, capture_output=True, timeout=360)
        if result.returncode:
            with NamedTemporaryFile(mode='w', prefix='antlegal-history-browser-', suffix='.log', delete=False) as log:
                log.write(result.stdout + result.stderr)
            self.fail('Local browser history workflow failed. Private diagnostic log: ' + log.name)
        self.assertTrue(PdfSharedVersion.objects.filter(share_id=response.data['id'], kind='restore').exists())
        self.assertTrue(PdfSharedVersion.objects.filter(share_id=response.data['id'], created_by=actors['editor']).exists())

    def test_first_case_open_and_sharing_use_one_viewer_and_history(self):
        from .models_versions import CaseDraftVersion
        firm = Firm.objects.create(firm_name='Synthetic Unified Firm', firm_code='SYN-UNIFIED')
        owner = CustomUser.objects.create_user(username='unified-owner', user_type='advocate', firm=firm,
            first_name='Synthetic', last_name='Owner', phone_number='9000000551')
        viewer = CustomUser.objects.create_user(username='unified-viewer', user_type='client', phone_number='9000000552')
        client = Client.objects.create(firm=firm, first_name='Synthetic Client', user_account=viewer)
        case = Case.objects.create(firm=firm, client=client, created_by=owner, creator_role='advocate', assigned_advocate=owner,
                                   case_title='Synthetic unified drafting case')
        UserDocument.objects.create(firm=firm, case=case, uploaded_by=owner, document_title='Master Case Filing Pack',
            document_type='evidence', document_file=ContentFile(synthetic_pdf(), name='synthetic-unified.pdf'))
        identifier = f'doc-master-{case.pk}'
        snapshot = {'workspaceId': f'workspace-case-{case.pk}', 'activeDocumentId': identifier,
            'activeWorkspaceBoardId': 'default-board', 'workspaceBoards': [{'id': 'default-board', 'documentId': identifier,
                'name': 'Workspace 1', 'createdAt': '2026-12-21T00:00:00Z', 'updatedAt': '2026-12-21T00:00:00Z'}],
            'nodes': [{'id': 'unified-note', 'workspaceId': f'workspace-case-{case.pk}', 'kind': 'text', 'documentId': identifier,
                'workspaceBoardId': 'default-board', 'text': 'Synthetic saved work before sharing',
                'x': 40, 'y': 60, 'width': 300, 'height': 140, 'targetSurface': 'workspace'}]}
        old = CaseDraftVersion.objects.create(case=case, document_identifier=identifier, snapshot_data=snapshot, created_by=owner)
        api = APIClient(); api.force_authenticate(owner)
        payload = {'api_url': self.live_server_url, 'case_id': str(case.pk), 'viewer_id': str(viewer.pk),
                   'actor': {'user': api.get('/api/users/me/').data, 'token': Token.objects.create(user=owner).key}}
        result = run(['node', 'tests/unified-draft.live.cjs'], cwd=Path(__file__).resolve().parents[2] / 'frontend',
                     input=json.dumps(payload, default=str), text=True, capture_output=True, timeout=180)
        if result.returncode:
            with NamedTemporaryFile(mode='w', prefix='antlegal-unified-browser-', suffix='.log', delete=False) as log:
                log.write(result.stdout + result.stderr)
            self.fail('Unified draft browser failed; private log: ' + log.name)
        from .models_annotation_shares import PdfAnnotationShare
        self.assertEqual(PdfAnnotationShare.objects.filter(case=case).count(), 1)
        self.assertTrue(CaseDraftVersion.objects.filter(pk=old.pk).exists())
