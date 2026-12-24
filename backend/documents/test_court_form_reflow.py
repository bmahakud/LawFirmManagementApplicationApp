"""Synthetic long-field regressions; never access real cases or court services."""
from types import SimpleNamespace
from io import BytesIO
from django.test import SimpleTestCase
from .services.court_form_reflow import expanded_field_layout, reflow_fixed_pages
from .services.court_form_html_engine import render_form_html, generate_pdf_from_html_template

LONG_PARTIES = '; '.join(f'Synthetic Respondent {i:02d}, Office of Public Records, Example District' for i in range(1, 13))


class CourtFormReflowTests(SimpleTestCase):
    def test_row_expands_without_mutating_field_definitions(self):
        fields = [{'name': 'party', 'page': 0, 'type': 'text', 'left': 20, 'top': 50, 'width': 300, 'height': 18}]
        expanded, bands = expanded_field_layout(fields, {'party': (20, 50, 300, 18)}, lambda _: LONG_PARTIES)
        self.assertGreater(expanded['party'][3], 18)
        self.assertEqual(fields[0]['height'], 18)
        self.assertGreater(bands[0][68], 0)

    def test_short_value_preserves_original_layout(self):
        expanded, bands = expanded_field_layout([{'name': 'party'}], {'party': (20, 50, 300, 18)}, lambda _: 'Synthetic Client')
        self.assertEqual(expanded, {})
        self.assertEqual(bands, {})

    def test_printed_labels_and_signatures_move_together(self):
        source = '<html><body><div class="page" id="p0"><div style="transform:matrix(1,0,0,1,20,100)">Label</div><div style="top:120px;left:20px">Signature</div></div></body></html>'
        result = reflow_fixed_pages(source, {0: {68: 40}}, 816, 1056)
        self.assertIn('matrix(1,0,0,1,20,140)', result)
        self.assertIn('top:160px', result)
        self.assertIn('cf-reflow-sheet', result)
        self.assertIn('height:1056px', result)

    def test_long_values_stay_in_original_fields_for_requested_forms(self):
        for name in ['Vakalatnama Form (Detailed)', 'Inspection Form']:
            with self.subTest(name=name):
                result = render_form_html(name, {'defendant_name': LONG_PARTIES, 'plaintiff_name': 'Synthetic Applicant'}, is_edit_mode=False)
                self.assertIn(LONG_PARTIES, result)
                self.assertIn('data-field="defendant_name"', result)
                self.assertNotIn('— continued details', result)
                self.assertNotIn('<dt>[1]', result)
                self.assertIn('cf-reflow-sheet', result)

    def test_long_text_is_html_escaped(self):
        result = render_form_html('Inspection Form', {'defendant_name': LONG_PARTIES + ' <script>unsafe()</script>'}, is_edit_mode=False)
        self.assertIn('&lt;script&gt;unsafe()&lt;/script&gt;', result)
        self.assertNotIn('<script>unsafe()</script>', result)

    def test_actual_pdf_contains_all_parties_on_original_sheet(self):
        from pypdf import PdfReader
        for name in ['Vakalatnama Form (Detailed)', 'Inspection Form']:
            with self.subTest(name=name):
                form = SimpleNamespace(template=SimpleNamespace(name=name), field_values={'defendant_name': LONG_PARTIES, 'plaintiff_name': 'Synthetic Applicant', 'court_name': 'SYNTHETIC COURT'}, case=None, client=None)
                pdf = generate_pdf_from_html_template(form)
                self.assertIsNotNone(pdf)
                reader = PdfReader(BytesIO(pdf))
                self.assertEqual(len(reader.pages), 1)
                text = reader.pages[0].extract_text()
                self.assertIn('Synthetic Respondent 01', text)
                self.assertIn('Synthetic Respondent 12', text)
                self.assertNotIn('continued details', text)
                import os
                if os.environ.get('RUN_SHARED_HISTORY_BROWSER') == '1':
                    from pathlib import Path
                    from subprocess import run
                    result = run(['node', 'tests/court-form-reflow.browser.cjs', 'inspection' if name == 'Inspection Form' else 'vakalatnama'], cwd=Path(__file__).resolve().parents[2] / 'frontend', input=pdf, capture_output=True, timeout=60)
                    self.assertEqual(result.returncode, 0, (result.stdout + result.stderr).decode())
