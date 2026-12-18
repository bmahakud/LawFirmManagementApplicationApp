"""Import sessions, immutable source snapshots and tenant-scoped identities."""
import uuid

from django.conf import settings
from django.db import models


class CourtImportSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    firm = models.ForeignKey('firms.Firm', null=True, on_delete=models.CASCADE)
    branch = models.ForeignKey('firms.Branch', null=True, on_delete=models.CASCADE)
    criteria = models.JSONField(default=dict)
    preview = models.JSONField(null=True)
    state = models.CharField(max_length=20, default='awaiting_capture', choices=[
        ('awaiting_capture', 'Awaiting capture'), ('preview_ready', 'Preview ready'),
        ('cancelled', 'Cancelled'), ('expired', 'Expired'),
        ('confirmed', 'Confirmed'),
    ])
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    preview_version = models.UUIDField(null=True)
    captured_at = models.DateTimeField(null=True)
    confirmed_case = models.ForeignKey('cases.Case', null=True, on_delete=models.SET_NULL, related_name='court_import_sessions')
    confirmation_fingerprint = models.CharField(max_length=64, null=True)
    target_case = models.ForeignKey('cases.Case', null=True, on_delete=models.CASCADE, related_name='court_refresh_sessions')

    class Meta:
        app_label = 'cases'


class CaseCourtIdentity(models.Model):
    """One reservation per scope/CNR, including blocked historical collisions."""
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    firm = models.ForeignKey('firms.Firm', null=True, on_delete=models.CASCADE)
    solo_owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE)
    cnr = models.CharField(max_length=16)
    case = models.OneToOneField('cases.Case', null=True, on_delete=models.CASCADE, related_name='court_identity')
    legacy_conflict_count = models.PositiveIntegerField(default=0)

    class Meta:
        app_label = 'cases'
        constraints = [
            models.CheckConstraint(check=(models.Q(firm__isnull=False, solo_owner__isnull=True) |
                                          models.Q(firm__isnull=True, solo_owner__isnull=False)), name='court_identity_scope_xor'),
            models.UniqueConstraint(fields=['firm', 'cnr'], condition=models.Q(firm__isnull=False), name='court_identity_firm_cnr_unique'),
            models.UniqueConstraint(fields=['solo_owner', 'cnr'], condition=models.Q(firm__isnull=True), name='court_identity_solo_cnr_unique'),
            models.CheckConstraint(check=models.Q(cnr__regex=r'^[A-Z0-9]{16}$'), name='court_identity_cnr_format'),
        ]


class CaseCourtProvenance(models.Model):
    case = models.OneToOneField('cases.Case', primary_key=True, on_delete=models.CASCADE, related_name='court_import_provenance')
    imported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    source_mode = models.CharField(max_length=40)
    source_information = models.JSONField(default=dict)
    original_court_fields = models.JSONField()
    captured_at = models.DateTimeField()
    imported_at = models.DateTimeField(auto_now_add=True)
    preview_version = models.UUIDField()
    latest_court_fields = models.JSONField(null=True)
    refresh_metadata = models.JSONField(default=dict)
    refreshed_at = models.DateTimeField(null=True)
    calendar_event = models.OneToOneField('calendar_events.CalendarEvent', null=True, on_delete=models.SET_NULL, related_name='court_source')

    class Meta:
        app_label = 'cases'
