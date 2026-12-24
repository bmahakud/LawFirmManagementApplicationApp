# Court form fields: wrap in place

The PDF renderer no longer replaces long fields with numbered references and appends a “continued details” page. Semantic HTML forms retain complete text in expanding printed fields. Fixed-position forms calculate a multiline field height, move subsequent labels/fields/signatures together, and scale the expanded sheet to its original paper dimensions. This preserves the original sheet count; forms that originally contain multiple pages retain those pages.

This affects preview/export rendering, without changing stored case/form values, template definitions or the editing controls. It cannot recover text already missing from saved/source values. Longer entries can reduce the overall print scale to fit the original sheet.

## Files

- `backend/documents/services/court_form_html_engine.py`
- `backend/documents/services/court_form_reflow.py`
- `backend/documents/services/court_form_layout.py` (docstring)
- `backend/documents/test_court_form_reflow.py`
- `frontend/tests/court-form-reflow.browser.cjs`
- `docs/screenshots/court-form-reflow/vakalatnama.png`
- `docs/screenshots/court-form-reflow/inspection.png`

## Verification

From backend:

`RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_court_form_reflow documents.test_court_form_html`

17 tests passed, including actual HTML-to-PDF generation, one-sheet checks for Vakalatnama Form (Detailed) and Inspection Form, complete synthetic party names, HTML escaping, short-field preservation, row/signature shifting, PDF.js rendering and horizontal bounds. Existing authenticated HTML/PDF and actual HTTP/browser regressions also passed. Screenshots of both PDFs were inspected visually. Native font tooling emitted local Fontconfig warnings; PDF generation and browser checks succeeded.

No migrations, private case reads, production deployment or paid API calls. Reopen the form preview to request a freshly rendered PDF; deploy the backend code for production.
