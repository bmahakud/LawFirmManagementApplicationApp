from copy import deepcopy
from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch

from django.db import IntegrityError, transaction
from django.urls import reverse
from rest_framework.test import APITestCase

from . import test_annotation_shares as fixtures
from .models_annotation_shares import PdfAnnotationShare, PdfAnnotationRecipient, PdfSharedVersion


class SharedHistoryTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        fixtures.PdfAnnotationShareTests.setUpTestData.__func__(cls)

    create_share = fixtures.PdfAnnotationShareTests.create_share

    def setUp(self):
        fixtures.PdfAnnotationShareTests.setUp(self)
        response = self.create_share([(self.colleague, 'edit'), (self.client_user, 'view'), (self.firm_admin, 'comment')])
        self.assertEqual(response.status_code, 201)
        self.share = PdfAnnotationShare.objects.get(pk=response.data['id'])
        self.base = f'/api/documents/annotation-shares/{self.share.pk}/'

    def history(self, **params):
        return self.client.get(self.base + 'versions/', params)

    def save(self, text='Synthetic edit'):
        self.share.refresh_from_db()
        workspace = deepcopy(self.share.workspace_snapshot)
        workspace['nodes'][0]['text'] = text
        return self.client.put(self.base + 'workspace/', {'revision': self.share.revision, 'workspace_snapshot': workspace}, format='json')

    def restore(self, version, **overrides):
        self.share.refresh_from_db()
        return self.client.post(self.base + f'versions/{version}/restore/', {
            'revision': self.share.revision, 'operation_id': str(uuid4()), **overrides}, format='json')

    def test_owner_and_editor_have_complete_attributed_snapshots(self):
        initial = self.history().data['results'][0]
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.save().status_code, 200)
        latest = self.history().data['results'][0]
        self.assertEqual(latest['author_id'], str(self.colleague.pk))
        self.assertEqual(latest['author_name'], self.colleague.get_full_name() or self.colleague.username)
        data = self.client.get(self.base + f"versions/{latest['id']}/").data
        self.assertEqual(data['snapshot_data']['nodes'][0]['text'], 'Synthetic edit')
        change = next(item for item in data['changes'] if item['collection'] == 'nodes')
        self.assertEqual(change['before']['text'], 'Key clause')
        self.assertEqual(change['after']['text'], 'Synthetic edit')
        self.assertEqual(PdfSharedVersion.objects.get(pk=initial['id']).snapshot_data['nodes'][0]['text'], 'Key clause')

    def test_every_page_is_accessible_and_filtered_milestones_work(self):
        for i in range(43):
            self.assertEqual(self.save(str(i)).status_code, 200)
        ids = []
        page = self.history().data
        self.assertEqual(page['count'], 44)
        while True:
            ids.extend(item['id'] for item in page['results'])
            if page['next_before'] is None: break
            page = self.history(before=page['next_before']).data
        self.assertEqual(len(set(ids)), 44)
        result = self.client.post(self.base + f'versions/{ids[-1]}/name/', {'version_name': 'Approved draft'}, format='json')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(self.history(named='1').data['count'], 1)

    def test_viewers_commenters_outsiders_and_revoked_grants_cannot_read_history(self):
        version = self.history().data['results'][0]['id']
        for actor, status in [(self.client_user, 403), (self.firm_admin, 403), (self.outsider, 404)]:
            self.client.force_authenticate(actor)
            self.assertEqual(self.history().status_code, status)
            self.assertEqual(self.client.get(self.base + f'versions/{version}/').status_code, status)
            self.assertEqual(self.restore(version).status_code, status)
            self.assertEqual(self.client.post(self.base + f'versions/{version}/name/', {'version_name': 'No'}, format='json').status_code, status)
        self.client.force_authenticate(self.colleague)
        self.assertEqual(self.history().status_code, 200)
        PdfAnnotationRecipient.objects.filter(share=self.share, user=self.colleague).delete()
        self.assertEqual(self.history().status_code, 404)
        self.assertEqual(self.restore(version).status_code, 404)

    def test_editor_restore_appends_and_is_idempotent_without_deleting_comments(self):
        original = self.history().data['results'][0]['id']
        self.save()
        self.client.force_authenticate(self.colleague)
        self.client.post(self.base + 'comments/', {'page': 1, 'text': 'Comment survives restore'}, format='json')
        operation = str(uuid4())
        result = self.restore(original, operation_id=operation)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data['detail']['workspace_snapshot']['nodes'][0]['text'], 'Key clause')
        self.assertEqual(result.data['version']['kind'], 'restore')
        self.assertEqual(self.restore(original, revision=2, operation_id=operation).data['replayed'], True)
        self.assertEqual(self.share.versions.count(), 3)
        self.assertEqual(self.share.comments.count(), 1)

    def test_stale_restore_is_rejected_and_never_overwrites_new_work(self):
        original = self.history().data['results'][0]['id']
        self.save()
        result = self.restore(original, revision=1)
        self.assertEqual(result.status_code, 409)
        self.share.refresh_from_db()
        self.assertEqual(self.share.workspace_snapshot['nodes'][0]['text'], 'Synthetic edit')

    def test_network_retry_of_a_workspace_save_does_not_create_two_versions(self):
        self.assertEqual(self.save().status_code, 200)
        self.share.refresh_from_db()
        result = self.client.put(self.base + 'workspace/', {'revision': 1, 'workspace_snapshot': self.share.workspace_snapshot}, format='json')
        self.assertEqual(result.status_code, 409)
        self.assertEqual(self.share.versions.count(), 2)

    def test_history_is_share_scoped_not_a_path_to_private_case_versions(self):
        self.client.force_authenticate(self.colleague)
        result = self.client.get(self.base + f'versions/{self.private_version.pk}/')
        self.assertEqual(result.status_code, 404)
        self.assertEqual(self.client.get(reverse('draft-version-detail', args=[self.private_version.pk])).status_code, 404)

    def test_legacy_baseline_is_honest_about_unknown_authorship(self):
        self.share.versions.all().delete()  # simulate a pre-migration share
        self.share.revision = 12
        self.share.save(update_fields=['revision'])
        data = self.history().data
        self.assertEqual(data['count'], 1)
        self.assertEqual(data['results'][0]['revision'], 12)
        self.assertIsNone(data['results'][0]['author_id'])
        self.assertEqual(data['results'][0]['kind'], 'baseline')
        self.assertIn('Unknown', data['results'][0]['author_name'])

    def test_snapshot_failure_rolls_back_live_workspace_and_revision(self):
        with patch('documents.views_annotation_shares.record', side_effect=RuntimeError('Synthetic failure')):
            with self.assertRaises(RuntimeError): self.save()
        self.share.refresh_from_db()
        self.assertEqual(self.share.revision, 1)
        self.assertEqual(self.share.workspace_snapshot['nodes'][0]['text'], 'Key clause')
        self.assertEqual(self.share.versions.count(), 1)

    def test_history_has_no_delete_or_content_mutation_route(self):
        version = self.history().data['results'][0]['id']
        url = self.base + f'versions/{version}/'
        self.assertEqual(self.client.delete(url).status_code, 405)
        self.assertEqual(self.client.patch(url, {'snapshot_data': {}}, format='json').status_code, 405)
        self.assertEqual(self.client.patch(reverse('draft-version-detail', args=[self.private_version.pk]), {'snapshot_data': {}}, format='json').status_code, 400)
        self.assertEqual(self.client.delete(reverse('draft-version-detail', args=[self.private_version.pk])).status_code, 405)

    def test_duplicate_revisions_are_rejected_by_database(self):
        original = self.share.versions.get()
        with self.assertRaises(IntegrityError), transaction.atomic():
            PdfSharedVersion.objects.create(share=self.share, revision=original.revision, author_name='Spoof', source_file_name=self.share.file_name)

    def test_invalid_restore_naming_and_cursor_do_not_write(self):
        version = self.history().data['results'][0]['id']
        self.assertEqual(self.history(before='invalid').status_code, 400)
        self.assertEqual(self.restore(version, operation_id='invalid').status_code, 400)
        self.assertEqual(self.client.post(self.base + f'versions/{version}/name/', {'version_name': ''}, format='json').status_code, 400)
        self.assertEqual(self.share.versions.count(), 1)

    def test_naming_keeps_original_author_timestamp_and_contents(self):
        initial = self.share.versions.get()
        self.client.force_authenticate(self.colleague)
        result = self.client.post(self.base + f'versions/{initial.pk}/name/', {'version_name': 'Reviewed milestone'}, format='json')
        self.assertEqual(result.status_code, 200)
        current = PdfSharedVersion.objects.get(pk=initial.pk)
        self.assertEqual(current.created_by_id, initial.created_by_id)
        self.assertEqual(current.created_at, initial.created_at)
        self.assertEqual(current.snapshot_data, initial.snapshot_data)
        self.assertEqual(self.share.versions.count(), 1)

    def test_legacy_author_falls_back_to_authenticated_username(self):
        from .models_versions import CaseDraftVersion
        version = CaseDraftVersion.objects.create(case=self.case, created_by=self.advocate)
        result = self.client.get(reverse('draft-version-detail', args=[version.pk]))
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data['created_by_name'], self.advocate.username)


