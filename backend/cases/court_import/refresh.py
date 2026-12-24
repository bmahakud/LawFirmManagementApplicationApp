"""Reviewed updates to a source-owned field allowlist; no provider/network work."""
from datetime import date, datetime, time, timedelta, timezone as datetime_timezone

from django.db import connection
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError, NotFound

from calendar_events.models import CalendarEvent
from cases.models import Case, CaseActivity
from .confirmation import COURT_STATUSES, ImportConflict, ImportExpired, fingerprint
from .models import CaseCourtProvenance
from .parser import normalize_cnr


def authorized_case(request, case_id, lock=False):
    # Reuse the actual CaseViewSet visibility policy, plus import branch context.
    from cases.views import CaseViewSet
    view = CaseViewSet()
    view.request = request
    from cases.access import editable_cases
    query = view.get_queryset().filter(court_imported=True, pk__in=editable_cases(request.user))
    if request.user.user_type == 'admin':
        query = query.filter(branch_id=request.court_import_branch_id)
    if lock:
        # Case visibility may use DISTINCT for advocate assignments. PostgreSQL
        # cannot lock a DISTINCT query; lock the Case row via its scoped subquery.
        locked = Case.objects.filter(pk__in=query.values('pk'), court_imported=True)
        case = get_object_or_404(locked.select_for_update(no_key=connection.vendor == 'postgresql'), pk=case_id)
        if not query.filter(pk=case.pk).exists():
            raise NotFound()
    else:
        case = get_object_or_404(query, pk=case_id)
    if not CaseCourtProvenance.objects.filter(case=case).exists():
        raise ValidationError({'case': 'The imported source is unavailable.'})
    return case


def values(record):
    judges = '; '.join(record.get('court', {}).get('judges') or [])
    return {
        'status': COURT_STATUSES.get((record.get('status', {}).get('case_status') or '').strip().lower()),
        'judge_name': (judges if len(judges) <= 255 else judges[:254] + '…') or None,
        'court_previous_hearing_date': record.get('hearing_dates', {}).get('previous_hearing_date'),
        'court_next_hearing_date': record.get('hearing_dates', {}).get('next_hearing_date'),
    }


def revision(case):
    source = case.court_import_provenance
    return fingerprint({'case': str(case.pk), 'updated_at': case.updated_at.isoformat(),
                        'refreshed_at': source.refreshed_at, 'source_version': source.preview_version,
                        'court_values': {field: getattr(case, field) for field in values(source.original_court_fields)},
                        'manual_hearing': case.next_hearing_date,
                        'assignment': [case.firm_id, case.branch_id, case.client_id, case.assigned_advocate_id, case.assigned_paralegal_id]})


def refresh_preview(case, session):
    source = case.court_import_provenance
    baseline = source.refresh_metadata.get('applied_values') or values(source.original_court_fields)
    # Unknown initial status maps to the existing internal default, not to a court fact.
    if baseline.get('status') is None:
        baseline['status'] = 'created'
    changes = []
    for field, incoming in values(session.preview).items():
        current = getattr(case, field)
        if isinstance(current, date):
            current = current.isoformat()
        manual = current != baseline.get(field)
        changes.append({'field': field, 'before': current, 'after': incoming,
                        'apply': incoming is not None and incoming != current and not manual,
                        'reason': 'manual_value_preserved' if manual else 'not_provided' if incoming is None else 'court_value'})
    return {'case_id': str(case.pk), 'changes': changes,
            'case_changed': revision(case) != session.criteria.get('_refresh_base'),
            'calendar_note': 'Court dates use all-day calendar entries with no hearing time or reminder. Manual timed hearings and existing manual calendar entries are preserved.'}


