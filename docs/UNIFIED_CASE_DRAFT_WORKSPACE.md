# One case drafting screen

Implemented locally on 24 December 2026. No deployment, package installation or new migration.

## Behavior

AntLegal case drafting now always renders the shared DocuMind viewer and its existing `SharedVersionHistory` panel. The legacy case iframe and its separate history bridge have been removed from `DocuMindIntegration`. This applies to existing callers in all case portals and page templates. Existing explicit shared-draft URLs remain supported.

First opening prepares an authenticated server-backed draft, without creating recipients, granting access or notifying anyone. Later openings reuse that draft. Sharing changes permissions on the same draft; it does not switch viewers or create a second history. Subsequent edits use existing shared autosaving, synchronization, conflict resolution and restoration.

## Data and access

- New `POST /api/documents/annotation-shares/ensure-case-draft/`, centralized in `frontend/lib/api.ts`.
- Locks the Case row, reuses the current shared draft and serializes simultaneous first openings.
- Reuses the existing filing-pack compiler for authorized editors when documents exist but no master PDF exists. Viewers cannot compile or modify case PDFs.
- Uses the actual case creator/legacy owner, never the person who happens to open the draft first.
- Reuses current case access rules: owners manage; editors edit and access history; commenters comment; viewers read. Clients without a case grant cannot initialize or read the draft.
- Existing shared history, recipients and comments are reused unchanged.
- If no shared draft exists, the latest matching saved case workspace initializes it. Original private version records remain stored. Older private timelines are not automatically published to recipients or merged into the shared timeline.
- An owner-only recovery option can recover older browser-only workspace content explicitly as a new server version. It does not automatically overwrite server work or delete the original browser cache.
- Private undo/redo stacks are excluded when preparing or recovering a workspace. Historical author/date information is retained when known; unknown authors are labelled honestly.
- A missing document/owner or mismatched PDF produces an actionable error rather than silently creating another draft.

## Files changed

AntLegal:

- `frontend/components/platform/DocuMindIntegration.tsx` — one shared viewer for initial and subsequent opening.
- `frontend/lib/api.ts` — centralized initialization URL.
- `backend/documents/views_annotation_shares.py` — transactional initialization and nullable-client candidate guard.
- `backend/documents/test_annotation_shares.py` — initialization, saved-state retention, access, sharing and private undo-stack checks.
- `backend/documents/test_shared_versions.py` — concurrent first-opening regression.
- `backend/documents/test_shared_history_browser.py` and `frontend/tests/unified-draft.live.cjs` — actual two-frontend/Django first-open, history, sharing, autosave and reopening workflow.
- `backend/documents/run_shared_history_tests.py` — optional focused test labels, retaining disposable PostgreSQL protection.

DocuMind:

- `apps/mobile/src/components/pdf/SharedDraftViewer.tsx` — explicit previous-browser-work recovery within the same viewer.
- `apps/mobile/src/lib/shared-draft-bridge.ts` — case binding on the existing review DTO.

Standalone DocuMind's private-document editor remains available outside AntLegal case drafting; unrelated standalone functionality was not removed.

## Verification

From AntLegal `backend`:

```sh
RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests
venv/bin/python -m documents.run_shared_history_tests documents.test_annotation_shares documents.test_shared_versions
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations --check --dry-run --settings=myproject.settings_test
```

From AntLegal `frontend`:

```sh
./node_modules/.bin/tsc --noEmit --incremental false
```

From DocuMind root:

```sh
./node_modules/.bin/tsc --noEmit --incremental false --project apps/mobile/tsconfig.json
node --import tsx --test apps/mobile/src/lib/shared-history-presentation.test.ts apps/mobile/src/lib/shared-workspace-merge.test.ts apps/mobile/src/lib/shared-textbox-sync.test.ts
```

The full focused suite passed 42 tests including four real local browser workflows (three owner-role collaboration/history workflows and first case opening). The later backend run passed all 40 backend tests, including added undo-stack and simultaneous-opening tests. The targeted first-open browser test also passed with explicit IndexedDB recovery: the recovered content became a new version while the earlier server baseline remained intact. An initial timeout in that added check was traced to its Playwright fixture callback argument and corrected. A further targeted test passed using an actual PDF upload and the existing compiler to prepare a missing master filing pack. This brings backend coverage to 41 passing tests, alongside the four browser workflows. Both TypeScript checks passed. All 17 focused DocuMind presentation/merge/text-sync tests passed. Django checks found no issues and no model changes. Browser tests use synthetic data and a disposable PostgreSQL database, with external requests blocked.

[First opening already uses the shared history UI](screenshots/unified-draft/01-first-open-shared-history.png).

The targeted recovery command was:

```sh
RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests documents.test_shared_history_browser.SharedHistoryBrowserTests.test_first_case_open_and_sharing_use_one_viewer_and_history
```

## Manual check

1. Open a case with documents and select Drafting. Confirm the shared-style toolbar and history panel appear immediately.
2. Edit a note or move an excerpt, wait for Saved, then reopen Drafting. Confirm the content remains.
3. Use Share to grant view/comment/edit access. The viewer and draft ID should remain unchanged.
4. Edit again without clicking Share. Authorized recipients should receive the saved updates.
5. Confirm that viewers/commenters cannot edit or use version history, and editors can.
6. For an older browser workspace, explicitly recover it only if desired; earlier server versions remain available.

## Limits

Older private version records are retained as a private archive, not automatically exposed in the shared timeline. Browser-only work can be recovered only from the browser/origin that holds it. Source PDF changes continue to use the existing filing-pack alignment and revision checks. Old tabs should be reloaded after updating both applications.
