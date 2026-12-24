"""Synthetic refresh regressions: real Django routes, no court network access."""
from datetime import timedelta
from unittest.mock import patch

from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from calendar_events.models import CalendarEvent
from cases.models import Case, Hearing
from .models import CourtImportSession, CaseCourtProvenance
from .test_confirmation import ConfirmHelpers


@override_settings(COURT_IMPORT_RATE='1000/min')
class RefreshTests(ConfirmHelpers, APITestCase):
    def setUp(self):
        super().setUp()
        imported = self.confirm(self.prepare())
        self.assertEqual(imported.status_code, 201)
        self.case = Case.objects.get(pk=imported.data['case_id'])
        self.updated = self.text.replace('Pending', 'Open').replace('2027-01-20', '2027-02-20') + (
            '\nJudges: Synthetic Judge A; Synthetic Judge B\n'
            'Hearing History:\n1. 2026-12-17 — Synthetic admission\n'
            'Order Metadata:\n1. 2026-12-17 — Synthetic interim order, document not supplied\n')

    def refresh_session(self, text=None):
        response = self.search(refresh_case_id=str(self.case.pk), source_mode='pasted_plain_text')
        self.assertEqual(response.status_code, 201)
        response = self.capture(response.data['id'], text or self.updated)
        self.assertEqual(response.status_code, 200)
        return response.data

    def apply(self, session, **extra):
        return self.client.post(self.base + session['id'] + '/apply-refresh/', {
            'preview_version': session['preview_version'], 'reviewed': True, **extra}, format='json')

    def test_review_apply_replay_and_reschedule_one_all_day_event(self):
        session = self.refresh_session()
        self.assertFalse(session['duplicate_cnr'])
        self.assertTrue(next(c for c in session['refresh']['changes'] if c['field'] == 'status')['apply'])
        self.case.refresh_from_db()
        self.assertEqual(self.case.status, 'pending')
        self.assertFalse(CalendarEvent.objects.exists())
        result = self.apply(session)
        self.assertEqual(result.status_code, 200)
        self.case.refresh_from_db()
        self.assertEqual(self.case.status, 'open')
        self.assertEqual(self.case.judge_name, 'Synthetic Judge A; Synthetic Judge B')
        self.assertIsNone(self.case.next_hearing_date)
        self.assertEqual(str(self.case.court_next_hearing_date), '2027-02-20')
        event = CalendarEvent.objects.get(case=self.case)
        self.assertTrue(event.all_day)
        self.assertIsNone(event.reminder_time)
        self.assertEqual(event.end_datetime - event.start_datetime, timedelta(days=1))
        self.assertFalse(Hearing.objects.exists())
        self.assertTrue(self.apply(session).data['replayed'])
        changed = self.refresh_session(self.updated.replace('2027-02-20', '2027-03-20'))
        self.assertEqual(self.apply(changed).status_code, 200)
        self.assertEqual(CalendarEvent.objects.get(case=self.case).pk, event.pk)
        event.refresh_from_db()
        self.assertEqual(event.start_datetime.astimezone(__import__('zoneinfo').ZoneInfo('Asia/Kolkata')).date().isoformat(), '2027-03-20')
        source = CaseCourtProvenance.objects.get(case=self.case)
        self.assertEqual(source.original_court_fields['status']['case_status'], 'Pending')
        self.assertEqual(len(source.latest_court_fields['hearing_history']), 1)
        self.assertEqual(len(source.latest_court_fields['orders']), 1)
        self.assertEqual(Case.objects.count(), 1)

    def test_disposed_case_removes_only_the_managed_upcoming_event(self):
        self.assertEqual(self.apply(self.refresh_session()).status_code, 200)
        self.assertTrue(CalendarEvent.objects.filter(case=self.case).exists())
        disposed = self.refresh_session(self.updated.replace('Open', 'Disposed'))
        result = self.apply(disposed)
        self.assertEqual(result.status_code, 200)
        self.assertFalse(CalendarEvent.objects.filter(case=self.case).exists())
        self.case.refresh_from_db()
        self.assertEqual(str(self.case.court_next_hearing_date), '2027-02-20')

    def test_active_case_with_past_next_date_has_no_upcoming_event(self):
        past = (timezone.localdate() - timedelta(days=1)).isoformat()
        text = self.updated.replace('2027-02-20', past).replace('2026-12-17', '2020-01-01')
        text = text.replace('2026-12-15', '2020-01-01')
        response = self.apply(self.refresh_session(text))
        self.assertEqual(response.status_code, 200)
        self.assertFalse(CalendarEvent.objects.filter(case=self.case).exists())

    def test_manual_values_assignments_and_documents_preserved(self):
        from documents.models import UserDocument
        doc = UserDocument.objects.create(uploaded_by=self.owner, case=self.case, document_file='synthetic/not-a-real-file.pdf')
        self.case.status = 'hearing'
        self.case.judge_name = 'Manual judge'
        self.case.description = 'Manual notes'
        self.case.advocate_ref_no = 'INTERNAL-01'
        self.case.save()
        before = (self.case.client_id, self.case.assigned_advocate_id, self.case.assigned_paralegal_id, self.case.branch_id)
        session = self.refresh_session()
        self.assertEqual([c['reason'] for c in session['refresh']['changes'][:2]], ['manual_value_preserved'] * 2)
        self.assertEqual(self.apply(session).status_code, 200)
        # Repeated refresh must not adopt the preserved manual value as source-owned.
        self.assertEqual(self.apply(self.refresh_session()).status_code, 200)
        self.case.refresh_from_db()
        self.assertEqual((self.case.status, self.case.judge_name, self.case.description, self.case.advocate_ref_no),
                         ('hearing', 'Manual judge', 'Manual notes', 'INTERNAL-01'))
        self.assertEqual(before, (self.case.client_id, self.case.assigned_advocate_id, self.case.assigned_paralegal_id, self.case.branch_id))
        self.assertTrue(UserDocument.objects.filter(pk=doc.pk, case=self.case).exists())

    def test_missing_values_stay_empty_and_do_not_clear_existing_dates(self):
        session = self.refresh_session('CNR: ' + self.cnr + '\nListing Date: 2027-05-20')
        self.assertTrue(all(not c['apply'] for c in session['refresh']['changes']))
        self.assertEqual(self.apply(session).status_code, 200)
        self.case.refresh_from_db()
        self.assertEqual(str(self.case.court_next_hearing_date), '2027-01-20')
        record = CaseCourtProvenance.objects.get(case=self.case).latest_court_fields
        self.assertIsNone(record['hearing_history'])
        self.assertIsNone(record['orders'])

    def test_stale_case_and_stale_preview_are_rejected(self):
        session = self.refresh_session()
        self.case.description = 'Edited while reviewing'
        self.case.save()
        self.assertEqual(self.apply(session).status_code, 409)
        new = self.refresh_session()
        replaced = self.capture(new['id'], self.updated)
        self.assertNotEqual(replaced.data['preview_version'], new['preview_version'])
        self.assertEqual(self.apply(new).status_code, 409)

    def test_expired_cancelled_and_unreviewed_cannot_apply(self):
        session = self.refresh_session()
        self.assertEqual(self.apply(session, reviewed=False).status_code, 400)
        CourtImportSession.objects.filter(pk=session['id']).update(expires_at=timezone.now() - timedelta(seconds=1))
        self.assertEqual(self.apply(session).status_code, 410)
        session = self.refresh_session()
        self.client.post(self.base + session['id'] + '/cancel/', {}, format='json')
        self.assertGreaterEqual(self.apply(session).status_code, 400)

    def test_mismatched_capture_and_wrong_confirmation_path_rejected(self):
        session = self.refresh_session()
        self.assertEqual(self.capture(session['id'], self.updated.replace(self.cnr, 'ODHC010434472025')).status_code, 422)
        self.assertEqual(self.confirm(session).status_code, 409)
        plain = self.prepare(cnr='ODHC010434472025', text='CNR: ODHC010434472025')
        self.assertEqual(self.apply(plain).status_code, 409)

    def test_refresh_case_scope_and_replay_permissions(self):
        session = self.refresh_session()
        self.assertEqual(self.apply(session).status_code, 200)
        self.case.branch = None
        self.case.assigned_advocate = None
        self.case.save()
        for actor in [self.other_owner, self.advocate, self.admin]:
            self.client.force_authenticate(actor)
            self.assertEqual(self.search(refresh_case_id=str(self.case.pk)).status_code, 404)
            self.assertEqual(self.apply(session).status_code, 404)
        for role in ['platform_owner', 'client', 'paralegal']:
            self.client.force_authenticate(self.user('no-refresh-' + role, role, self.firm))
            self.assertEqual(self.search(refresh_case_id=str(self.case.pk)).status_code, 403)

    def test_rollback_includes_calendar_source_and_case(self):
        session = self.refresh_session()
        with patch('cases.court_import.refresh.CaseActivity.objects.create', side_effect=RuntimeError('Synthetic rollback')):
            with self.assertRaises(RuntimeError):
                self.apply(session)
        self.case.refresh_from_db()
        self.assertEqual(self.case.status, 'pending')
        self.assertFalse(CalendarEvent.objects.exists())
        self.assertIsNone(CaseCourtProvenance.objects.get(case=self.case).refreshed_at)
        self.assertEqual(CourtImportSession.objects.get(pk=session['id']).state, 'preview_ready')

    def test_manual_timed_hearing_not_duplicated_or_overwritten(self):
        self.case.next_hearing_date = timezone.now() + timedelta(days=1)
        self.case.save()
        original = CalendarEvent.objects.get(case=self.case)
        start = original.start_datetime
        self.assertEqual(self.apply(self.refresh_session()).status_code, 200)
        self.assertEqual(CalendarEvent.objects.count(), 1)
        original.refresh_from_db()
        self.assertEqual(original.start_datetime, start)
        self.assertFalse(original.all_day)

    def test_user_edited_source_event_preserved(self):
        self.apply(self.refresh_session())
        event = CalendarEvent.objects.get(case=self.case)
        start = event.start_datetime
        event.title = 'Manually edited event'
        event.save()
        result = self.apply(self.refresh_session(self.updated.replace('2027-02-20', '2027-03-20')))
        self.assertEqual(result.status_code, 200)
        self.assertIn('edited manually', result.data['calendar_note'])
        event.refresh_from_db()
        self.assertEqual((event.title, event.start_datetime), ('Manually edited event', start))
        self.assertEqual(CalendarEvent.objects.count(), 1)

    def test_existing_manual_calendar_entry_is_not_duplicated(self):
        start = timezone.datetime(2027, 2, 20, 10, tzinfo=__import__('datetime').timezone.utc)
        event = CalendarEvent.objects.create(case=self.case, firm=self.firm, created_by=self.owner,
            title='Manual hearing', event_type='hearing', start_datetime=start,
            end_datetime=start + timedelta(hours=1))
        result = self.apply(self.refresh_session())
        self.assertEqual(result.status_code, 200)
        self.assertEqual(CalendarEvent.objects.count(), 1)
        event.refresh_from_db()
        self.assertEqual(event.title, 'Manual hearing')
        self.assertFalse(event.all_day)

    def test_manual_case_not_refreshable_and_invalid_selection_not_accepted(self):
        self.case.court_imported = False
        self.case.save()
        self.assertEqual(self.search(refresh_case_id=str(self.case.pk)).status_code, 404)

    def test_unknown_status_is_preserved_only_in_source(self):
        session = self.refresh_session(self.updated.replace('Open', 'Unrecognized court state'))
        self.assertEqual(self.apply(session).status_code, 200)
        self.case.refresh_from_db()
        self.assertEqual(self.case.status, 'pending')

    def test_first_of_month_court_date_visible_in_calendar_month_api(self):
        session = self.refresh_session(self.updated.replace('2027-02-20', '2027-02-01'))
        self.assertEqual(self.apply(session).status_code, 200)
        response = self.client.get('/api/calendar/events/month_view/?year=2027&month=2')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.data['events']), 1)
        self.assertTrue(response.data['events'][0]['all_day'])
        self.assertTrue(response.data['events'][0]['start_datetime'].startswith('2027-02-01'))

    def test_admin_and_advocate_require_explicit_edit_access_to_refresh_owner_case(self):
        from documents.models_annotation_shares import PdfAnnotationShare, PdfAnnotationRecipient
        share = PdfAnnotationShare.objects.create(case=self.case, shared_by=self.owner,
            document_identifier=f'doc-master-{self.case.pk}', document_title='Synthetic draft',
            file_name='synthetic.pdf', case_access_authorized=True)
        for actor in [self.admin, self.advocate]:
            self.client.force_authenticate(actor)
            self.assertEqual(self.search(refresh_case_id=str(self.case.pk), source_mode='pasted_plain_text').status_code, 404)
            PdfAnnotationRecipient.objects.create(share=share, user=actor, access='edit')
            self.assertEqual(self.apply(self.refresh_session()).status_code, 200)
        self.assertEqual(CalendarEvent.objects.count(), 1)

    def test_changed_membership_or_subscription_blocks_confirmation(self):
        from accounts.models import UserFirmRole
        session = self.refresh_session()
        UserFirmRole.objects.filter(user=self.owner, firm=self.firm).update(is_active=False)
        self.assertEqual(self.apply(session).status_code, 403)
        UserFirmRole.objects.filter(user=self.owner, firm=self.firm).update(is_active=True)
        self.firm.is_active = False
        self.firm.save()
        self.assertEqual(self.apply(session).status_code, 403)
        self.assertFalse(CalendarEvent.objects.exists())


