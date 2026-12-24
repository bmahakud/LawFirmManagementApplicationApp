# Consistent A4 court form and master PDF previews

## Cause and changes

Standalone preview regenerated the form, while master compilation could reuse `generated_pdf` saved by an older renderer. A stale Inspection artifact could therefore contain a second page even though the current form preview was one sheet. Master compilation now renders the current form using the same generator as standalone preview. Supporting-file copies and the default PDFService form-rendering path also use that generator.

Generated HTML form PDFs are fitted proportionally to portrait A4 (210 × 297 mm). Compiled attachments are copied onto A4 pages before merging and footer stamping. This retains content, page count and aspect ratio; uploaded originals are unchanged. No text is removed to force a fit.

The shared CustomPDFViewer now defaults to Fit Page and renders each source page within an A4 display sheet. Canvas content, text-selection layers, fit calculations, rotation and thumbnails use the same paper dimensions. This standardizes existing non-A4 document previews without rewriting their source files. HTML editing controls retain their source template coordinates; the generated PDF is normalized to A4.

Existing saved master PDFs must be regenerated once using **Reorder Filing Index → Save & Recompile PDF**. Merely reloading a saved file cannot rewrite its old pages. No production regeneration or deployment was performed.

## Relevant files

- `backend/documents/services/pdf_paper.py`
- `backend/documents/services/court_form_html_engine.py`
- `backend/documents/services/pdf_merger.py`
- `backend/documents/utils_pdf.py`
- `backend/documents/views_templates.py`
- `frontend/lib/pdf-paper.ts`
- `frontend/components/platform/CustomPDFViewer.tsx`
- `backend/documents/test_a4_paper.py`
- `frontend/lib/pdf-paper.test.cjs`
- `frontend/tests/court-form-html.browser.cjs` (wait for the actual form before waiting for load)

## Verification

Backend, in a disposable local PostgreSQL database:

`RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_a4_paper documents.test_court_form_reflow documents.test_court_form_html cases.court_import.test_party_display`

**27 passing.** Includes an intentionally stale two-page Inspection cache: current standalone and alternate preview are one page; rebuilt master is index + one Inspection page; VERSUS and the last synthetic respondent remain on the Inspection page; every master media box is A4. Also covers non-A4 source preservation, full names, access controls, authenticated frontend HTTP and local Chrome PDF rendering/download. Screenshots in `docs/screenshots/court-form-reflow/` were regenerated and Inspection was visually checked.

Frontend:

`node --test frontend/lib/pdf-paper.test.cjs frontend/lib/court-form-pdf.test.cjs frontend/lib/court-form-html.test.cjs`

**18 passing.** Includes multiple source paper sizes and all four rotations with no geometric clipping.

`./frontend/node_modules/.bin/tsc --noEmit --incremental false --project frontend/tsconfig.json`

Passed. Django checks passed. Native Fontconfig emitted warnings but PDF generation/rendering succeeded.

The first backend run identified a missing optional xhtml2pdf installation and a browser harness navigation race. xhtml2pdf is now imported only for the legacy override path, which is not needed for canonical form rendering; no dependency was installed. The browser harness now waits for the actual form control before attaching its load wait. Both corrections were included in the successful rerun.

No migrations, private case reads, paid API requests or production deployment. The full signed-in Next.js page and operating-system print dialog were not exercised; generated PDF, compiled master, PDF.js browser paths and shared viewer layout mathematics were verified.
