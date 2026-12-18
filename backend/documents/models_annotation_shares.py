import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class PdfAnnotationShare(models.Model):
    """A review of a fixed PDF revision with its own editable annotations."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    case = models.ForeignKey("cases.Case", on_delete=models.CASCADE)
    document_identifier = models.CharField(max_length=255)
    document_title = models.CharField(max_length=255)
    file_name = models.CharField(max_length=1024)
    shared_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    annotations = models.JSONField(default=list)
    workspace_snapshot = models.JSONField(default=dict, blank=True)
    revision = models.PositiveIntegerField(default=1)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["shared_by", "case", "document_identifier"], name="pdf_share_owner_document")]


class PdfAnnotationRecipient(models.Model):
    class Access(models.TextChoices):
        VIEW = "view", "Can view"
        COMMENT = "comment", "Can comment"
        EDIT = "edit", "Can edit"

    share = models.ForeignKey(PdfAnnotationShare, on_delete=models.CASCADE, related_name="recipients")
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="pdf_annotation_grants")
    access = models.CharField(max_length=7, choices=Access.choices)
    notified_at = models.DateTimeField(default=timezone.now)
    seen_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["share", "user"], name="unique_pdf_annotation_recipient")]


class PdfReviewComment(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    share = models.ForeignKey(PdfAnnotationShare, on_delete=models.CASCADE, related_name="comments")
    author = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True)
    page = models.PositiveIntegerField()
    workspace_node_id = models.CharField(max_length=255, blank=True, default="")
    workspace_label = models.CharField(max_length=160, blank=True, default="")
    text = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
