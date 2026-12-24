# LiquidText shared version history

Implemented and verified locally on 21 December 2026. No production deployment or package installation.

## What was fixed

- Version History is available in shared workspaces for document Owners and Editors. Viewer/Commenter access does not expose the menu or the history APIs. Mobile drawer access follows the same rule.
- Every accepted shared workspace/annotation save now writes a separate snapshot in the same transaction as the live revision update. Access changes are also recorded. Author identity, name, application role and save time come from the server, not submitted editor labels.
- Shared history is scoped to the shared draft. A sharing grant alone does not expose private case version records or another draft's history. Existing private case history remains a separate flow.
- History supports date grouping, actual IST timestamps, stable editor colors, named milestones, a named-only filter, complete cursor pagination and before/after item details. Historical workspace preview is read-only; comments remain current.
- Restoring creates a new revision linked to its source version. It retains all previous saved versions and comments, checks the reviewed live revision, and supports idempotent retries using an operation UUID.
- Independent edits to different items, or different fields of an item, merge automatically. Incompatible same-item edits or deletion/edit conflicts pause saving and require explicit choices. The collaborator's accepted version remains in history. This is a three-way item/field merge with conflict resolution, not a claim of character-level Google Docs collaboration.
- Save status distinguishes pending, saving, saved and failed states. The history panel waits for in-flight saves. An uncertain restore keeps its operation identity for safe retry.
- A focused text editor now reflects accepted remote changes instead of retaining stale text that could be submitted again on blur. Caret offsets remain valid.
- Save-status width is reserved so the History button does not move between pointer-down and pointer-up when blur starts another save. Owner/case binding is revalidated when a remounted bridge has not received full share details yet.

## Existing history and retention

Existing normal/private saved versions are retained. Their loaders now follow all API pages, rather than displaying just the first 20 records. The incorrect hard-coded author fallback was removed; known authors without a full name use their actual username.

For a shared draft that predates this feature, the first history operation records its currently available state as **History tracking started**, with unknown authorship labelled honestly. Previously overwritten shared states cannot be reconstructed without another backup. New shared drafts get an initial snapshot at creation.

Saved content is append-only through the history APIs. Private legacy content updates/deletion are also blocked; milestone labels remain editable. Existing administrative case/share deletion policies still apply—this feature is not a separate indefinite backup system.

Snapshots contain the workspace and published annotations against the shared PDF source reference. They do not make the PDF's source paragraphs collaboratively editable, and do not merge private pre-share case material into a recipient's shared timeline.

## API

All frontend endpoint definitions are centralized in `frontend/lib/api.ts` under `DOCUMENTS.ANNOTATION_SHARES`. DocuMind uses the authenticated AntLegal iframe bridge; no AntLegal token is passed to the embedded editor.

| Method | Endpoint under `/api/documents/annotation-shares/{share_id}/` | Purpose |
| --- | --- | --- |
| GET | `versions/?before=<revision>&named=1` | Cursor-paginated metadata; both filters are optional. |
| GET | `versions/{version_id}/` | Authorized snapshot, annotations and changes, with the current revision for stale-restore checks. |
| POST | `versions/{version_id}/name/` | Set `version_name` and mark the milestone as named. |
| POST | `versions/{version_id}/restore/` | Restore using the reviewed `revision` and an `operation_id` UUID. |

Every history action rechecks current sharing access. Restores and saves lock the shared row; database constraints enforce unique `(share, revision)` and `(share, operation_id)` values. No delete/content-patch history action is exposed. Responses are private/no-store.

Migration: `backend/documents/migrations/0028_shared_version_history.py`. Applied to isolated test databases and the verified local development PostgreSQL database only. The local apply checked DEBUG, loopback host, and a plan containing only this migration. Existing case content was not modified by the migration.

## Verification

**26 focused PostgreSQL tests passed**, including the actual local browser integration and two concurrency tests. **10 focused JavaScript/DOM tests passed**. TypeScript checks passed for both AntLegal and DocuMind. Django system checks, migration drift checks, targeted bridge lint and whitespace checks passed.

The browser test uses the running AntLegal Next frontend at localhost:3000, the actual embedded DocuMind frontend at localhost:3001 and Django LiveServer against a fresh disposable PostgreSQL database. API traffic is forwarded to the real test server, not replaced with mock JSON. File storage is temporary/local; test tokens travel privately through stdin; outside browser requests are blocked. All users, case records, PDF content and edits are synthetic.

