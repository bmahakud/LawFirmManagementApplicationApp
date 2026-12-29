# Draft PDF loading reuse

## Findings and change

The shared Drafting parent fetched the entire protected PDF on every iframe opening and did not use the private document cache already used by document previews. The case page could also remount the iframe when switching between implicit and explicit shared-draft routes; legacy section switching unmounted it entirely.

- Shared draft downloads now use the existing session-scoped, 128 MiB bounded memory/IndexedDB PDF cache.
- Every PDF request first checks current access and the server's `pdf_revision`. Annotation/workspace revision numbers are deliberately excluded from the PDF key.
- Revoked access blocks cached reads and clears private cached documents. Account/firm changes and logout retain the existing cache isolation/clearing behavior.
- Normal refresh/reopening can reuse bytes from IndexedDB. Evicted or oversized files must download again. Missing PDF revision metadata bypasses reuse.
- Blob storage and fresh transferable buffers prevent iframe transfer from detaching cached bytes.
- Both case drafting entry routes use the same component; adding the same shared-draft ID to the URL does not replace the iframe.
- After opening Drafting, section changes keep its viewer mounted for the current case. Other cases do not open Drafting in the background just because the previous case did.

A real filing-pack reorder/recompile changes the PDF and must load its new revision. Changing workspace/layout or moving annotations does not change the PDF cache key. Opening a completely new iframe still requires PDF.js parsing/rendering, even when the PDF download is avoided; the existing loading indicator covers that work. First downloads and network latency cannot be eliminated.

## Verification

```sh
cd frontend
./node_modules/.bin/tsc --noEmit --incremental false
node --import ../../Document-Mindmap/node_modules/tsx/dist/loader.mjs --test tests/document-session-cache.test.ts
node tests/shared-draft-cache.browser.cjs
node tests/document-session-cache.browser.cjs
```

Eight cache unit tests passed. The actual parent bridge/cache browser test passed with a synthetic PDF and simulated DocuMind iframe: stable URL handoff, reopen, refresh, workspace-only revisions, changed PDF revisions, concurrent-download deduplication, revoked access, account/firm isolation, logout clearing and missing-revision safety. The existing real PDF.js document-viewer browser cache regression passed. All browser network requests were local/synthetic. Production speed and the live two-server application were not measured.

Frontend changes only. API paths continue using `lib/api.ts`. No migrations, new dependencies, backend changes or DocuMind changes. Rebuild/restart the AntLegal frontend to deploy; nothing was deployed during this work.
