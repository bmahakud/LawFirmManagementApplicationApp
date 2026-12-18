# AntLegal eCourts — Phase 4: Case persistence

Implemented and verified locally on **18 December 2026**. Not deployed to production. No paid provider requests, real court lookups, or new dependencies were used.

This phase builds on the analysis and Phase 2/3 reports. The accepted preview can now create an actual `Case` through the existing creation policy. Historical hearings and automatic calendar synchronization remain deferred to Phase 5. The existing manual Add Case form remains available and unchanged.

## User workflow

1. Open Cases as a super admin, firm admin or advocate and select **Import from eCourts** beside Create Case.
2. Search using either existing CNR or composite case-number workflow. Capture a permitted pasted record or a configured provider candidate through the existing APIs.
3. Review the accepted preview and its warnings. Select an existing client and representing party, and optionally an authorized advocate, paralegal, branch and independent internal reference.
4. Explicitly acknowledge review. **Import Case** becomes enabled only when the preview has an accepted version, no conflicts or rejected replacement, a valid CNR, known registration lifecycle evidence, and valid selections. Duplicate and expired sessions cannot be imported.
5. Confirm creates the case atomically and redirects to the case details page in the current authorized portal. Its overview contains an expanded source-information section with complete captured parties, identifiers, court details and date-only hearing information.

Changing selections or replacing a preview clears review acknowledgment. Rejected replacement text remains clearly separated from the previous accepted preview and blocks import until resolved. A timeout or retryable response freezes the exact confirmation payload; **Retry import** resends that payload. A successful response lost in transit therefore cannot create another case. Permission loss clears the displayed preview. Cancellation cannot undo an already confirmed case.

## API contract

Existing search, capture, preview and cancel URLs remain under `/api/cases/court-imports/`. Their session envelope now includes `persistence_enabled: true`, `preview_version`, `captured_at` and `confirmation_blockers`. Every accepted capture receives a new UUID version; rejected captures preserve the last accepted version.

| Method | Endpoint | Purpose |
| --- | --- | --- |
| GET | `/api/cases/court-imports/selections/` | Authorized existing clients, advocates, paralegals and branches, with branch/advocate lock indicators and default advocate. |
| GET | `/api/cases/court-imports/selections/?branch_id=<uuid>` | Super admin choices filtered to an active branch in the current firm. Other roles remain bound to their own context. |
| POST | `/api/cases/court-imports/{id}/confirm/` | Versioned, reviewed, idempotent confirmation. |

Example request — dummy selection IDs, synthetic source record:

```json
{
  "preview_version": "00000000-0000-4000-8000-000000000041",
  "reviewed": true,
  "client_id": "00000000-0000-4000-8000-000000000031",
  "representing": "petitioner",
  "assigned_advocate_id": "00000000-0000-4000-8000-000000000011",
  "assigned_paralegal_id": null,
  "branch_id": null,
  "internal_reference": ""
}
```

New confirmation returns HTTP 201:

```json
{
  "state": "confirmed",
  "case_id": "00000000-0000-4000-8000-000000000021",
  "replayed": false,
  "detail_path": "/advocate/cases/00000000-0000-4000-8000-000000000021"
}
```

An identical normalized request returns HTTP 200 with the same case and `replayed: true`, including after preview expiry. A changed request against a confirmed receipt returns 409. An inaccessible/deleted/reassigned case is not disclosed by replay. The frontend builds the destination from its trusted portal and returned case ID.

Validation errors return 400; unauthorized roles/context return 401/403 or scoped 404; expired unconfirmed sessions return 410; duplicate CNR or stale preview versions return 409. Lock contention/database operational failures return a sanitized 503 `confirmation_retryable`, permitting an identical retry. Arbitrary court fields, tenant overrides and unsupported request keys are rejected.

All frontend URLs remain centralized in `frontend/lib/api.ts`. Provider configuration is unchanged and never sent to the browser.

## Authorization and transactional boundary

Confirmation reloads and locks the current actor, firm, active membership and session, then repeats the actual import permission and subscription checks. It validates session ownership, tenant and branch context, accepted preview/version, expiry and every selected object. Expiry is checked again after selection locks and before committing the created graph.

| Actor | Assignment scope |
| --- | --- |
| Firm super admin | Current firm; may choose an active branch or leave the case without a branch. Branch-specific choices are filtered accordingly. |
| Firm admin | Current firm and own membership branch, including an unassigned branch context. Cannot select another branch. |
| Firm advocate | Self as advocate; assigned clients and linked paralegals in the authorized branch context. |
| Solo advocate | Self, own assigned solo clients and actively linked solo paralegals; no firm branch. |
| Platform owner, partner manager, client, paralegal | Cannot use the import actions. No platform-owner override. |

