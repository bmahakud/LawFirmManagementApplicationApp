import hashlib
import json
from django.utils import timezone

from rest_framework.exceptions import APIException, ValidationError
from core.serializers import ClientField
from cases.serializers import CaseSerializer, CaseCNRConflict
from cases.creation import create_case_for_user
from .models import CaseCourtProvenance, CaseCourtIdentity
from .parser import normalize_cnr
from .selections import validate_selections

COURT_STATUSES = {'pending': 'pending', 'open': 'open', 'disposed': 'disposed', 'disposed off': 'disposed',
                  'closed': 'closed', 'decided': 'disposed', 'running': 'running'}


class ImportConflict(APIException):
    status_code = 409

    def __init__(self, code):
        super().__init__({'code': code})


class ImportExpired(APIException):
    status_code = 410
    default_detail = {'code': 'import_expired'}


class ImportedCaseSerializer(CaseSerializer):
    client = ClientField(required=False, allow_null=True)

    def create(self, validated_data):
        return super().create({**validated_data, **self.context['court_import_fields']})

    class Meta(CaseSerializer.Meta):
        extra_kwargs = {'case_type': {'required': False, 'allow_blank': True}}


def fingerprint(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()


def preview_blockers(session):
    if not session.preview or not session.preview.get('accepted') or session.preview.get('conflicts'):
        return ['Capture a valid court record before importing.']
    try:
        normalize_cnr(session.preview['identifiers'].get('cnr_number'))
    except (ValueError, KeyError):
        return ['A valid captured CNR is required for duplicate-safe import.']
    if not session.preview_version or not session.captured_at:
        return ['Capture this record again to establish its review version.']
    ids = session.preview['identifiers']
    if not (all(ids.get(key) for key in ['case_type', 'case_number', 'case_year']) or
            ids.get('registration_number') or ids.get('diary_number')):
        return ['Capture an official case number (type, number and year), registration number or diary number so its registration lifecycle is known.']
    return []


def create_imported_case(user, session, data, request):
    if str(session.preview_version) != str(data['preview_version']):
        raise ImportConflict('preview_version_changed')
    blockers = preview_blockers(session)
    if blockers:
        raise ValidationError({'preview': blockers})
    preview = session.preview
    ids = preview['identifiers']
    cnr = normalize_cnr(ids.get('cnr_number'))
    scope = {'firm_id': user.firm_id, 'solo_owner_id': None} if user.firm_id else {'firm_id': None, 'solo_owner_id': user.pk}
    if CaseCourtIdentity.objects.filter(**scope, cnr=cnr).exists():
        raise CaseCNRConflict()
    selection = validate_selections(user, data)
    if session.expires_at <= timezone.now():
        raise ImportExpired()
    number, year, kind = ids.get('case_number'), ids.get('case_year'), ids.get('case_type')
    official_number = '/'.join([kind, number, year]) if all([kind, number, year]) else number or ''
    registered = all([kind, number, year]) or bool(ids.get('registration_number'))
    stage = 'registered' if registered else 'checking' if ids.get('diary_number') else 'filing'
    raw_status = (preview['status'].get('case_status') or '').strip().lower()
    def summary(values, limit=255):
        text = '; '.join(values or [])
        return text if len(text) <= limit else text[:limit - 1] + '…'
    payload = {
        'client': str(selection['client'].pk) if selection['client'] else None, 'representing': data['representing'],
        'assigned_advocate': str(selection['assigned_advocate'].pk) if selection['assigned_advocate'] else None,
        'assigned_paralegal': str(selection['assigned_paralegal'].pk) if selection['assigned_paralegal'] else None,
        'branch': str(selection['branch'].pk) if selection['branch'] else None,
        'case_title': official_number or ids.get('registration_number') or ids.get('diary_number') or cnr,
        'case_number': official_number, 'case_type': kind or '',
        'case_no': number, 'case_year': year, 'advocate_ref_no': data['internal_reference'] or None,
        'cnr_number': cnr, 'category': 'court_case', 'filing_stage': stage,
        'is_registered': bool(registered), 'registered_case_no': (official_number or None) if registered else None,
        'registration_number': ids.get('registration_number'), 'unregistered_no': ids.get('diary_number'),
        'filing_date': ids.get('filing_date'), 'status': COURT_STATUSES.get(raw_status, 'created'),
        'petitioner_name': summary(preview['parties'].get('petitioners')) or None,
        'respondent_name': summary(preview['parties'].get('respondents')) or None,
        'court_name': preview['court'].get('court_name'), 'judge_name': summary(preview['court'].get('judges')) or None,
    }
    if ids.get('filing_number') and len(ids['filing_number']) > 150:
        raise ValidationError({'filing_number': 'The source filing number exceeds the supported field length.'})
    from .mapping import compatible_fields
    mapped_fields, mapping_issues = compatible_fields(preview)
    serializer = ImportedCaseSerializer(data=payload, context={'request': request, 'court_import_fields': {
        **mapped_fields, 'court_imported': True, 'court_filing_number': ids.get('filing_number'),
        'court_registration_date': ids.get('registration_date'),
        'court_previous_hearing_date': preview['hearing_dates'].get('previous_hearing_date'),
        'court_next_hearing_date': preview['hearing_dates'].get('next_hearing_date'),
    }})
    serializer.is_valid(raise_exception=True)
    # The existing shared creation policy supplies actor/firm/branch, client
    # auto-assignment and CaseActivity. Import-only fields are server-controlled.
    case = create_case_for_user(user, serializer)
    CaseCourtProvenance.objects.create(case=case, imported_by=user,
        source_mode=preview['source_mode'], original_court_fields=preview,
        source_information={'provider': session.criteria.get('_provider') if preview['source_mode'] == 'configured_provider' else None,
                            'source_url': None, 'user_attestation': preview.get('source_attestation'),
                            'search': {k: v for k, v in session.criteria.items() if not k.startswith('_')}},
        captured_at=session.captured_at, preview_version=session.preview_version,
        refresh_metadata={'mapping_issues': mapping_issues})
    if session.expires_at <= timezone.now():
        raise ImportExpired()
    session.confirmed_case = case
    session.confirmation_fingerprint = fingerprint(data)
    session.state = 'confirmed'
    # Keep a minimal idempotency receipt; the case provenance now owns the source
    # snapshot. Deleting a case must not leave a second permanent party-data copy.
    session.criteria, session.preview = {}, None
    session.save(update_fields=['confirmed_case', 'confirmation_fingerprint', 'state', 'criteria', 'preview'])
    return case
