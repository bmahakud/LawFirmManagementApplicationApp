import io
import json
from tempfile import TemporaryDirectory
from unittest.mock import patch

from django.core.files.base import ContentFile
from django.test import TestCase, override_settings
from pypdf import PdfReader
from reportlab.pdfgen.canvas import Canvas
from rest_framework.test import APIRequestFactory, force_authenticate

from accounts.models import CustomUser
from cases.models import Case
from clients.models import Client
from .models import UserDocument
from .models_templates import CourtFormTemplate, FilledCourtForm
from .services.pdf_merger import generate_merged_case_filing_pdf
from .views import UserDocumentViewSet


def filing_pdf(title, count):
    output = io.BytesIO()
    canvas = Canvas(output)
    for page in range(1, count + 1):
        canvas.drawString(72, 720, f'{title} sheet {page}')
        canvas.showPage()
    canvas.save()
    return ContentFile(output.getvalue(), name=f'{title}.pdf')


class FilingBookmarkPaginationTests(TestCase):
    @patch('documents.services.pdf_merger.migrate_draft_versions_background')
    def test_nesting_moves_the_actual_filing_and_remaps_its_old_page(self, migrate):
        with TemporaryDirectory() as media, override_settings(
            MEDIA_ROOT=media, STORAGES={'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'}},
        ):
            user = CustomUser.objects.create(username='filing-test', user_type='advocate')
            client = Client.objects.create(first_name='Test', last_name='Client')
            case = Case.objects.create(client=client, assigned_advocate=user, solo_advocate=user, case_title='Filing test')
            docs = []
            for seq, (title, count) in enumerate([('Petition', 3), ('Annexure', 11), ('Annexure 2', 14)], 1):
                docs.append(UserDocument.objects.create(
                    case=case, uploaded_by=user, document_title=title, document_file=filing_pdf(title, count),
                    verification_status='verified', is_in_all_documents=True, custom_sequence=seq,
                ))
            form = FilledCourtForm.objects.create(
                case=case, client=client, template=CourtFormTemplate.objects.create(name='Vakalatnama'),
                status='completed', custom_sequence=4, generated_pdf=filing_pdf('Vakalatnama', 1),
            )
            case_id = str(case.id)
            master = generate_merged_case_filing_pdf(case_id, user)
            with master.document_file.open('rb') as pdf:
                self.assertIn('Vakalatnama sheet 1', PdfReader(pdf).pages[29].extract_text())

            factory = APIRequestFactory()
            move = factory.post('/bookmarks', {
                'case_id': case_id, 'item_ids': [str(form.id)], 'parent_id': str(docs[0].id),
            }, format='json')
            force_authenticate(move, user=user)
            response = UserDocumentViewSet.as_view({'post': 'set_bookmark_group'})(move)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.data['master_document']['id'], str(master.id))

            master.refresh_from_db()
            with master.document_file.open('rb') as pdf:
                reader = PdfReader(pdf)
                self.assertEqual(len(reader.pages), 30)
                self.assertIn('Vakalatnama sheet 1', reader.pages[4].extract_text())
                self.assertIn('Annexure sheet 1', reader.pages[5].extract_text())
                self.assertIn('Annexure 2 sheet 14', reader.pages[29].extract_text())
                child = reader.outline[2][0]
                self.assertEqual(child.title, '2. Vakalatnama')
                self.assertEqual(reader.get_destination_page_number(child) + 1, 5)
                index = reader.pages[0].extract_text()
                self.assertLess(index.index('Vakalatnama'), index.index('Annexure 2'))

            response = UserDocumentViewSet.as_view({'get': 'filing_pack_items'})(factory.get('/items', {'case_id': case_id}))
            expected = [('Petition', 2, 4), ('Vakalatnama', 5, 5), ('Annexure', 6, 16), ('Annexure 2', 17, 30)]
            notes = json.loads(master.verification_notes)
            for rows in (response.data, notes['manifest']):
                self.assertEqual([(r['title'], r['start_page'], r['end_page']) for r in rows], expected)
            self.assertEqual(int(notes['last_page_mapping']['30']), 5)

            case_request = factory.get('/by_case', {'case_id': case_id, 'section': 'all'})
            force_authenticate(case_request, user=user)
            table = UserDocumentViewSet.as_view({'get': 'by_case'})(case_request)
            self.assertEqual(table.status_code, 200)
            self.assertEqual(table.data[0]['id'], str(master.id))
            self.assertEqual((table.data[0]['start_page'], table.data[0]['end_page']), (1, 30))
            filings = table.data[1:]
            self.assertEqual([(r['document_title'], r['start_page'], r['end_page']) for r in filings], expected)
            self.assertEqual([r['order_index'] for r in filings], [1, 2, 3, 4])
            self.assertEqual([r['bookmark_depth'] for r in filings], [0, 1, 0, 0])
            self.assertEqual(filings[1]['bookmark_parent_id'], str(docs[0].id))


