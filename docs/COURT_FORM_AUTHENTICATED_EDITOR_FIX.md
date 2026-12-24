# Court form editor authentication fix

The editor previously navigated an iframe directly to the protected `docx_html/` endpoint. Browser iframe navigation does not attach the token stored by AntLegal's API client, causing HTTP 401 and a broken embedded page on both local and production installations.

The editor now fetches HTML through `customFetch`, then displays it using a sandboxed `srcDoc` iframe. A base URL preserves backend-relative assets when frontend and backend have different origins. The sandbox permits form scripts but does not grant same-origin access to the parent application's credentials. Incoming messages must originate from the exact iframe window and its opaque origin. Loading failures display a readable error and retry action. Authentication and tenant permissions remain required.

The backend also preserves permission/not-found exceptions instead of converting missing or inaccessible forms to HTTP 500. The HTML endpoint no longer relies on a nonstandard ALLOWALL frame header.

## Changed files

- `frontend/components/platform/PDFCourtFormEditor.tsx`
- `frontend/lib/court-form-html.ts`
- `frontend/lib/court-form-html.test.cjs`
- `frontend/tests/court-form-html.browser.cjs`
- `backend/documents/views_templates.py`
- `backend/documents/test_court_form_html.py`

## Verification

- Repository root: `node --test frontend/lib/court-form-html.test.cjs` — 7 passing.
- Backend: `RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_court_form_html` — 5 passing, using a disposable PostgreSQL database and synthetic records. Includes a real Chrome check of server-rendered HTML, editing, the save-value message bridge and parent credential isolation. External browser requests are blocked.
- Frontend: `./node_modules/.bin/tsc --noEmit --incremental false` — passed.
- Django system checks performed by the focused test runner — passed.

Initial verification exposed a duplicate empty phone number in the synthetic fixture and a browser harness load timing issue; both were corrected before the successful run.

## Limits and deployment

No production deployment, real case reads, database migrations, or external provider calls were performed. Browser verification covers the isolated editor and its message bridge, not the full signed-in Next.js case page or every signature/PDF layout. Deploy the frontend build and backend change through the existing deployment process, then reopen Documents → Court Forms → Edit and check rendering, saving and reopening a form. No Nginx access relaxation or public form endpoint is needed.

## Follow-up: PDF preview authentication

The read-only PDF preview had an independent direct-URL path through PDF.js. It now uses `CourtFormPDFPreview` and `loadCourtFormPdf` to fetch the centralized, revision-specific PDF endpoint through `customFetch`. PDF.js, printing and download/open actions receive a local blob URL rather than the protected server URL. The request is aborted on navigation and blob URLs are revoked when replaced or unmounted. Errors show session/access guidance and a retry action. No token is placed in a URL and no permissions were relaxed.

Additional files:

- `frontend/components/platform/CourtFormPDFPreview.tsx`
- `frontend/lib/court-form-pdf.ts`
- `frontend/lib/court-form-pdf.test.cjs`
- `frontend/tests/court-form-pdf.browser.cjs`

Verification after the follow-up:

- `node --test frontend/lib/court-form-pdf.test.cjs frontend/lib/court-form-html.test.cjs` — 14 passing. Exercises the real `customFetch` token injection with a synthetic token, PDF response validation, revision encoding, access errors and cancellation.
- Backend: `RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_court_form_html` — 9 passing. Includes PDF authentication/tenant checks, Chrome PDF.js rendering of synthetic server-returned bytes via a blob URL, and downloading those bytes. PDF generation is mocked in these focused authentication tests; no real case is accessed.
- Frontend TypeScript check — passed.

No migration or production deployment was performed. The full signed-in Next.js case route and browser print dialog were not exercised; the local PDF.js render/download and server permission paths were verified independently.

## Follow-up: reproduce and correct HTTP 406 negotiation

The PDF loader initially sent `Accept: application/pdf`. DRF negotiates its configured response renderer before invoking the PDF action; there is no PDF renderer, so it returned 406 before the action could return its raw `HttpResponse`. Earlier tests exercised the frontend request and backend endpoint separately and missed this mismatch.

The loader now sends `Accept: */*`, retaining authenticated fetching and validating that the actual successful response is `application/pdf`. No endpoint permissions or global renderer settings were changed.

Additional regression coverage:

- Explicitly reproduces the PDF-only Accept header returning 406 without executing PDF generation.
- Verifies the corrected wildcard Accept header on the backend.
- `frontend/tests/court-form-pdf.http.cjs` runs the real transpiled `api.ts`, `fetch.ts` and `court-form-pdf.ts` against an actual disposable Django HTTP server. It uses a synthetic token, the revision query parameter and the real PDF generator's local ReportLab fallback. It validates returned PDF bytes, checks anonymous rejection, then renders and downloads those HTTP-returned bytes using the local PDF.js browser test. No external provider calls are made.

Final checks:

- `node --test frontend/lib/court-form-pdf.test.cjs frontend/lib/court-form-html.test.cjs` — 14 passing.
- Backend: `RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_court_form_html` — 11 passing, including real HTTP, generated PDF and browser render/download.
- Frontend: `./node_modules/.bin/tsc --noEmit --incremental false` — passed.
- Django checks — passed. Native Fontconfig emitted warnings during local PDF generation; generation and browser rendering still succeeded.

The signed-in Next.js page itself and the operating-system print dialog were not exercised. No production deployment or migration was performed.