Selected users must be active and have appropriate active firm membership. Scope is rechecked while selected rows/memberships are locked. Dropdowns and confirmation share one selection policy. Selecting a solo paralegal permits case viewing only while both the explicit case assignment and active advocate/paralegal link exist; revoking the link removes access. It does not grant import privileges.

`cases/creation.py` extracts the previous `CaseViewSet.perform_create` policy for shared use: firm/solo ownership, branch override, advocate validation, existing client auto-assignment behavior and case activity. The import uses `CaseSerializer` plus server-controlled import metadata, rather than an independent unsafe `Case.objects.create` path.

One atomic transaction covers Case, identity reservation, provenance, activity, client assignment and session receipt. A failure, including expiry during creation, rolls them all back. PostgreSQL uses a consistent firm/actor/session lock order, non-key row locks where appropriate for foreign-key concurrency, and a five-second transaction-local lock timeout.

## Field mapping and lifecycle

| Captured field | Persisted representation |
| --- | --- |
| Normalized CNR | `Case.cnr_number` and scoped `CaseCourtIdentity.cnr`. |
| Case type, serial and year | `case_type`, `case_no`, `case_year`; complete official composite in `case_number` / registered number. Serial leading zeros remain strings. |
| Explicit registration number | `registration_number`, independently of the official composite and internal reference. |
| Filing number/date | New nullable `court_filing_number`; existing `filing_date`. |
| Registration date | New nullable `court_registration_date`. |
| Diary number | Existing `unregistered_no` when actually supplied. |
| Internal advocate reference | Only the user's optional `advocate_ref_no`; never copied from an official number. |
| Petitioner/respondent | Existing display summaries, bounded to field length; complete arrays in source provenance. |
| Court and judges | Existing `court_name`, `judge_name`; complete bench/judges and source fields in provenance. No invented court IDs or codes. |
| Court status/stage | Recognized statuses map to existing statuses; source status and stage always preserved. Unknown source status leaves the existing internal `created` default. Internal workflow stage is not inferred from arbitrary court text. |
| Previous/next hearing dates | New nullable `court_previous_hearing_date`, `court_next_hearing_date` DateFields. Listing date stays separate in the snapshot. |
| Counsel, acts, sections and other accepted court fields | Complete normalized snapshot, exposed read-only in `court_import_details`. |

An official type/serial/year combination or explicit registration number establishes `registered` lifecycle. A supplied diary number alone establishes `checking`. A preview without either registration or diary evidence is blocked from confirmation, even if it has a CNR. Missing types, dates, years, diary values and internal references are not invented. Existing manually created cases retain their previous lifecycle behavior.

The server-controlled `court_imported` flag prevents the legacy Case lifecycle from fabricating import values or aliasing official identifiers into internal references. Imported-case edit views preserve those separations and unknown values. These guards are conditional on imported cases; manual-case lifecycle and existing calendar behavior have regression coverage.

No imported date is converted to a fabricated midnight/today time. The legacy `next_hearing_date` DateTimeField stays null for a source-only date, so the existing automatic calendar signal does not create an event. Case details and listing show the date-only fallback explicitly as a court date. No historical Hearing rows are created.

## Duplicate safety and migrations

### Inspection before constraints

A read-only local development PostgreSQL audit ran before migrations and again afterward. Only aggregate counts were emitted:

| Metric | Before | After |
| --- | --- | --- |
| Valid scoped CNR rows | 0 | 0 |
| Duplicate valid scoped groups | 0 | 0 |
| Rows in such groups | 0 | 0 |
| Invalid existing CNR rows | 10 | 10 |
| Unscoped CNR rows | 0 | 0 |

The ten malformed legacy values remain unchanged and require explicit review. No private case records were printed and no existing cases were merged or deleted. `manage.py audit_court_cnrs` provides repeatable count-only inspection.

### Schema

| Migration | Changes |
| --- | --- |
| `cases/0022_court_import_confirmation.py` | Adds Case import/date fields; session version, capture time, confirmation receipt/state; `CaseCourtIdentity` and `CaseCourtProvenance`. |
| `cases/0023_court_identity_backfill_and_guard.py` | Backfills valid historical scoped identities and installs PostgreSQL canonicalization/identity triggers. |

Both migration files are present and tracked in Git. Both were applied only to the verified local development PostgreSQL database, after checking that the plan contained only these two migrations. No production database was migrated. `makemigrations --check --dry-run` reports no drift.