class CourtFormSupportingFilesTests(TestCase):
    def test_copy_move_and_return_form(self):
        from .views_templates import FilledCourtFormViewSet

        with TemporaryDirectory() as media, override_settings(
            MEDIA_ROOT=media, STORAGES={'default': {'BACKEND': 'django.core.files.storage.FileSystemStorage'}},
        ):
            user = CustomUser.objects.create(username='transfer-test', user_type='advocate')
            client = Client.objects.create(first_name='Test', last_name='Client')
            case = Case.objects.create(client=client, solo_advocate=user, case_title='Transfer test')
            form = FilledCourtForm.objects.create(
                case=case, client=client, template=CourtFormTemplate.objects.create(name='Vakalatnama'),
                status='completed', generated_pdf=filing_pdf('Vakalatnama', 1), field_values={'name': 'Test Client'},
            )
            factory = APIRequestFactory()

            def transfer(action, actor=user):
                request = factory.post('/transfer', {})
                force_authenticate(request, user=actor)
                return FilledCourtFormViewSet.as_view({'post': action})(request, pk=str(form.pk))

            def rows(section):
                request = factory.get('/by_case', {'case_id': str(case.pk), 'section': section})
                force_authenticate(request, user=user)
                return UserDocumentViewSet.as_view({'get': 'by_case'})(request).data

            outsider = CustomUser.objects.create(username='other-advocate', user_type='advocate', phone_number='5550102', email='other@example.test')
            self.assertEqual(transfer('copy_to_other', outsider).status_code, 404)
            self.assertEqual(transfer('copy_to_other').status_code, 201)
            copy = UserDocument.objects.get(is_copied=True)
            self.assertNotEqual(copy.document_file.name, form.generated_pdf.name)
            with copy.document_file.open('rb') as pdf:
                self.assertIn('Vakalatnama sheet 1', PdfReader(pdf).pages[0].extract_text())
            self.assertEqual([r['id'] for r in rows('other')], [str(copy.pk)])
            self.assertIn(str(form.pk), [r['id'] for r in rows('all')])
            with patch('documents.services.pdf_merger.trigger_auto_recompile_master_pack') as rebuild:
                with self.captureOnCommitCallbacks(execute=True):
                    self.assertEqual(transfer('move_to_other').status_code, 204)
                    self.assertEqual(transfer('move_to_other').status_code, 204)
                rebuild.assert_called_once_with(str(case.pk), user)
                self.assertNotIn(str(form.pk), [r['id'] for r in rows('all')])
                self.assertEqual({r['id'] for r in rows('other')}, {str(form.pk), str(copy.pk)})
                master = generate_merged_case_filing_pdf(str(case.pk), user)
                self.assertEqual(json.loads(master.verification_notes)['manifest'], [])
                with self.captureOnCommitCallbacks(execute=True):
                    self.assertEqual(transfer('move_to_all').status_code, 204)
                form.refresh_from_db()
                self.assertEqual(form.field_values, {'name': 'Test Client'})
                self.assertIn(str(form.pk), [r['id'] for r in rows('all')])
                self.assertEqual([r['id'] for r in rows('other')], [str(copy.pk)])