Verified browser scenarios:

1. Owner and Editor see history; Viewer and Commenter do not.
2. More than 20 genuinely saved versions are reachable.
3. Two users edit through the actual contenteditable editor; the correct names appear in saved history.
4. Naming/filtering, historical read-only preview and non-destructive restore work.
5. Concurrent independent edits preserve both items without a conflict dialog.
6. Concurrent edits to the same item pause for explicit resolution and then save the chosen result.
7. Removing an Editor's grant closes open history and blocks subsequent history requests.
8. The tested workflow produces no browser runtime errors.

Backend coverage additionally checks stale saves/restores, retry idempotency, snapshot rollback, role/tenant scope, unknown legacy authors, naming without changing original author/time/content, missing mutation routes and database uniqueness.

Commands from `LawFirmManagementApplicationApp/backend`:

```sh
RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations documents --check --dry-run --settings=myproject.settings_test
```

Commands from `LawFirmManagementApplicationApp/frontend`:

```sh
./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/eslint components/platform/SharedDraftFrame.tsx
```

Commands from `Document-Mindmap`:

```sh
./node_modules/.bin/tsc -p apps/mobile/tsconfig.json --noEmit --incremental false
node --import tsx apps/mobile/src/lib/shared-workspace-merge.test.ts
node --import tsx apps/mobile/src/lib/shared-textbox-sync.test.ts
```

The full unrelated repository suite was not repeated.

## Main changed files

- AntLegal backend: `models_annotation_shares.py`, `shared_versions.py`, `views_annotation_shares.py`, model registration, migration `0028`, legacy `views_versions.py` / `serializers_versions.py`, focused API/browser tests and the isolated runner.
- AntLegal frontend: `lib/api.ts`, `SharedDraftFrame.tsx`, `DocuMindIntegration.tsx` and `tests/shared-history.live.cjs`.
- DocuMind: `DocumentViewer.tsx`, `SharedDraftViewer.tsx`, toolbar/mobile drawer components, `SharedVersionHistory.tsx`, `SharedEditConflicts.tsx`, shared history CSS, shared bridge, merge/textbox helpers and their tests. The existing normal/private `VersionHistoryDrawer` remains in use with attribution, pagination and retention fixes.

## Manual testing

1. Open a shared LiquidText draft as its Owner or an Editor. Click the clock-shaped **Version History** control near the left of the toolbar.
2. Edit a note from another authorized account. Confirm the first account receives the saved edit and the history names its actual editor. Use **Load older versions** for earlier saves.
3. Select a version, inspect the read-only preview and changes, and optionally name it. Choose **Restore this version → Confirm restore**; confirm that a new restore entry appears and earlier history remains.
4. Edit separate notes simultaneously: both changes should survive. Edit the same note simultaneously: resolve the explicit conflict before saving resumes.
5. Verify that Viewer/Commenter accounts cannot open history and that removing an Editor's access removes open history and prevents new reads/restores.

Screenshots show synthetic records through the real isolated local workflow:

![Actual editors and named milestone](screenshots/shared-version-history/00-editors-and-named-milestone.png)
![Read-only historical preview](screenshots/shared-version-history/01-owner-history-preview.png)
![Explicit simultaneous-edit conflict](screenshots/shared-version-history/02-explicit-edit-conflict.png)


## Docked workspace panels — 21 December 2026

Version History now participates in the viewer's content layout instead of using fixed viewport offsets. It fills the available height below the toolbar (and the historical preview bar when present), with its own scroll area. Workspace Settings uses the same full-height right-side layout. Neither panel covers the PDF or canvas.

Highlight View is docked on the left: **highlights | PDF | workspace**. It has no backdrop or blur, and search, filters and highlight actions retain their existing behavior. While it is open, horizontal ordering takes precedence over saved left-hand/vertical arrangements without changing those saved preferences. Narrow screens can scroll the three-column area horizontally.

Changed for this layout follow-up: DocuMind `DocumentViewer.tsx`, `viewer/LeftDrawer.tsx`, `versioning/shared-history.css`, `app/globals.css`; AntLegal `frontend/tests/shared-history.live.cjs`; this report and synthetic screenshots.

Validation:

