# Imported Case Workflow and Edit Case Improvements

Implemented locally on 23 December 2026. No deployment or live provider calls.

## Result

CNR lookup → read-only preview → explicit import → Imported Cases remains the import path. Client, advocate, branch and team information is not required during import. Opening an imported case shows its details; **Edit Case** opens the new three-section dialog. The existing manual creation/editing pages remain available for manual cases.

The dialog contains:

1. **Client & Representation** — all labelled source petitioners/respondents, matching-client information, opposing parties and available opposing counsel.
2. **Advocate, Branch & Team Assignment** — authorized advocates, compatible branches and the existing single paralegal assignment.
3. **Additional Case Information** — optional advocate reference, priority and internal notes.

Selecting a party does not write anything. Saving creates or links the client and updates the **same Case** in one transaction. Cancelling the dialog creates no client. Original court data, documents, hearing dates and provenance remain intact.

## Mapping

Existing Phase 4/6 mappings retain official type/number/year/CNR, registration lifecycle, filing/registration details, court name, parties, judges, status, category and date-only hearing fields. This milestone adds party-based case titles, source court number/district/state and exact-match stage mapping. Official court numbers remain separate from internal advocate references. Court advocates remain source names; they are not matched to AntLegal accounts by guessing.

Unrecognized stages remain empty in the internal stage field. The source stage is retained and a review notice appears in the edit dialog and court source details. Unrecognized statuses retain the existing internal `created` fallback with a review notice; the original court status remains visible. Long party summaries remain abbreviated only in existing bounded Case fields; complete source lists remain in `CaseCourtProvenance.original_court_fields`. Refresh stores its latest snapshot separately.

## API and permissions

- New: `GET /api/cases/cases/{id}/import-options/?advocate={uuid}&branch={uuid}`.
- Reused save endpoint: `PATCH /api/cases/cases/{id}/`.
- Reused import/search/capture/confirm/refresh APIs without paid requests during editing.

An edit request includes a source-bound party selection:

```json
{
  "represented_party": {
    "side": "petitioner",
    "index": 0,
    "source_version": "<hash returned by import-options>"
  },
  "assigned_advocate": "<authorized user UUID or null>",
  "branch": "<permitted branch UUID or null>",
  "assigned_paralegal": null,
  "advocate_ref_no": null,
  "description": ""
}
```

The server derives the party name from stored provenance, checks the source version and does not trust a submitted display name. Optional `client` can disambiguate multiple authorized existing clients with the same name. Unrelated court-field mutations are rejected in this representation-save operation. Creator identity/role are read-only API fields.

All operations retain existing case edit grants, subscription checks and active tenant context. Options and saves reject unauthorized roles, tenants, inactive memberships/branches and incompatible assignments. Advocates are forced to themselves. Admins are limited to their branch. Firm owners can select eligible advocates in their firm. In the absence of a separate professional-eligibility flag, an Admin/Firm Owner is selectable as their own advocate only when their existing Bar Council registration is populated.

Branch choices follow the selected advocate's active membership. One permitted branch is selected automatically; an unassigned advocate uses the actor's permitted branches. Changing advocates resets incompatible branch/team choices. The server validates the same rules again on save. Existing assignment controls are reused in scope, including active advocate–paralegal relationships for advocates.

## Client matching and atomicity

Matching uses whitespace-normalized, case-insensitive **complete names**, within the firm or solo-advocate scope. A unique authorized match is linked. Multiple matches require explicit selection. A same-name client outside the actor's authorized client scope blocks automatic creation rather than creating another duplicate or revealing that client's identity.

A firm-row lock (solo-user lock for solo cases), Case/provenance locks and client-row locks protect the transaction. Simultaneous imported-case saves for the same new party link one client. This does not introduce a global uniqueness rule for all manually created clients, where legitimate identical names can exist. Blank contact information is permitted for the new minimal profile; no login account or invented contact information is created. Client details can be completed later through Client Management.

Representation metadata is kept in the existing provenance `refresh_metadata` JSON. Refresh-reordered parties are matched by their stored complete name, so an old list index cannot silently select a different party.

## Changed files in this milestone

Backend:

- `backend/cases/court_import/editing.py` — options, assignment policy, client matching and transactional save.
- `backend/cases/court_import/mapping.py` — compatible fields and review notices.
- `backend/cases/court_import/confirmation.py` — reuse compatible mappings at initial import.
- `backend/cases/serializers.py` — validated source-party input, source notices and imported save dispatch.
- `backend/cases/views.py` — options action and atomic updates; fix nullable-client assignment handling.
- `backend/cases/court_import/test_imported_edit.py` — mapping, role/scope, duplicate, concurrency, rollback and provenance tests.
- `backend/cases/court_import/test_ecourtsindia_browser.py` — real local browser/API flows for all three roles.
- `backend/cases/court_import/test_refresh_browser.py` — supply the imported title to the calendar browser assertion.

