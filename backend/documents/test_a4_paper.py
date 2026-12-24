from io import BytesIO
from django.test import SimpleTestCase, TestCase
from django.core.files.base import ContentFile
from pypdf import PdfReader
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from .services.pdf_paper import a4_pdf
from .test_court_form_html import CourtFormHtmlTests
from .test_court_form_reflow import LONG_PARTIES


def old_pdf():
    buffer = BytesIO()
    painter = canvas.Canvas(buffer, pagesize=(612, 1008))
    painter.drawString(50, 900, 'STALE OLD FORM')
    painter.showPage()
    painter.drawString(50, 900, 'STALE VERSUS')
    painter.save()
    return buffer.getvalue()


class A4PaperTests(SimpleTestCase):
    def test_non_a4_page_content_and_count_preserved(self):
        original = old_pdf()
        result = PdfReader(BytesIO(a4_pdf(original)))
        self.assertEqual(len(result.pages), 2)
        for page in result.pages:
            self.assertAlmostEqual(float(page.mediabox.width), A4[0], places=2)
            self.assertAlmostEqual(float(page.mediabox.height), A4[1], places=2)
        self.assertIn('STALE VERSUS', result.pages[1].extract_text())
        self.assertEqual(float(PdfReader(BytesIO(original)).pages[0].mediabox.width), 612)


class A4MasterTests(TestCase):
    setUp = CourtFormHtmlTests.setUp

    def test_standalone_and_master_use_current_single_a4_inspection_form(self):
        from .services.pdf_merger import generate_court_form_pdf, _generate_merged_case_filing_pdf_locked
        from .utils_pdf import PDFService
        form = self.form
        form.template.name = 'Inspection Form'
        form.template.save(update_fields=['name'])
        form.field_values = {'plaintiff_name': 'SYNTHETIC APPLICANT', 'defendant_name': LONG_PARTIES}
        form.status = 'completed'
        form.is_in_filing_pack = True
        form.generated_pdf.save('synthetic-stale-two-pages.pdf', ContentFile(old_pdf()), save=False)
        form.save()
        current = PdfReader(BytesIO(generate_court_form_pdf(form)))
        self.assertEqual(len(current.pages), 1)
        self.assertIn('VERSUS', current.pages[0].extract_text())
        self.assertIn('Synthetic Respondent 12', current.pages[0].extract_text())
        alternate = PdfReader(BytesIO(PDFService.render_to_pdf(form)))
        self.assertEqual(len(alternate.pages), 1)
        master = _generate_merged_case_filing_pdf_locked(str(form.case_id), self.owner)
        with master.document_file.open('rb') as handle:
            compiled = PdfReader(BytesIO(handle.read()))
        self.assertEqual(len(compiled.pages), 2)  # index + exactly one inspection page
        for page in compiled.pages:
            self.assertAlmostEqual(float(page.mediabox.width), A4[0], places=2)
            self.assertAlmostEqual(float(page.mediabox.height), A4[1], places=2)
        text = compiled.pages[1].extract_text()
        self.assertIn('VERSUS', text)
        self.assertIn('Synthetic Respondent 12', text)
        self.assertNotIn('STALE', text)