from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.test import APIClient


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL row locking required')
@override_settings(COURT_IMPORT_RATE='1000/min')
class PostgreSQLRefreshTests(ConfirmHelpers, TransactionTestCase):
    client_class = APIClient
    def setUp(self):
        super().setUp()
        self.case = Case.objects.get(pk=self.confirm(self.prepare()).data['case_id'])

    def session(self):
        search = self.search(refresh_case_id=str(self.case.pk), source_mode='pasted_plain_text')
        return self.capture(search.data['id'], self.text.replace('2027-01-20', '2027-02-20')).data

    def race(self, sessions):
        barrier = Barrier(2)
        def worker(session):
            connections.close_all()
            try:
                client = APIClient()
                client.force_authenticate(self.owner)
                barrier.wait(timeout=10)
                return client.post(self.base + session['id'] + '/apply-refresh/',
                    {'preview_version': session['preview_version'], 'reviewed': True}, format='json').status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return sorted(pool.map(worker, sessions))

    def test_simultaneous_refresh_sessions_update_one_calendar_event(self):
        a, b = self.session(), self.session()
        self.assertEqual(self.race([a, b]), [200, 409])
        self.assertEqual(CalendarEvent.objects.filter(case=self.case).count(), 1)

    def test_simultaneous_same_refresh_replays_without_duplicate_event(self):
        session = self.session()
        self.assertEqual(self.race([session, session]), [200, 200])
        self.assertEqual(CalendarEvent.objects.filter(case=self.case).count(), 1)