Frontend:

- `frontend/components/platform/ImportedCaseEditDialog.tsx` — responsive, keyboard-accessible dialog.
- `frontend/components/platform/CaseWorkspace.tsx` — imported-only dialog integration.
- `frontend/components/platform/CourtImportSourceDetails.tsx` — visible mapping review notices.
- `frontend/lib/api.ts` — centralized options URL.
- `frontend/tests/ecourtsindia.live.cjs` — import/edit/refresh and mobile checks.
- `frontend/tests/ecourts-refresh.live.cjs` — calendar assertion uses the actual imported title.
- `docs/screenshots/imported-case-edit/` — synthetic-data screenshots for three roles and mobile.

Other uncommitted project changes predate this milestone and were preserved.

## Database

**No new migration or model field is required for this milestone.** The pre-existing nullable-client migration `backend/cases/migrations/0026_imported_case_optional_client.py` is still required by the earlier import workflow. It is currently an untracked working-tree file and must be included with the earlier Phase 6 files before any future deployment. No production migrations were run.

## Validation

From `backend`:

```sh
ANTLEGAL_COURT_E2E=1 venv/bin/python -m cases.court_import.run_postgres_tests
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations --check --dry-run --settings=myproject.settings_test
```

From `frontend`:

```sh
node --test lib/ecourts-import.test.cjs
./node_modules/.bin/tsc --noEmit --incremental false
```

The PostgreSQL runner creates and removes an isolated database. Tests disable the real provider or mock its HTTP responses using the existing sanitized fixture. Browser tests use the actual running Next.js UI and Django test HTTP server. Each provider browser workflow verifies exactly two mocked provider requests: initial import and explicit refresh; editing adds none. Manual pasted capture, duplicate CNR prevention, manual creation, date-only calendar synchronization and existing refresh tests are included in the focused court-import suite.

Final results: **161/161 focused backend tests passed** on PostgreSQL, including the three role-specific provider browser workflows and the manual refresh/calendar browser workflow. The Advocate browser workflow also checked a 390-pixel viewport for horizontal overflow. **19/19 frontend tests passed**. TypeScript passed without errors. Django checks reported no issues; migration detection reported no changes. `git diff --check` passed.

A calendar browser assertion initially expected the former number-only case title. It was updated to read the actual imported title; all final runs pass.

Screenshots use synthetic data:

- [Firm Owner dialog](screenshots/imported-case-edit/super_admin-edit.png)
- [Admin dialog](screenshots/imported-case-edit/admin-edit.png)
- [Advocate dialog](screenshots/imported-case-edit/advocate-edit.png)
- [Mobile dialog](screenshots/imported-case-edit/advocate-mobile-edit.png)

## Manual review steps

1. Sign in as an Advocate, Admin or Firm Owner. Open Cases → Import from eCourts.
2. Retrieve and review a permitted record, then import without entering assignment details. Check Imported Cases.
3. Open the case and click Edit Case. Select the actual source party. Verify the client-link/create message and available opposing counsel.
4. For staff, select an eligible advocate and check the branch choices. For an Advocate, verify self-assignment is locked. Review the optional paralegal/reference/notes and save.
5. Confirm the same Case has the new representation/client/assignments, source data remains intact, and Client Management contains the minimal profile.
6. Reopen Edit Case and save again: no extra client should appear. Cancel after changing a party: nothing should be saved.
7. Explicitly refresh the case and review its changes; original provenance, manual notes, documents and assignments should remain preserved.

## Remaining limits

- `UserFirmRole` currently permits one branch per user per firm. True multiple assigned branches need a separate membership-model change; none is invented here. An unassigned advocate can still have multiple permitted branch choices for a firm owner.
- Existing Case team assignment supports one paralegal, retained here.
- Name-only source records cannot reliably identify two different people with identical names. Ambiguity is surfaced instead of silently merging clients.
- Party names that cannot fit the existing two 100-character client name fields are rejected for review, never silently truncated. Their complete source data is preserved.
- Court stages without exact internal equivalents remain visible as source data with review notices. There is no invented taxonomy mapping or backfill of older Case rows.
- Browser checks use local Chromium and mocked provider data, not a billed live import or production server.
