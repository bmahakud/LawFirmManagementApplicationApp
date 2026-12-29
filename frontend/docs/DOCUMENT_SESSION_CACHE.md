# Case document PDF session cache

Implemented locally on 29 December 2026; not deployed.

The old PDF preview downloaded on each mount and revoked its object URL on leaving. The new private cache retains the downloaded Blob across normal in-app navigation, so Back → reopen uses the existing bytes. Concurrent requests share an in-flight download and its progress. Preview object URLs are still revoked on unmount; that no longer discards the cached file bytes.

Keys include the logged-in session, user/firm/branch context, case, file location and document revision. Document detail still fetches metadata/permissions normally. Known S3 signing parameters are ignored only when an authoritative document revision is supplied. Revision changes force a new download; failed requests are not cached. Explicit downloads from an available preview reuse the existing bytes.

Every existing logout entry point clears this cache and revokes its active object URLs. Logout requests clear it immediately, including before waiting for the backend. Other-tab logout/storage changes clear it, and an account/context change cannot reuse a previous identity's entry. HTTP 401 and relevant document/case permission-denied responses also invalidate it. Pending work cannot refill a cleared session.

Normal refresh now retains **revisioned** PDFs in same-origin IndexedDB, scoped to the authenticated login/firm context. In-memory reuse still handles quick navigation and concurrent downloads. No authentication token, signed URL, user name or document title is persisted as a database key: session/file keys use SHA-256 digests. Files without authoritative revision metadata keep the conservative memory-only behavior.

Logout and relevant authorization failures clear both memory and browser storage. Writes and clears are serialized; an aborted/changed session cannot repopulate the cache. A new session prunes prior session records. Ordinary profile updates with unchanged identity do not discard the cache. Missing/blocked/full browser storage falls back to memory without breaking the viewer.

This is a bounded private browser cache, not a trash folder, public HTTP cache, localStorage payload or general offline mode. It is bounded to 128 MiB per storage layer; persistent storage also retains at most 64 files, with oldest-use eviction. Oversized PDFs remain viewable but are not retained. Normal refresh keeps eligible files. **Ctrl+Shift+R / browser hard refresh does not reliably delete IndexedDB**; logout or clearing this site's stored data is the reliable explicit clear. No environment variables, dependencies, backend APIs or migrations are added.

Validation:

- `node --import ../../Document-Mindmap/node_modules/tsx/dist/loader.mjs --test tests/document-session-cache.test.ts`: 8 passing tests for reuse, in-flight deduplication/progress, logout cancellation, identity/context isolation, signed URLs/revisions, failed downloads, memory limits and unauthenticated bypass.
- `node tests/document-session-cache.browser.cjs`: real preview component + PDF.js with synthetic PDF and local server. Verifies rendered previews, Back/reopen with renewed signature without another download, normal refresh without redownload, new revisions, same-tab and cross-tab logout, another account requiring fresh bytes, toolbar downloads reusing preview bytes, hashed storage metadata, and an empty persistent store after logout. External requests blocked.
- Separate TypeScript check and frontend production build.

The browser harness follows this repository's existing test convention of using Playwright/esbuild/PDF fixtures from the neighboring DocuMind checkout. No production records or credentials are used. Existing unrelated database backup changes were left untouched.

Refresh-persistence follow-up: `lib/document-cache-storage.ts` implements the IndexedDB lifecycle, session/file key hashing, bounded eviction and graceful storage-error fallback. `lib/document-session-cache.ts` keeps authentication/session validation and cleanup across both storage layers.