The identity registry has exactly one firm or solo owner, a canonical ASCII CNR, and partial unique constraints on `(firm, CNR)` / `(solo owner, CNR)`. An owned reservation points one-to-one to a Case. Historical duplicate groups are represented by a blocked reservation with `legacy_conflict_count`, retaining every Case untouched. They reject new imports until explicit reconciliation; unrelated edits on those existing cases remain possible.

Canonicalization uppercases and removes allowed ASCII whitespace/hyphens; exactly 16 ASCII alphanumeric characters are required. The registry therefore also detects differently formatted valid manual-case CNRs. The Case save path atomically claims identities, releasing its own old reservation on identity changes/deletion. It uses persisted fields for partial updates.

On PostgreSQL, an AFTER INSERT / identity-column UPDATE trigger also protects bulk inserts and raw SQL writes. A competing or blocked reservation raises a unique-constraint error; the whole transaction rolls back. Existing unchanged historical duplicate identities are exempt from re-claim during unrelated updates. The data migration locks the Case table during backfill to prevent concurrent legacy writes from bypassing the audit/constraint transition. Plan production execution separately around that lock and normal backup procedures.

SQLite test mode has ORM identity protection but not the PostgreSQL raw/bulk trigger. PostgreSQL concurrency tests explicitly verify the production database behavior.

## Provenance and legacy actions

`CaseCourtProvenance` stores the importing user, capture/import timestamps, accepted preview UUID, source mode/information and complete accepted normalized court fields. It preserves all captured parties/counsel rather than relying on bounded display summaries. This is the structured accepted snapshot, **not a byte-for-byte archive of pasted text**; earlier capture privacy behavior remains in effect. Unavailable source URLs remain null.

After success, the session retains a minimal receipt (case pointer, version, timestamp and normalized-payload fingerprint). Its preview/criteria are cleared because the Case provenance owns the source snapshot. Expired-session cleanup excludes confirmed receipts so idempotency remains durable; deleting a case removes its provenance and does not leave a duplicate permanent party snapshot in the session.

The six legacy CaseViewSet eCourts actions (`import_from_ecourts`, party/advocate/filing-number searches, cause list and `sync_with_ecourts`) now return HTTP 410 without calling the old service. They cannot create unvalidated cases or mutate them through an alternate import/sync path. This intentionally retires those unsafe actions in favor of reviewed sessions; provider credential configuration is untouched.

## Changed files for this phase

This list describes Phase 4 changes; the workspace contains other pre-existing application changes.

**Backend:**

- `backend/cases/creation.py` — shared existing creation policy.
- `backend/cases/models.py`, `serializers.py`, `views.py` — imported lifecycle, scoped identity saves, read-only source fields, scoped solo paralegal visibility and retired legacy actions.
- `backend/cases/court_import/models.py`, `serializers.py`, `views.py` — session/schema/confirm contracts.
- `backend/cases/court_import/confirmation.py`, `identity.py`, `selections.py` — transactional persistence, canonical identity and authorized assignment policy.
- `backend/cases/migrations/0022_court_import_confirmation.py`, `0023_court_identity_backfill_and_guard.py`.
- `backend/cases/management/commands/audit_court_cnrs.py`, `purge_court_imports.py`.
- `backend/cases/court_import/test_confirmation.py`, `test_identity_migration.py`, `test_api.py` — regressions and real PostgreSQL concurrency coverage.
- `backend/cases/court_import/run_postgres_tests.py`, `run_offline_suite.py` — isolated database runner and inspected offline regression runner.

**Frontend:**

- `frontend/lib/api.ts`, `ecourts-import.ts`, `ecourts-import.test.cjs` — centralized endpoints, typed contracts and client tests.
- `frontend/components/platform/ECourtsImportAssignments.tsx`, `ECourtsImportWizard.tsx`, `ECourtsImportLauncher.tsx` — scoped selections, reviewed confirmation, retry and redirect.
- `frontend/components/platform/CourtImportSourceDetails.tsx`, `CaseWorkspace.tsx`, `CaseEditWorkspace.tsx`, `page-templates.tsx` — source disclosure, import-aware editing, date-only viewing and listing.
- `frontend/tests/ecourts-import.browser.cjs` — offline browser regressions/screenshots.
- `docs/ANTLEGAL_ECOURTS_PHASE4.md`, `docs/screenshots/ecourts-phase4/*.png` — report and artifacts.

## Verification

Commands run from `backend/`:

```sh
venv/bin/python manage.py test cases.court_import --settings=myproject.settings_test --verbosity 1
venv/bin/python -m cases.court_import.run_postgres_tests
venv/bin/python -m cases.court_import.run_offline_suite
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations cases --check --dry-run --settings=myproject.settings_test
venv/bin/python manage.py audit_court_cnrs
git ls-files cases/migrations/0022* cases/migrations/0023*
```

