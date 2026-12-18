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
        self.assertNotIn("case_id", result.data)
        self.assertIn("shared_at", result.data)
        self.assertNotIn("workspace_notes", result.data["annotations"][0])
        received_list = self.client.get(reverse("annotation-share-list"), {"direction": "received"}).data["results"]
        self.assertNotIn("case_title", received_list[0])
        self.assertNotIn("case_id", received_list[0])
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