def synchronize_calendar(case, source, actor):
    """One linked all-day period, never a guessed appointment or manual event edit."""
    event = CalendarEvent.objects.select_for_update().get(pk=source.calendar_event_id) if source.calendar_event_id else None
    if event and source.refresh_metadata.get('event_updated_at') != event.updated_at.isoformat():
        return 'Existing calendar entry was edited manually and was preserved.'
    next_date = case.court_next_hearing_date
    court_status = (source.latest_court_fields or source.original_court_fields).get('status', {}).get('case_status') or ''
    if isinstance(next_date, str):
        next_date = date.fromisoformat(next_date)
    if case.status in {'disposed', 'closed'} or COURT_STATUSES.get(court_status.strip().lower()) in {'disposed', 'closed'} or (next_date and next_date < timezone.localdate()):
        if event:
            event.delete()
            source.calendar_event = None
            source.refresh_metadata.pop('event_updated_at', None)
        return 'Disposed/closed cases and past court dates do not create upcoming calendar events.'
    if not next_date:
        return 'No next hearing date is available; no calendar entry was created.'
    # A manual timed hearing takes precedence; its Case save already manages it.
    if case.next_hearing_date:
        if event:
            event.delete()
            source.calendar_event = None
        return 'Manual timed hearing preserved; no additional all-day event.'
    if isinstance(next_date, str):
        next_date = date.fromisoformat(next_date)
    # UTC day boundaries encode an all-day DATE, not a hearing time. This matches
    # the calendar's UTC month/day filters, including the first day of a month.
    start = datetime.combine(next_date, time.min, tzinfo=datetime_timezone.utc)
    end = datetime.combine(next_date + timedelta(days=1), time.min, tzinfo=datetime_timezone.utc)
    # Do not adopt, overwrite, or duplicate an existing user-managed hearing.
    others = CalendarEvent.objects.filter(case=case, event_type='hearing', status__in=['scheduled', 'rescheduled'],
                                           start_datetime__gte=start, start_datetime__lt=end)
    if event:
        others = others.exclude(pk=event.pk)
    if others.exists():
        if event:
            event.delete()
            source.calendar_event = None
        return 'An existing hearing calendar entry covers this date; it was preserved.'
    fields = dict(title=f'Court date: {case.case_title or case.cnr_number}'[:255],
                  description='eCourts date only. Hearing time is not provided. This all-day period is not an appointment time.',
                  event_type='hearing', all_day=True, start_datetime=start, end_datetime=end,
                  firm=case.firm, case=case, client=case.client, court_name=case.court_name or '',
                  status='scheduled', reminder_time=None)
    if event:
        for key, value in fields.items():
            setattr(event, key, value)
        event.save()
    else:
        event = CalendarEvent.objects.create(created_by=actor, **fields)
        source.calendar_event = event
    people = [actor.pk, case.assigned_advocate_id, case.assigned_paralegal_id,
              case.client.user_account_id if case.client_id else None]
    event.assigned_to.set({pk for pk in people if pk})
    source.refresh_metadata['event_updated_at'] = event.updated_at.isoformat()
    return 'Next court date synchronized as an all-day event; hearing time remains unknown.'


def apply_refresh(request, session, data):
    case = authorized_case(request, session.target_case_id, lock=True)
    if session.state == 'confirmed':
        if session.confirmation_fingerprint != fingerprint(data):
            raise ImportConflict('confirmation_request_changed')
        return case, True, 'Previously applied refresh.'
    if session.expires_at <= timezone.now():
        raise ImportExpired()
    if session.state != 'preview_ready' or not session.preview or not session.preview.get('accepted'):
        raise ValidationError({'preview': 'Capture an accepted record before refreshing.'})
    if str(session.preview_version) != str(data['preview_version']):
        raise ImportConflict('preview_version_changed')
    try:
        matches = normalize_cnr(session.preview['identifiers'].get('cnr_number')) == normalize_cnr(case.cnr_number)
    except ValueError:
        matches = False
    if not matches:
        raise ImportConflict('identifier_mismatch')
    diff = refresh_preview(case, session)
    if diff['case_changed']:
        raise ImportConflict('case_changed')
    source = CaseCourtProvenance.objects.select_for_update().get(case=case)
    baseline = source.refresh_metadata.get('applied_values') or values(source.original_court_fields)
    if baseline.get('status') is None:
        baseline['status'] = 'created'
    changed = []
    for change in diff['changes']:
        if change['apply']:
            setattr(case, change['field'], change['after'])
            baseline[change['field']] = change['after']
            changed.append(change['field'])
    if changed:
        case.save(update_fields=[*changed, 'updated_at'])
    source.latest_court_fields = session.preview
    source.refreshed_at = timezone.now()
    source.refresh_metadata = {**source.refresh_metadata, 'applied_values': baseline,
                               'source_mode': session.preview['source_mode'], 'captured_at': session.captured_at.isoformat()}
    calendar_note = synchronize_calendar(case, source, request.user)
    source.refresh_metadata['calendar_note'] = calendar_note
    source.save()
    CaseActivity.objects.create(case=case, performed_by=request.user, activity_type='other',
                                description='Reviewed court refresh applied. ' + calendar_note)
    if session.expires_at <= timezone.now():
        raise ImportExpired()
    session.state, session.confirmed_case = 'confirmed', case
    session.confirmation_fingerprint = fingerprint(data)
    session.criteria, session.preview = {}, None
    session.save(update_fields=['state', 'confirmed_case', 'confirmation_fingerprint', 'criteria', 'preview'])
    return case, False, calendar_note