Commands run from `frontend/`:

```sh
node --test lib/*.test.cjs
./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/eslint components/platform/ECourtsImportAssignments.tsx components/platform/ECourtsImportWizard.tsx components/platform/ECourtsImportLauncher.tsx components/platform/CourtImportSourceDetails.tsx lib/ecourts-import.ts
node tests/ecourts-import.browser.cjs
```

| Check | Result |
| --- | --- |
| Full focused import suite on PostgreSQL | **103 passed**, including four actual database concurrency/bulk-write scenarios. |
| Frontend Node regressions | **19 passed**. |
| Browser regressions | **22 scenarios passed**, using the running local Next server with all API requests mocked. |
| TypeScript and targeted ESLint | Passed. |
| Django system checks | No issues. |
| Migration drift | No changes detected. |
| Full inspected offline backend regression | **183 passed, 4 skipped, 10 failed, 14 errors**. |

The PostgreSQL runner creates and destroys a uniquely named isolated test database. It never runs tests against development case records. The full offline runner blocks network connections and deliberately excludes inspected legacy top-level scripts that make live requests. Its four skips are PostgreSQL-only checks under the SQLite test settings; the separate PostgreSQL run executes them.

The broad suite retains the failure groups documented in Phase 3: one missing `xhtml2pdf` collection dependency, thirteen obsolete `CustomUser.client_profile` fixture errors, seven document URL/method expectation failures, one subscription-message assertion, one advocate document-visibility expectation and one unmarked pytest database-access failure. These are not reported as passing, and unrelated modules/dependencies were not modified to mask them.

Import coverage includes both supplied CNR fixtures, composite search with leading zeros, official/internal number separation, missing registration evidence, complete long party lists, date-only preservation/no calendar writes, manual creation, cross-firm isolation, branch/role/client/assignment restrictions, changed membership, stale versions, expiry, replay after expiry, changed-payload rejection, inaccessible replay, cancellation, legacy-action retirement, cleanup receipts, provenance failure rollback, expiry-during-create rollback, identity changes/partial saves and historical duplicate migration without data loss.

The four PostgreSQL scenarios verify: simultaneous same-session confirmations produce one 201 and one 200; separate sessions for one scoped CNR produce one 201 and one 409; manual creation versus import produces one success and one conflict; bulk insert cannot bypass the identity trigger.

## Screenshots

All screenshots use conspicuously **synthetic, offline test data**. They are UI verification artifacts, not evidence of live court retrieval or actual development-case imports. Both `ODHC010611802025` / `WA/1502/2025` and `ODHC010434472025` / `WP(C)/17826/2025` are fixture identifiers only; party/history values are synthetic. No genuine permitted redacted record was available for this work.

![Import action beside Create Case](screenshots/ecourts-phase4/00-cases-actions.png)

![Reviewed preview with authorized selections and enabled Import Case](screenshots/ecourts-phase4/07-reviewed-confirmation.png)

![Case details with preserved source and date-only hearing](screenshots/ecourts-phase4/08-imported-case-source.png)

![Safe retry retains the exact confirmation request](screenshots/ecourts-phase4/09-safe-confirmation-retry.png)

Additional desktop/mobile, provider-candidate, rejected replacement and search screenshots are in the same directory (`01`–`06`).

## Remaining limitations and next phase

- No provider purchase, trial activation, credential-compatibility assumption or paid/live API request was made. Availability and pricing remain the provider-dependent findings from earlier reports. Manual capture remains the free fallback, subject to user permission and manual CAPTCHA completion on the official site.
- Real redacted High Court record formats and a live provider response remain untested; synthetic fixtures must not be treated as verified judicial facts.
- Confirmation currently requires a valid captured CNR and identifiable registration/diary lifecycle. Records without these remain preview-only rather than receiving guessed identifiers.
- Malformed legacy CNRs require human correction. Blocked historical duplicate groups require explicit reconciliation; there is no automatic merge or cleanup UI.
- Provenance is a structured snapshot, not a raw-document archive or independent verification of pasted contents. Provider source URL is unknown unless a future approved contract supplies it.
- Hearing-history rows, orders/judgment downloads, source refresh/conflict resolution and automatic calendar synchronization remain Phase 5 work. The stored source snapshot and date-only fields provide a foundation without creating events now.
- Production migration timing, production authorization smoke tests and an approved real-provider end-to-end test remain separate operational work. Nothing was deployed to production.
