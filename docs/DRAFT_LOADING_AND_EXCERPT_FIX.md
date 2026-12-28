# Draft loading, PDF worker and expired picture excerpts

Implemented locally on 28 December 2026. No production deployment, storage ACL changes, migrations or new dependencies.

## 1. PDF transfer and startup

The supplied timing shows a fast server response followed by roughly 11 seconds receiving PDF bytes. Network bandwidth, file size and connection quality still determine that transfer time. The existing parent bridge receives the complete private PDF before transferring its ArrayBuffer to DocuMind; this change does not claim streaming/range-based first-page delivery.

Changes:

- DocuMind starts its PDF.js module and real shared worker while the parent is downloading the PDF. Previously this initialization began after all PDF bytes arrived.
- PDF changes consistently update the loaded PDF revision. Manifest refreshes reuse this path, preventing a second download on the following unchanged sync.
- Initial layout no longer launches up to 2,000 offscreen `getPage()` requests to find the widest page. Nearby pages measure on demand and update fit width as needed. Full-document features such as explicit search/history keep their existing behavior.
- Private PDF authorization and `private, no-store` responses remain intact; no cross-user persistent PDF cache was added.

## 2. Worker asset and loading experience

The public production worker returned HTTP 200, 1,249,016 bytes and `Cache-Control: public, max-age=0`. The screenshot's 15.77-second **Initial connection** is connection establishment, not JavaScript execution or PDF generation. Application code cannot guarantee a fast first TCP connection on every visitor's network.

Changes:

- The exact versioned `/pdfjs/pdf.min.mjs?v=5.6.205-p2` and `/pdfjs/pdf.worker.min.mjs?v=5.6.205-p2` receive a one-year immutable cache policy in DocuMind. Requests without the known version do not receive that policy. Bump the version whenever replacing the distributed engine/worker files.
- Parallel worker preparation overlaps first-time connection/download with the PDF transfer.
- Initial case-draft preparation has an indeterminate progress bar immediately after clicking Drafting. The AntLegal loading overlay then begins when opening the iframe, reports actual downloaded bytes/percentage, then shows **PDF downloaded. Preparing pages and workspace…** with indeterminate progress.
- The overlay closes only after the active PDF page is rendered and its text layer has been processed. The existing workspace has mounted by this point. Background/offscreen pages continue lazily; it does not wait for every page in a long PDF.
- Parsing/load errors release the overlay, and a bounded timeout offers **Retry draft** instead of covering the UI indefinitely.
- The PDF bridge timeout allows longer transfers; permission/save/history requests retain their shorter timeout.

## 3. Picture-excerpt 403 errors

The screenshot shows a persisted private storage URL signed for 60 seconds. Such a link is temporary; saving it in workspace JSON and using it much later produces 403 even when the user's case permissions are valid.

Changes:

- Current draft detail responses include renewed `excerpt_urls` as transport metadata, separate from editable workspace JSON. This avoids false edits, version entries or merge conflicts caused only by URL signatures changing.
- Legacy signed URLs are resolved to their original storage names only when their path matches the authorized case's excerpt directory and a safe image filename.
- Historical/private version reads refresh their display URLs without rewriting saved history.
- `POST /api/documents/annotation-shares/{id}/excerpt-url/` renews a failed image link. It requires authentication and existing share/case access. The requested image must occur in the current share; historical image renewal additionally requires edit/manage history access. Cross-case, traversal, malformed and unknown-image requests are rejected.
- DocuMind retries failed images through the trusted parent bridge and displays a bounded retry state on permanent failure. Display URL changes never save/move nodes or alter annotations.
- `DRAFT_EXCERPT_URL_TTL_SECONDS` defaults to 900 seconds, bounded to 60–3600 seconds. No production `.env` was edited. File ACLs remain private. Expanding global storage expiry or making the bucket public is unnecessary.
- Deleted storage objects or unrelated bucket-policy failures cannot be recreated by renewing a signature.

## Validation

Passed:

- Django checks with `--settings=myproject.settings_test`.
- `ALWAYS_UPLOAD_FILES_TO_AWS=False backend/venv/bin/python backend/manage.py test documents.test_annotation_shares documents.test_shared_versions --settings=myproject.settings_test --noinput`: 43 discovered, 40 passed, 3 existing opt-in tests skipped. Includes renewal authorization, invalid/cross-case/unknown paths, preservation of snapshots/revision, and shared-history regressions.
- Both frontend TypeScript checks and production builds. Existing builds skip built-in type checks, so TypeScript was checked independently.
- `node frontend/tests/draft-loading.live.cjs --offline` (run from the frontend directory as `node tests/draft-loading.live.cjs --offline`) against both built apps: delayed PDF delivery, worker requested before PDF release, overlay retained while worker/rendering is withheld, 403 image recovery through the parent permission bridge, no PDF redownload on unchanged sync, immutable worker headers. API responses/assets are explicitly synthetic in this browser mode; it is not a live production/storage test.
- A real authenticated PDF HTTP read against the isolated Django live-test server returned the exact synthetic PDF bytes.

Limitation: the combined opt-in Django live-server plus browser subprocess test was terminated locally with exit code 137 before completion. It is retained under `RUN_DRAFT_LOADING_BROWSER=1`; it is not reported as passed. Backend API/permission tests and deterministic two-app browser tests were run separately. No real customer documents, signed private production links, paid APIs or production writes were used.

## Main files

AntLegal:

- `backend/documents/excerpt_assets.py`
- `backend/documents/views_annotation_shares.py`
- `backend/documents/serializers_versions.py`
- `backend/documents/test_annotation_shares.py`
- `backend/documents/test_draft_loading_browser.py`
- `backend/myproject/settings.py`, `backend/.env.example`
- `frontend/components/platform/SharedDraftFrame.tsx`
- `frontend/components/platform/DocuMindIntegration.tsx`
- `frontend/lib/api.ts`
- `frontend/tests/draft-loading.live.cjs`

DocuMind:

- `apps/mobile/next.config.mjs`
- `apps/mobile/src/lib/pdf-loader.ts`
- `apps/mobile/src/lib/shared-draft-bridge.ts`
- `apps/mobile/src/components/pdf/SharedDraftViewer.tsx`
- `apps/mobile/src/components/pdf/PdfCanvasPage.tsx`
- `apps/mobile/src/components/pdf/ExcerptImage.tsx`
- `apps/mobile/src/components/DocumentViewer.tsx`
- `apps/mobile/src/components/MobileWorkspaceCanvas.tsx`

## Applying to production

Commit/push both repositories and deploy the AntLegal backend/frontend and DocuMind frontend using the existing deployment workflow. No database migration is required for this change. The optional excerpt TTL setting already has a safe default. Preserve all existing production secrets/origins/storage configuration. This work has not been deployed.

After deployment, open an old draft, confirm its pictures display, and test an edited/read-only shared draft over a throttled connection. Progress must stay visible through rendering. Reopen the same draft and confirm versioned PDF.js resources can be served from browser cache. Do not use DevTools **Disable cache** when measuring repeat-load caching. Changes cannot eliminate genuine network transfer time for large PDFs.