from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.test import APIClient


@skipUnless(connection.vendor == 'postgresql', 'Real PostgreSQL locking required')
class SharedHistoryConcurrencyTests(TransactionTestCase):
    client_class = APIClient
    create_share = fixtures.PdfAnnotationShareTests.create_share

    def setUp(self):
        SharedHistoryTests.setUpTestData.__func__(type(self))
        SharedHistoryTests.setUp(self)

    def race(self, path, data):
        barrier = Barrier(2)
        def worker(_):
            connections.close_all()
            try:
                client = APIClient(); client.force_authenticate(self.advocate)
                barrier.wait(timeout=10)
                return client.generic('POST' if path.endswith('/restore/') else 'PUT', path,
                    __import__('json').dumps(data), content_type='application/json').status_code
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            return sorted(pool.map(worker, range(2)))

    def test_simultaneous_workspace_saves_have_one_winner_and_no_missing_snapshot(self):
        result = self.race(self.base + 'workspace/', {'revision': 1, 'workspace_snapshot': {'nodes': []}})
        self.assertEqual(result, [200, 409])
        self.assertEqual(self.share.versions.count(), 2)
        self.share.refresh_from_db(); self.assertEqual(self.share.revision, 2)

    def test_simultaneous_restore_retries_append_exactly_once(self):
        initial = self.share.versions.get()
        result = self.race(self.base + f'versions/{initial.pk}/restore/', {'revision': 1, 'operation_id': str(uuid4())})
        self.assertEqual(result, [200, 200])
        self.assertEqual(self.share.versions.filter(kind='restore').count(), 1)


from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from unittest import skipUnless
from django.db import connection, connections
from django.test import TransactionTestCase
from rest_framework.test import APIClient


@skipUnless(connection.vendor == 'postgresql', 'Requires PostgreSQL row locks')
class CanonicalDraftConcurrencyTests(TransactionTestCase):
    client_class = APIClient

    def setUp(self):
        fixtures.PdfAnnotationShareTests.setUpTestData.__func__(type(self))
        fixtures.PdfAnnotationShareTests.setUp(self)

    def test_two_first_openings_create_one_workspace_and_history(self):
        barrier = Barrier(2)
        def open_draft(_):
            connections.close_all()
            try:
                client = APIClient(); client.force_authenticate(self.advocate)
                barrier.wait(timeout=10)
                result = client.post('/api/documents/annotation-shares/ensure-case-draft/', self.selection, format='json')
                return result.status_code, result.data.get('id')
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(open_draft, range(2)))
        self.assertEqual([status for status, _ in results], [200, 200])
        self.assertEqual(results[0][1], results[1][1])
        self.assertEqual(PdfAnnotationShare.objects.count(), 1)
        self.assertEqual(PdfSharedVersion.objects.count(), 1)