- `RUN_SHARED_HISTORY_BROWSER=1 venv/bin/python -m documents.run_shared_history_tests` from AntLegal `backend`: **26 passed**, Django system checks clean. Uses disposable PostgreSQL and the running local Next.js frontends, including four actual role sessions. Browser assertions verify full-height history/settings, no highlight backdrop, column order and usable PDF/canvas widths; the existing saved history, naming, preview, restore, multi-user editing/conflicts and revoked-access workflow also passes.
- `./node_modules/.bin/tsc -p apps/mobile/tsconfig.json --noEmit --incremental false` from DocuMind: passed.
- `./node_modules/.bin/tsc --noEmit --incremental false` from AntLegal `frontend`: passed.
- `node --import tsx apps/mobile/src/lib/shared-workspace-merge.test.ts` and `node --import tsx apps/mobile/src/lib/shared-textbox-sync.test.ts`: **10 passed**.
- `git diff --check`: passed in both repositories.

Open the workspace and use Version History, More Options, or Highlight View to check the docked layout. Closing a panel returns its width to the PDF and canvas. Screenshots were visually inspected and contain synthetic test records only.

![Docked Highlight View beside PDF and workspace](screenshots/shared-version-history/03-docked-highlights.png)
![Full-height Workspace Settings](screenshots/shared-version-history/04-docked-settings.png)


## Readable version comparisons

Version comparisons now use a presentation helper that only selects user-facing content. The UI no longer serializes records or displays internal node identifiers, collection keys, source URLs, coordinates or timestamps inside change details. Examples are “Moved picture excerpt · Page 2”, “Resized picture excerpt”, and “Edited note”. Text edits show plain previous/saved text with HTML removed. Unknown changes use a safe generic description; settings changes use readable labels. Saved history and restoration payloads remain unchanged.

Files: DocuMind `src/lib/shared-history-presentation.ts`, its focused tests, `SharedVersionHistory.tsx`, `shared-history.css`; AntLegal browser test assertions and updated screenshots.

`node --import tsx apps/mobile/src/lib/shared-history-presentation.test.ts`: 7 tests passed, covering picture movement, text edits, additions/removals, resizing/colour, settings, unknown records and HTML handling. DocuMind TypeScript passed. The local browser workflow verifies readable previous/saved text and absence of internal record fields in the comparison.

Final verification: the isolated local PostgreSQL and four-user browser suite passed all 26 tests, including the new comparison assertions; Django system checks reported no issues. Updated comparison screenshot was visually inspected.


## Inline version naming

Selecting a version now expands its naming form inside that timeline row, immediately below its editor/date details. The form scrolls into view, supports Enter to save and remains separate from the version-selection button. The bottom comparison section no longer contains the naming controls. Existing naming API, permissions and restore behavior are retained.

Files: `SharedVersionHistory.tsx`, `shared-history.css`, and the local browser test, which now asserts that naming is within the selected entry and absent from the comparison footer. DocuMind TypeScript and both repository whitespace checks passed; the updated inline naming screenshot was visually inspected.

Inline naming verification: the 26-test isolated PostgreSQL and real four-user browser suite passed, including naming from the selected row, named filtering, preview and restoration.


## Inline restoration

The selected timeline row now contains “Restore this version”, the stale-version warning and the restore confirmation/cancel controls, directly below its naming form. These controls remain outside the naming form so restoring cannot submit a rename. The comparison section only shows change details. The browser test scopes restoration and confirmation to the selected row and verifies that no restore control remains in the comparison section. DocuMind TypeScript and whitespace checks passed.

Inline restoration verification: all 26 local PostgreSQL/browser tests passed, including actual restore confirmation from the selected row. The updated screenshot was visually inspected.


## Single AntLegal case drafting UI — 24 December 2026

Case drafting now initializes the server-backed shared viewer on its first opening, before recipients are added. `DocuMindIntegration` no longer renders the normal/private viewer or its separate case-history bridge. Sharing and reopening retain the same viewer, workspace and shared history. Existing shared drafts are reused; the latest matching saved case workspace seeds a missing draft. Earlier private history records remain retained as a private archive, rather than being automatically published. Owner-only browser-work recovery creates a new accepted shared version and does not silently overwrite server work. See [the implementation and verification report](UNIFIED_CASE_DRAFT_WORKSPACE.md).
