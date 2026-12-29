from hashlib import sha256
from tempfile import TemporaryDirectory

from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.test import override_settings
from django.urls import reverse
from rest_framework.test import APITestCase

from accounts.models import UserFirmRole
from audit.models import AuditLog
from cases.models import Case
from clients.models import Client
from firms.models import Firm

from .models import CaseDraftVersion, PdfAnnotationShare, UserDocument


class PdfAnnotationShareTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        firm = Firm.objects.create(firm_name="Test Firm", firm_code="ANN-FIRM")
        other_firm = Firm.objects.create(firm_name="Other Firm", firm_code="ANN-OTHER")
        user = get_user_model()
        cls.advocate = user.objects.create_user(username="advocate", user_type="advocate", firm=firm, phone_number="+919000000001")
        cls.colleague = user.objects.create_user(username="colleague", user_type="paralegal", firm=other_firm, phone_number="+919000000002")
        cls.outsider = user.objects.create_user(username="outsider", user_type="advocate", firm=other_firm, phone_number="+919000000003")
        cls.client_user = user.objects.create_user(username="client", user_type="client", phone_number="+919000000004")
        cls.other_client = user.objects.create_user(username="otherclient", user_type="client", firm=firm, phone_number="+919000000006")
        cls.super_admin = user.objects.create_user(username="superadmin", user_type="super_admin", firm=firm, phone_number="+919000000007")
        cls.firm_admin = user.objects.create_user(username="firmadmin", user_type="admin", firm=firm, phone_number="+919000000008")
        cls.unassigned = user.objects.create_user(username="unassigned", user_type="advocate", firm=firm, phone_number="+919000000005")
        UserFirmRole.objects.create(user=cls.colleague, firm=firm, user_type="paralegal")
        client = Client.objects.create(first_name="Case Client", firm=firm, user_account=cls.client_user)
        cls.case = Case.objects.create(
            firm=firm, client=client, assigned_advocate=cls.advocate, case_title="Test Review"
        )
        cls.private_version = CaseDraftVersion.objects.create(case=cls.case, snapshot_data={"internal_note": "Private"})

    def setUp(self):
        storage = TemporaryDirectory()
        self.addCleanup(storage.cleanup)
        settings = override_settings(MEDIA_ROOT=storage.name)
        settings.enable()
        self.addCleanup(settings.disable)
        self.original_pdf = b"%PDF-1.4 test content"
        self.document = UserDocument.objects.create(
            firm=self.case.firm, case=self.case, uploaded_by=self.advocate,
            document_title="Test PDF", document_type="evidence", document_file=ContentFile(self.original_pdf, name="test-review.pdf"),
        )
        self.selection = {"case_id": str(self.case.pk), "document_identifier": f"doc-case-{self.document.pk}"}
        self.annotation = {
            "id": "published-note", "page": 1, "kind": "note", "text": "Published note",
            "rects": [{"x": 0.1, "y": 0.1, "width": 0.1, "height": 0.1}],
            "workspace_notes": ["Private"],
        }
        self.workspace_snapshot = {
            "workspaceId": f"workspace-case-{self.case.pk}",
            "nodes": [{"id": "node-1", "kind": "excerpt", "text": "Key clause"}],
            "anchors": [{"id": "anchor-1", "pageNumber": 1, "textQuote": "Key clause"}],
            "excerpts": [{"id": "exc-1", "anchorId": "anchor-1"}],
        }
        self.client.force_authenticate(self.advocate)

    def create_share(self, recipients, **overrides):
        return self.client.post(reverse("annotation-share-list"), {
            **self.selection,
            "source_digest": sha256(self.original_pdf).hexdigest(),
            "annotations": [self.annotation],
            "workspace_snapshot": self.workspace_snapshot,
            "recipients": [{"user_id": str(person.pk), "access": access} for person, access in recipients],
            **overrides,
        }, format="json")

    def test_firm_and_case_members_can_review_liquidtext_with_independent_permissions(self):
        result = self.client.get(reverse("annotation-share-candidates"), self.selection)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual({person["id"] for person in result.data},
                         {str(user.pk) for user in (self.client_user, self.colleague, self.super_admin, self.firm_admin, self.unassigned)})
        self.assertNotIn(str(self.other_client.pk), {person["id"] for person in result.data})
        result = self.create_share([(self.colleague, "edit"), (self.client_user, "view"), (self.firm_admin, "comment")])
        self.assertEqual(result.status_code, 201, result.data)
        pk = result.data["id"]
        detail = reverse("annotation-share-detail", args=[pk])
        changes = reverse("annotation-share-annotations", args=[pk])
        workspace_url = reverse("annotation-share-workspace", args=[pk])
        recipients = reverse("annotation-share-recipients", args=[pk])
        pdf = reverse("annotation-share-pdf", args=[pk])
        revision = result.data["revision"]

        self.client.force_authenticate(self.client_user)
        result = self.client.get(detail)
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(result.data["access"], "view")
        self.assertNotIn("recipients", result.data)
        self.assertNotIn("case_title", result.data)
        self.assertEqual(result.data["case_id"], str(self.case.pk))
        self.assertIn("shared_at", result.data)
        self.assertNotIn("workspace_notes", result.data["annotations"][0])
        received_list = self.client.get(reverse("annotation-share-list"), {"direction": "received"}).data["results"]
        self.assertNotIn("case_title", received_list[0])
        self.assertEqual(received_list[0]["case_id"], str(self.case.pk))
        self.assertIn("shared_at", received_list[0])
        self.assertEqual(result.data["workspace_snapshot"]["nodes"][0]["text"], "Key clause")
        self.assertEqual(self.client.put(changes, {"revision": revision, "annotations": []}, format="json").status_code, 403)
        self.assertEqual(self.client.put(workspace_url, {"revision": revision, "workspace_snapshot": {}}, format="json").status_code, 403)
        response = self.client.get(pdf)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(b"".join(response.streaming_content), self.original_pdf)
        self.assertEqual(response["Cache-Control"], "private, no-store")

        self.client.force_authenticate(self.firm_admin)
        self.assertEqual(self.client.get(detail).data["access"], "comment")

        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(pdf).status_code, 404)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(self.client.get(reverse("annotation-share-list")).data["count"], 0)

        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.get(reverse("annotation-share-list")).data["count"], 1)

        self.client.force_authenticate(self.advocate)
        sent_list = self.client.get(reverse("annotation-share-list"), {"direction": "sent"}).data["results"]
        self.assertEqual(sent_list[0]["case_title"], "Test Review")
        self.assertEqual(sent_list[0]["case_id"], str(self.case.pk))
        self.assertEqual(len(sent_list[0]["recipients"]), 3)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.put(recipients, {"revision": revision, "recipients": []}, format="json").status_code, 403)
        self.assertEqual(self.client.get(reverse("draft-version-detail", args=[self.private_version.pk])).status_code, 404)
        updated_snap = {**self.workspace_snapshot, "nodes": [{"id": "node-1", "kind": "excerpt", "text": "Edited clause"}]}
        result = self.client.put(workspace_url, {
            "revision": revision,
            "workspace_snapshot": updated_snap,
            "annotations": [{**self.annotation, "text": "Collaboration edit"}],
        }, format="json")
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(self.client.put(workspace_url, {"revision": revision, "workspace_snapshot": updated_snap}, format="json").status_code, 409)

        self.client.force_authenticate(self.advocate)
        result = self.client.put(recipients, {
            "revision": result.data["revision"],
            "recipients": [{"user_id": str(self.colleague.pk), "access": "view"}],
        }, format="json")
        self.assertEqual(result.status_code, 200, result.data)
        revision = result.data["revision"]
        self.assertEqual(set(AuditLog.objects.filter(resource_id=pk).values_list("action", flat=True)),
                         {"annotation_shared", "annotation_access_revoked", "annotation_access_changed"})
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(self.client.get(pdf).status_code, 404)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.get(detail).data["annotations"][0]["text"], "Collaboration edit")
        self.assertEqual(self.client.put(changes, {"revision": revision, "annotations": []}, format="json").status_code, 403)

    def test_create_requires_assigned_advocate_and_eligible_recipient(self):
        self.assertEqual(self.create_share([(self.other_client, "view")]).status_code, 400)
        response = self.create_share([(self.outsider, "edit")])
        self.assertEqual(response.status_code, 400, response.data)
        self.assertEqual(PdfAnnotationShare.objects.count(), 0)
        self.client.force_authenticate(self.unassigned)
        self.assertEqual(self.create_share([(self.colleague, "view")]).status_code, 404)

    def test_super_admin_can_share_own_firm_master_pdf_only(self):
        self.case.created_by = self.super_admin
        self.case.creator_role = 'super_admin'
        self.case.save(update_fields=['created_by', 'creator_role'])
        self.document.document_title = 'Master Case Filing Pack'
        self.document.save(update_fields=['document_title'])
        selection = {**self.selection, 'document_identifier': f'doc-master-{self.case.pk}'}
        listing = reverse('annotation-share-list')
        candidates = reverse('annotation-share-candidates')
        self.client.force_authenticate(self.super_admin)
        current = self.client.get(listing, {**selection, 'current': 1})
        self.assertEqual(current.status_code, 200)
        self.assertEqual(current.data['count'], 0)
        self.assertEqual(self.client.get(candidates, selection).status_code, 200)
        response = self.create_share([(self.advocate, 'edit')], **selection)
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data['owner_role'], 'super_admin')
        detail = reverse('annotation-share-detail', args=[response.data['id']])
        self.assertEqual(self.client.get(listing, {**selection, 'current': 1}).data['count'], 1)
        self.assertEqual(self.client.get(detail).data['access'], 'manage')
        self.client.force_authenticate(self.firm_admin)
        self.assertEqual(self.client.get(listing, {**selection, 'current': 1}).status_code, 404)
        self.client.force_authenticate(self.advocate)
        self.assertEqual(self.client.get(detail).data['access'], 'edit')
        self.assertNotIn('owner_role', self.client.get(detail).data)
        other = get_user_model().objects.create_user(username='other-owner', user_type='super_admin', firm=self.outsider.firm, phone_number='+919000000020')
        self.client.force_authenticate(other)
        self.assertEqual(self.client.get(candidates, selection).status_code, 404)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(self.create_share([(self.outsider, 'edit')], **selection).status_code, 404)
        UserFirmRole.objects.filter(user=self.super_admin, firm=self.case.firm).update(is_active=False)
        self.client.force_authenticate(self.super_admin)
        self.assertEqual(self.client.get(detail).status_code, 404)

    def test_sharing_preserves_long_anchor_ids_in_annotations_and_history(self):
        anchor_id = 'anchor-doc-master-' + 'synthetic-record-' * 35
        self.annotation['id'] = anchor_id
        self.workspace_snapshot['anchors'][0]['id'] = anchor_id
        result = self.create_share([(self.super_admin, 'edit')])
        self.assertEqual(result.status_code, 201, result.data)
        share_id = result.data['id']
        self.assertEqual(result.data['annotations'][0]['id'], anchor_id)
        share = PdfAnnotationShare.objects.get(pk=share_id)
        self.assertEqual(share.annotations[0]['id'], anchor_id)
        response = self.client.put(
            reverse('annotation-share-workspace', args=[share_id]),
            {'revision': share.revision, 'workspace_snapshot': self.workspace_snapshot,
             'annotations': [self.annotation]}, format='json',
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['annotations'][0]['id'], anchor_id)

    def test_master_pack_recompile_keeps_share_and_remaps_pages(self):
        from .services.pdf_merger import _sync_master_pack_shares
        self.document.document_title = f'Master Case Filing Pack ({self.case.case_title})'
        self.document.save(update_fields=['document_title'])
        self.workspace_snapshot['nodes'][0]['sourcePageNumber'] = 1
        selection = {**self.selection, 'document_identifier': f'doc-master-{self.case.pk}'}
        self.client.force_authenticate(self.advocate)
        created = self.create_share([(self.super_admin, 'comment')], **selection)
        self.assertEqual(created.status_code, 201, created.data)
        share_id = created.data['id']
        old_file_name = self.document.document_file.name
        new_bytes = b'%PDF-1.4 recompiled master pack'
        self.document.document_file.save('master-pack-recompiled.pdf', ContentFile(new_bytes), save=True)
        new_file_name = self.document.document_file.name
        self.assertNotEqual(old_file_name, new_file_name)

        _sync_master_pack_shares(
            case_id=self.case.pk,
            doc_ident=selection['document_identifier'],
            master_title=self.document.document_title,
            previous_file_name=old_file_name,
            new_file_name=new_file_name,
            actor=self.advocate,
            page_mapping={'1': 3},
        )

        listing = reverse('annotation-share-list')
        # Owner still finds the exact same share on current=1
        owner_list = self.client.get(listing, {**selection, 'current': 1})
        self.assertEqual(owner_list.status_code, 200)
        self.assertEqual(owner_list.data['count'], 1)
        self.assertEqual(owner_list.data['results'][0]['id'], share_id)

        # Super Admin still has comment access and sees remapped annotations & new PDF
        self.client.force_authenticate(self.super_admin)
        admin_list = self.client.get(listing, {**selection, 'current': 1})
        self.assertEqual(admin_list.status_code, 200)
        self.assertEqual(admin_list.data['count'], 1)
        self.assertEqual(admin_list.data['results'][0]['id'], share_id)
        self.assertEqual(admin_list.data['results'][0]['access'], 'comment')

        detail = self.client.get(reverse('annotation-share-detail', args=[share_id]))
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['access'], 'comment')
        self.assertEqual(detail.data['annotations'][0]['page'], 3)
        self.assertEqual(detail.data['workspace_snapshot']['anchors'][0]['pageNumber'], 3)
        self.assertEqual(detail.data['workspace_snapshot']['nodes'][0]['sourcePageNumber'], 3)

        pdf_resp = self.client.get(reverse('annotation-share-pdf', args=[share_id]))
        self.assertEqual(pdf_resp.status_code, 200)
        self.assertEqual(b''.join(pdf_resp.streaming_content), new_bytes)

        # Latest shared version records the new file_name
        share = PdfAnnotationShare.objects.get(pk=share_id)
        self.assertEqual(share.versions.first().source_file_name, new_file_name)

        # Verify fallback healing when a share drifted on an earlier recompile
        newer_bytes = b'%PDF-1.4 recompiled again'
        self.document.document_file.save('master-pack-recompiled-2.pdf', ContentFile(newer_bytes), save=True)
        _sync_master_pack_shares(
            case_id=self.case.pk,
            doc_ident=selection['document_identifier'],
            master_title=self.document.document_title,
            previous_file_name='stale/nonexistent/old-pack.pdf',
            new_file_name=self.document.document_file.name,
            actor=self.advocate,
        )
        healed = PdfAnnotationShare.objects.get(pk=share_id)
        self.assertEqual(healed.file_name, self.document.document_file.name)

        # Verify manifest-based remapping even when fallback page_mapping is stale/identity
        old_manifest = [
            {'id': 'doc-a', 'title': 'Annexure A', 'start_page': 2, 'end_page': 4, 'page_count': 3},
            {'id': 'doc-b', 'title': 'Petition', 'start_page': 5, 'end_page': 7, 'page_count': 3},
        ]
        new_manifest = [
            {'id': 'doc-b', 'title': 'Petition', 'start_page': 2, 'end_page': 4, 'page_count': 3},
            {'id': 'doc-a', 'title': 'Annexure A', 'start_page': 5, 'end_page': 7, 'page_count': 3},
        ]
        healed.workspace_snapshot['currentFilingPackManifest'] = old_manifest
        healed.workspace_snapshot['anchors'][0]['pageNumber'] = 2
        healed.workspace_snapshot['nodes'][0]['sourcePageNumber'] = 2
        healed.workspace_snapshot['nodes'][0]['title'] = 'PAGE 2'
        healed.annotations[0]['page'] = 2
        healed.save(update_fields=['workspace_snapshot', 'annotations'])
        _sync_master_pack_shares(
            case_id=self.case.pk,
            doc_ident=selection['document_identifier'],
            master_title=self.document.document_title,
            previous_file_name=healed.file_name,
            new_file_name=healed.file_name,
            actor=self.advocate,
            page_mapping={'1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7},
            new_manifest=new_manifest,
        )
        remapped = PdfAnnotationShare.objects.get(pk=share_id)
        self.assertEqual(remapped.workspace_snapshot['currentFilingPackManifest'], new_manifest)
        self.assertEqual(remapped.workspace_snapshot['anchors'][0]['pageNumber'], 5)
        self.assertEqual(remapped.workspace_snapshot['nodes'][0]['sourcePageNumber'], 5)
        self.assertEqual(remapped.workspace_snapshot['nodes'][0]['title'], 'PAGE 5')
        self.assertEqual(remapped.annotations[0]['page'], 5)

    def test_recompiled_pdf_keeps_shared_workspace_and_comment_access(self):
        from documents.services.pdf_merger import _sync_master_pack_shares
        self.workspace_snapshot['anchors'][0]['pageNumber'] = 2
        self.workspace_snapshot['nodes'][0].update(sourcePageNumber=2, x=120, y=240)
        self.annotation['page'] = 2
        response = self.create_share([(self.super_admin, 'comment')])
        self.assertEqual(response.status_code, 201, response.data)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        old_file = share.file_name
        self.document.document_file.save('recompiled.pdf', ContentFile(b'%PDF-1.4 synthetic replacement'))
        old = [{'id': 'synthetic-source', 'start_page': 2, 'end_page': 2, 'page_count': 1}]
        new = [{'id': 'synthetic-source', 'start_page': 4, 'end_page': 4, 'page_count': 1}]
        _sync_master_pack_shares(
            self.case.pk, share.document_identifier, self.document.document_title,
            share.file_name, self.document.document_file.name, actor=self.advocate,
            page_mapping={'2': 4}, new_manifest=new,
        )
        share.refresh_from_db()
        self.assertEqual(share.file_name, self.document.document_file.name)
        self.assertEqual(share.annotations[0]['page'], 4)
        self.assertEqual(share.workspace_snapshot['nodes'][0]['sourcePageNumber'], 4)
        self.assertEqual(share.workspace_snapshot['nodes'][0]['x'], 120)
        self.assertEqual(share.versions.first().source_file_name, share.file_name)
        self.assertTrue(share.versions.filter(source_file_name=old_file).exists())
        revision = share.revision
        _sync_master_pack_shares(
            self.case.pk, share.document_identifier, self.document.document_title,
            share.file_name, share.file_name, actor=self.advocate, new_manifest=new,
        )
        share.refresh_from_db()
        self.assertEqual(share.revision, revision)
        self.client.force_authenticate(self.super_admin)
        current = self.client.get(reverse('annotation-share-list'), {**self.selection, 'current': '1'})
        self.assertEqual(current.data['results'][0]['id'], str(share.pk))
        self.assertEqual(current.data['results'][0]['access'], 'comment')
        detail = self.client.get(reverse('annotation-share-detail', args=[share.pk]))
        self.assertEqual(detail.data['workspace_snapshot']['nodes'][0]['x'], 120)
        self.assertTrue(detail.data['pdf_revision'])

    def test_case_creator_hierarchy_and_explicit_case_draft_access(self):
        from firms.models import Branch
        from cases.access import case_access
        firm = self.case.firm
        branch = Branch.objects.create(firm=firm, branch_name='Branch A', city='Test', state='Test')
        other_branch = Branch.objects.create(firm=firm, branch_name='Branch B', city='Test', state='Test')
        UserFirmRole.objects.filter(user=self.advocate, firm=firm).update(branch=branch)
        UserFirmRole.objects.filter(user=self.firm_admin, firm=firm).update(branch=branch)
        other_admin = get_user_model().objects.create_user(username='other-admin', user_type='admin', firm=firm, phone_number='+919000000021')
        UserFirmRole.objects.filter(user=other_admin, firm=firm).update(branch=other_branch)
        self.case.created_by = self.advocate
        self.case.creator_role = 'advocate'
        self.case.branch = branch
        self.case.save(update_fields=['created_by', 'creator_role', 'branch'])
        admin_case = Case.objects.create(firm=firm, branch=branch, client=self.case.client, created_by=self.firm_admin, creator_role='admin')
        super_case = Case.objects.create(firm=firm, branch=branch, client=self.case.client, created_by=self.super_admin, creator_role='super_admin')
        self.assertEqual(case_access(self.advocate, self.case), 'manage')
        self.assertEqual(case_access(self.super_admin, self.case), 'view')
        self.assertEqual(case_access(self.firm_admin, self.case), 'view')
        self.assertIsNone(case_access(other_admin, self.case))
        self.assertIsNone(case_access(self.client_user, self.case))
        self.assertEqual(case_access(self.firm_admin, admin_case), 'manage')
        self.assertEqual(case_access(self.super_admin, admin_case), 'view')
        self.assertIsNone(case_access(self.advocate, admin_case))
        self.assertEqual(case_access(self.super_admin, super_case), 'manage')
        self.assertIsNone(case_access(self.firm_admin, super_case))
        self.assertIsNone(case_access(self.advocate, super_case))
        detail = reverse('case-detail', args=[self.case.pk])
        self.client.force_authenticate(self.super_admin)
        self.assertEqual(self.client.get(detail).data['access'], 'view')
        self.assertEqual(self.client.patch(detail, {'case_title': 'Forbidden'}, format='json').status_code, 403)
        for endpoint in ('reorder-filing-pack', 'set-bookmark-group', 'generate-merged-pdf'):
            url = f'/api/documents/{endpoint}/'
            result = self.client.post(url, {'case_id': str(self.case.pk)}, format='json')
            self.assertEqual(result.status_code, 403, result.data)
            self.assertIn('edit access', str(result.data['detail']))
            self.client.force_authenticate(other_admin)
            self.assertEqual(self.client.post(url, {'case_id': str(self.case.pk)}, format='json').status_code, 404)
            self.client.force_authenticate(self.super_admin)
        self.assertEqual(self.create_share([(self.client_user, 'view')]).status_code, 404)
        UserFirmRole.objects.filter(user=self.advocate, firm=firm).update(branch=None)
        self.assertIsNone(case_access(self.firm_admin, self.case))
        self.assertEqual(case_access(self.super_admin, self.case), 'view')
        self.client.force_authenticate(self.advocate)
        response = self.create_share([(self.firm_admin, 'edit'), (self.client_user, 'view')])
        self.assertEqual(response.status_code, 201, response.data)
        share_id = response.data['id']
        share_detail = reverse('annotation-share-detail', args=[share_id])
        self.client.force_authenticate(self.firm_admin)
        self.assertEqual(self.client.get(detail).data['access'], 'edit')
        self.assertEqual(self.client.get(share_detail).data['access'], 'edit')
        self.assertEqual(self.client.get(f'/api/documents/annotation-shares/{share_id}/versions/').status_code, 200)
        self.assertEqual(self.client.put(reverse('annotation-share-recipients', args=[share_id]), {'revision': response.data['revision'], 'recipients': []}, format='json').status_code, 403)
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.get(detail).data['access'], 'view')
        self.assertEqual(self.client.get(share_detail).data['access'], 'view')
        self.client.force_authenticate(self.advocate)
        result = self.client.put(reverse('annotation-share-recipients', args=[share_id]), {'revision': response.data['revision'], 'recipients': []}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.get(detail).status_code, 404)
        self.assertEqual(self.client.get(share_detail).status_code, 404)
        self.assertEqual(case_access(self.super_admin, self.case), 'view')

    def test_shared_permissions_apply_to_all_drafts_and_revocation_removes_case_access(self):
        first = self.create_share([(self.colleague, 'edit')])
        self.assertEqual(first.status_code, 201, first.data)
        second_pdf = UserDocument.objects.create(firm=self.case.firm, case=self.case, uploaded_by=self.advocate,
            document_title='Second synthetic PDF', document_type='evidence',
            document_file=ContentFile(self.original_pdf, name='second-permission-test.pdf'))
        second = self.create_share([(self.colleague, 'edit'), (self.client_user, 'view')], document_identifier=f'doc-case-{second_pdf.pk}')
        self.assertEqual(second.status_code, 201, second.data)
        first_url = reverse('annotation-share-detail', args=[first.data['id']])
        second_url = reverse('annotation-share-detail', args=[second.data['id']])
        case_url = reverse('case-detail', args=[self.case.pk])
        first_detail = self.client.get(first_url).data
        self.assertEqual({item['id'] for item in first_detail['recipients']}, {str(self.colleague.pk), str(self.client_user.pk)})
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.get(first_url).data['access'], 'view')
        self.assertEqual(self.client.get(second_url).data['access'], 'view')
        self.assertEqual(self.client.get(case_url).data['access'], 'view')
        self.client.force_authenticate(self.advocate)
        result = self.client.put(reverse('annotation-share-recipients', args=[first.data['id']]), {
            'revision': first_detail['revision'], 'recipients': [{'user_id': str(self.colleague.pk), 'access': 'comment'}],
        }, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.get(case_url).status_code, 404)
        self.assertEqual(self.client.get(second_url).status_code, 404)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.get(first_url).data['access'], 'comment')
        self.assertEqual(self.client.get(second_url).data['access'], 'comment')
        self.assertEqual(self.client.get(case_url).data['access'], 'comment')

    def test_unlinked_case_client_can_set_up_account_and_receive_draft(self):
        client = self.case.client
        client.user_account = None
        client.email = "case-prospect@example.test"
        client.phone_number = "+919000000019"
        client.save()
        url = reverse("annotation-share-setup-case-client")
        candidates = self.client.get(reverse("annotation-share-candidates"), self.selection)
        prospect = next(person for person in candidates.data if person["id"] == str(client.pk))
        self.assertTrue(prospect["needs_account"])
        self.assertEqual(prospect["email"], client.email)
        self.assertEqual(self.create_share([(client, "view")]).status_code, 400)

        self.client.force_authenticate(self.unassigned)
        self.assertEqual(self.client.post(url, self.selection, format="json").status_code, 404)
        self.client.force_authenticate(self.advocate)
        response = self.client.post(url, self.selection, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        client.refresh_from_db()
        account = client.user_account
        self.assertEqual(response.data["id"], str(account.pk))
        self.assertEqual(account.email, client.email)
        self.assertFalse(account.has_usable_password())
        self.assertEqual(self.client.post(url, self.selection, format="json").data["id"], str(account.pk))

        shared = self.create_share([(account, "view")])
        self.assertEqual(shared.status_code, 201, shared.data)
        self.client.force_authenticate(account)
        inbox = self.client.get(reverse("annotation-share-notifications"))
        self.assertEqual(inbox.data["results"][0]["id"], shared.data["id"])

    def test_client_setup_leaves_existing_contact_accounts_unlinked(self):
        client = self.case.client
        client.user_account = None
        client.email = "used@example.test"
        client.phone_number = "+919000000019"
        client.save()
        self.other_client.email = client.email.upper()
        self.other_client.save(update_fields=["email"])
        response = self.client.post(reverse("annotation-share-setup-case-client"), self.selection, format="json")
        self.assertEqual(response.status_code, 400)
        client.refresh_from_db()
        self.assertIsNone(client.user_account_id)

    def test_share_without_annotations_and_comment_access_is_separate_from_edit(self):
        response = self.create_share([(self.colleague, "comment"), (self.client_user, "view")], annotations=[])
        self.assertEqual(response.status_code, 201, response.data)
        pk = response.data["id"]
        comments = reverse("annotation-share-comments", args=[pk])
        changes = reverse("annotation-share-annotations", args=[pk])
        payload = {"page": 2, "text": "Check page two."}
        self.client.force_authenticate(self.colleague)
        response = self.client.post(comments, {**payload, "author_name": "Someone else"}, format="json")
        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["author_name"], self.colleague.username)
        self.assertTrue(response.data["can_remove"])
        self.assertEqual(response.data["page"], 2)
        remove = reverse("annotation-share-remove-comment", args=[pk, response.data["id"]])
        self.assertEqual(self.client.put(changes, {"revision": 1, "annotations": [self.annotation]}, format="json").status_code, 403)
        self.assertEqual(self.client.get(reverse("annotation-share-pdf", args=[pk])).status_code, 200)

        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.post(comments, payload, format="json").status_code, 403)
        self.assertEqual(self.client.delete(remove).status_code, 403)
        response = self.client.get(comments)
        self.assertEqual(response.data[0]["text"], payload["text"])
        self.assertFalse(response.data[0]["can_remove"])

        self.client.force_authenticate(self.advocate)
        self.assertEqual(self.client.delete(remove).status_code, 404)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.get(comments).status_code, 404)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.delete(remove).status_code, 204)
        self.assertEqual(self.client.get(comments).data, [])

    def test_notification_tracks_access_and_opening_marks_it_read(self):
        result = self.create_share([(self.colleague, "view")])
        self.assertEqual(result.status_code, 201, result.data)
        share_id = result.data["id"]
        notifications = reverse("annotation-share-notifications")
        listing = reverse("annotation-share-list")
        seen = reverse("annotation-share-seen", args=[share_id])
        recipients = reverse("annotation-share-recipients", args=[share_id])

        self.assertEqual(self.create_share([(self.colleague, "edit")]).status_code, 409)
        self.assertEqual(self.client.get(listing, {**self.selection, "current": 1}).data["count"], 1)
        self.assertEqual(self.client.get(listing, {"direction": "sent"}).data["count"], 1)
        self.assertEqual(self.client.get(listing, {"direction": "received"}).data["count"], 0)
        self.assertEqual(self.client.get(notifications).data["unread_count"], 0)

        self.client.force_authenticate(self.colleague)
        notice = self.client.get(notifications).data
        self.assertEqual(notice["unread_count"], 1)
        self.assertEqual(notice["results"][0]["id"], share_id)
        self.assertEqual(self.client.get(listing, {"direction": "received"}).data["count"], 1)
        self.assertEqual(self.client.post(seen).status_code, 204)
        self.assertEqual(self.client.get(notifications).data["unread_count"], 0)

        self.client.force_authenticate(self.advocate)
        result = self.client.put(recipients, {
            "revision": result.data["revision"],
            "recipients": [{"user_id": str(self.colleague.pk), "access": "comment"}],
        }, format="json")
        self.assertEqual(result.status_code, 200, result.data)
        self.client.force_authenticate(self.colleague)
        notice = self.client.get(notifications).data
        self.assertEqual(notice["unread_count"], 1)
        self.assertEqual(notice["results"][0]["access"], "comment")

        self.client.force_authenticate(self.advocate)
        self.assertEqual(self.client.put(recipients, {"revision": result.data["revision"], "recipients": []}, format="json").status_code, 200)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.get(notifications).data["results"], [])
        self.assertEqual(self.client.post(seen).status_code, 404)

    def test_share_keeps_pdf_revision_and_rechecks_firm_membership(self):
        response = self.create_share([(self.colleague, "view")])
        self.assertEqual(response.status_code, 201, response.data)
        pdf = reverse("annotation-share-pdf", args=[response.data["id"]])
        self.document.document_file.save("test-review.pdf", ContentFile(b"%PDF-1.4 replacement"))
        stale = self.create_share([(self.colleague, "view")])
        self.assertEqual(stale.status_code, 409)
        self.client.force_authenticate(self.colleague)
        response = self.client.get(pdf)
        self.assertEqual(b"".join(response.streaming_content), self.original_pdf)
        UserFirmRole.objects.filter(user=self.colleague, firm=self.case.firm).update(is_active=False)
        self.assertEqual(self.client.get(pdf).status_code, 404)

    def test_review_comment_can_attach_to_a_workspace_annotation(self):
        shared = self.create_share([(self.colleague, "comment"), (self.client_user, "view")])
        self.assertEqual(shared.status_code, 201, shared.data)
        share_id = shared.data["id"]
        url = reverse("annotation-share-comments", args=[share_id])
        payload = {"page": 1, "text": "Please check this.", "workspace_node_id": "node-1", "workspace_label": "Ignored"}
        self.client.force_authenticate(self.client_user)
        self.assertEqual(self.client.post(url, payload, format="json").status_code, 403)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.client.post(url, {**payload, "workspace_node_id": "missing"}, format="json").status_code, 400)
        posted = self.client.post(url, payload, format="json")
        self.assertEqual(posted.status_code, 201, posted.data)
        self.assertEqual(posted.data["workspace_label"], "Key clause")
        self.client.force_authenticate(self.advocate)
        synced = self.client.get(reverse("annotation-share-sync", args=[share_id]))
        self.assertEqual(synced.data["comments"][0]["workspace_node_id"], "node-1")
        self.assertEqual(synced.data["comments"][0]["workspace_label"], "Key clause")

    def test_sync_returns_unchanged_until_workspace_comment_or_access_changes(self):
        created = self.create_share([(self.colleague, "edit")])
        self.assertEqual(created.status_code, 201, created.data)
        share_id = created.data["id"]
        sync_url = reverse("annotation-share-sync", args=[share_id])
        workspace_url = reverse("annotation-share-workspace", args=[share_id])
        comments_url = reverse("annotation-share-comments", args=[share_id])

        self.client.force_authenticate(self.colleague)
        initial = self.client.get(sync_url)
        self.assertEqual(initial.status_code, 200, initial.data)
        self.assertTrue(initial.data["changed"])
        rev = initial.data["detail"]["revision"]

        idle = self.client.get(sync_url, {
            "revision": rev, "access": "edit", "comment_count": 0, "last_comment_id": "",
        })
        self.assertEqual(idle.status_code, 200)
        self.assertEqual(idle.data, {"changed": False, "revision": rev, "access": "edit"})

        self.client.force_authenticate(self.advocate)
        updated = self.client.put(workspace_url, {
            "revision": rev,
            "workspace_snapshot": {**self.workspace_snapshot, "nodes": [{"id": "node-2", "text": "Synced"}]},
        }, format="json")
        self.assertEqual(updated.status_code, 200, updated.data)

        self.client.force_authenticate(self.colleague)
        after_edit = self.client.get(sync_url, {
            "revision": rev, "access": "edit", "comment_count": 0, "last_comment_id": "",
        })
        self.assertTrue(after_edit.data["changed"])
        rev = after_edit.data["detail"]["revision"]
        self.assertEqual(after_edit.data["detail"]["workspace_snapshot"]["nodes"][0]["text"], "Synced")

        posted = self.client.post(comments_url, {"page": 1, "text": "Live comment"}, format="json")
        self.assertEqual(posted.status_code, 201, posted.data)
        comment_id = posted.data["id"]

        after_comment = self.client.get(sync_url, {
            "revision": rev, "access": "edit", "comment_count": 0, "last_comment_id": "",
        })
        self.assertTrue(after_comment.data["changed"])
        self.assertEqual(len(after_comment.data["comments"]), 1)

        still_synced = self.client.get(sync_url, {
            "revision": rev, "access": "edit", "comment_count": 1, "last_comment_id": comment_id,
        })
        self.assertEqual(still_synced.data, {"changed": False, "revision": rev, "access": "edit"})

    def ensure_draft(self, **values):
        return self.client.post('/api/documents/annotation-shares/ensure-case-draft/', {**self.selection, **values}, format='json')

    def test_first_open_creates_private_workspace_without_recipients_and_is_idempotent(self):
        response = self.ensure_draft()
        self.assertEqual(response.status_code, 200, response.data)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertEqual(share.shared_by_id, self.advocate.pk)
        self.assertFalse(share.case_access_authorized)
        self.assertEqual(share.recipients.count(), 0)
        self.assertEqual(share.versions.count(), 1)
        self.assertEqual(self.ensure_draft().data['id'], response.data['id'])
        self.assertEqual(PdfAnnotationShare.objects.count(), 1)

    def test_first_open_preserves_latest_saved_workspace_and_older_private_versions(self):
        saved = CaseDraftVersion.objects.create(case=self.case, document_identifier=self.selection['document_identifier'],
            snapshot_data=self.workspace_snapshot, version_number=2, created_by=self.advocate)
        response = self.ensure_draft()
        self.assertEqual(response.status_code, 200, response.data)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertEqual(share.workspace_snapshot, self.workspace_snapshot)
        self.assertTrue(CaseDraftVersion.objects.filter(pk=saved.pk).exists())
        self.assertTrue(CaseDraftVersion.objects.filter(pk=self.private_version.pk).exists())
        self.assertEqual(share.versions.first().created_at, saved.created_at)

    def test_first_open_reuses_existing_shared_workspace_and_history(self):
        existing = self.create_share([(self.super_admin, 'edit')])
        self.assertEqual(existing.status_code, 201)
        response = self.ensure_draft()
        self.assertEqual(response.data['id'], existing.data['id'])
        self.assertEqual(PdfAnnotationShare.objects.count(), 1)
        self.assertEqual(PdfAnnotationShare.objects.get(pk=response.data['id']).recipients.count(), 1)

    def test_viewer_first_open_never_becomes_owner_or_gets_history(self):
        self.client.force_authenticate(self.super_admin)
        response = self.ensure_draft()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data['access'], 'view')
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertEqual(share.shared_by_id, self.advocate.pk)
        self.assertEqual(self.client.get(f'/api/documents/annotation-shares/{share.pk}/versions/').status_code, 403)
        self.assertEqual(self.client.put(f'/api/documents/annotation-shares/{share.pk}/workspace/',
            {'revision': 1, 'workspace_snapshot': {}}, format='json').status_code, 403)

    def test_first_open_denies_outsiders_clients_and_invalid_identifiers(self):
        self.assertEqual(self.ensure_draft(document_identifier='unrelated').status_code, 404)
        for actor in (self.outsider, self.client_user):
            self.client.force_authenticate(actor)
            self.assertEqual(self.ensure_draft().status_code, 404)
        self.assertEqual(PdfAnnotationShare.objects.count(), 0)

    def test_first_open_with_no_documents_returns_actionable_empty_state(self):
        self.document.delete()
        response = self.ensure_draft(document_identifier=f'doc-master-{self.case.pk}')
        self.assertEqual(response.status_code, 409)
        self.assertIn('Add case documents', response.data['detail'])
        self.assertEqual(PdfAnnotationShare.objects.count(), 0)

    def test_sharing_permissions_update_same_workspace_and_history(self):
        response = self.ensure_draft()
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        base = f'/api/documents/annotation-shares/{share.pk}/'
        result = self.client.put(base + 'workspace/', {'revision': 1, 'workspace_snapshot': self.workspace_snapshot}, format='json')
        self.assertEqual(result.status_code, 200)
        result = self.client.put(base + 'recipients/', {'revision': result.data['revision'],
            'recipients': [{'user_id': str(self.super_admin.pk), 'access': 'edit'}]}, format='json')
        self.assertEqual(result.status_code, 200, result.data)
        self.assertEqual(self.ensure_draft().data['id'], str(share.pk))
        self.client.force_authenticate(self.super_admin)
        self.assertEqual(self.ensure_draft().data['access'], 'edit')
        self.assertEqual(self.client.get(base + 'versions/').status_code, 200)
        self.assertEqual(PdfAnnotationShare.objects.count(), 1)

    def test_initial_workspace_does_not_publish_private_undo_stacks(self):
        previous = CaseDraftVersion.objects.create(case=self.case, document_identifier=self.selection['document_identifier'],
            snapshot_data={**self.workspace_snapshot, 'historyPast': [{'private': 'old draft'}], 'historyFuture': []})
        response = self.ensure_draft()
        self.assertEqual(response.status_code, 200)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertNotIn('historyPast', share.workspace_snapshot)
        self.assertNotIn('historyFuture', share.workspace_snapshot)
        previous.refresh_from_db()
        self.assertIn('historyPast', previous.snapshot_data)

    def test_first_open_compiles_missing_master_from_existing_pdf(self):
        from .test_shared_history_browser import synthetic_pdf
        from django.core.files.base import ContentFile
        self.document.document_file.save('valid-first-open.pdf', ContentFile(synthetic_pdf()), save=True)
        response = self.ensure_draft(document_identifier=f'doc-master-{self.case.pk}')
        self.assertEqual(response.status_code, 200, response.data)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertEqual(share.document_identifier, f'doc-master-{self.case.pk}')
        self.assertTrue(UserDocument.objects.filter(case=self.case, document_title__icontains='Master Case Filing Pack').exists())
        self.assertEqual(share.recipients.count(), 0)

    def test_excerpt_urls_are_renewed_without_changing_saved_snapshots(self):
        from unittest.mock import patch
        expired = f'https://storage.invalid/media/draft_versions/excerpts/{self.case.pk}/abcdef012345.png?X-Amz-Expires=60&old=1'
        self.workspace_snapshot['nodes'][0]['imageUrl'] = expired
        with patch('documents.excerpt_assets.default_storage.url', return_value='https://storage.invalid/fresh.png?token=synthetic') as signing:
            response = self.create_share([(self.client_user, 'view')])
            self.assertEqual(response.status_code, 201, response.data)
            self.assertEqual(response.data['workspace_snapshot']['nodes'][0]['imageUrl'], expired)
            self.assertEqual(response.data['excerpt_urls'][expired], 'https://storage.invalid/fresh.png?token=synthetic')
            signing.assert_called_with(f'draft_versions/excerpts/{self.case.pk}/abcdef012345.png', expire=900)
        share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.assertEqual(share.workspace_snapshot['nodes'][0]['imageUrl'], expired)
        self.client.force_authenticate(self.client_user)
        endpoint = reverse('annotation-share-excerpt-asset', args=[share.pk])
        with patch('documents.excerpt_assets.default_storage.url', return_value='https://storage.invalid/renewed.png'):
            renewed = self.client.post(endpoint, {'image_url': expired}, format='json')
        self.assertEqual(renewed.status_code, 200, renewed.data)
        self.assertEqual(renewed['Cache-Control'], 'private, no-store')
        self.assertEqual(renewed.data['url'], 'https://storage.invalid/renewed.png')
        share.refresh_from_db()
        self.assertEqual(share.revision, response.data['revision'])
        self.assertEqual(share.workspace_snapshot['nodes'][0]['imageUrl'], expired)

    def test_excerpt_renewal_rejects_cross_case_unknown_and_unauthorized_requests(self):
        response = self.create_share([(self.client_user, 'view')])
        endpoint = reverse('annotation-share-excerpt-asset', args=[response.data['id']])
        self.client.force_authenticate(self.client_user)
        for value in ['https://storage.invalid/private.png', f'https://storage.invalid/draft_versions/excerpts/{self.case.pk}/../secret.png', 'http://[broken']:
            self.assertEqual(self.client.post(endpoint, {'image_url': value}, format='json').status_code, 400)
        unknown = f'https://storage.invalid/draft_versions/excerpts/{self.case.pk}/unknown.png'
        self.assertEqual(self.client.post(endpoint, {'image_url': unknown}, format='json').status_code, 404)
        self.client.force_authenticate(self.outsider)
        self.assertEqual(self.client.post(endpoint, {'image_url': unknown}, format='json').status_code, 404)
        self.client.force_authenticate(None)
        self.assertIn(self.client.post(endpoint, {'image_url': unknown}, format='json').status_code, (401, 403))

    def test_assigned_advocate_is_listed_with_default_edit_access(self):
        from cases.access import case_access
        self.case.created_by = self.firm_admin
        self.case.creator_role = 'admin'
        self.case.save(update_fields=['created_by', 'creator_role'])
        self.client.force_authenticate(self.firm_admin)
        result = self.client.get(reverse('annotation-share-candidates'), self.selection)
        self.assertEqual(result.status_code, 200, result.data)
        people = {person['id']: person for person in result.data}
        assigned = people[str(self.advocate.pk)]
        self.assertEqual(assigned['default_access'], 'edit')
        self.assertEqual(assigned['effective_access'], case_access(self.advocate, self.case))
        self.assertEqual(assigned['access_source'], 'assignment')
        self.assertIsNone(assigned['granted_access'])
        self.assertEqual(people[str(self.super_admin.pk)]['default_access'], 'view')
        self.assertIsNone(people[str(self.client_user.pk)]['default_access'])
        self.assertIsNone(people[str(self.unassigned.pk)]['default_access'])
        # A historical lower explicit grant must not hide assignment-based editing.
        response = self.create_share([(self.advocate, 'view')])
        self.assertEqual(response.status_code, 201, response.data)
        result = self.client.get(reverse('annotation-share-candidates'), self.selection)
        assigned = next(person for person in result.data if person['id'] == str(self.advocate.pk))
        self.assertEqual(assigned['granted_access'], 'view')
        self.assertEqual(assigned['effective_access'], 'edit')
        self.client.force_authenticate(self.advocate)
        detail = self.client.get(reverse('annotation-share-detail', args=[response.data['id']]))
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.data['access'], 'edit')

    def test_assignment_access_list_updates_after_reassignment(self):
        self.case.created_by = self.firm_admin
        self.case.creator_role = 'admin'
        self.case.assigned_advocate = self.unassigned
        self.case.save(update_fields=['created_by', 'creator_role', 'assigned_advocate'])
        self.client.force_authenticate(self.firm_admin)
        result = self.client.get(reverse('annotation-share-candidates'), self.selection)
        people = {person['id']: person for person in result.data}
        self.assertEqual(people[str(self.unassigned.pk)]['default_access'], 'edit')
        self.assertIsNone(people[str(self.advocate.pk)]['default_access'])
        self.assertIsNone(people[str(self.advocate.pk)]['effective_access'])
