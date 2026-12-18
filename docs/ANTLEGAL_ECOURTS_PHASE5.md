# Minimal eCourts refresh — Phase 5

Implemented and tested locally on 18 December 2026. No production deployment, paid requests, package installations or live court lookups.

## Behavior

- Imported case details now show **Refresh from eCourts** to an authorized super admin, firm admin or advocate. The existing import wizard, provider boundary, parser, capture attestation, preview and cancellation are reused.
- Refresh search is bound to the existing case and its CNR. Before applying, a table shows current and incoming status, judges and previous/next hearing dates. Explicit review is required.
- Only these four court fields can change. Missing values retain existing values. Court fields changed manually since the last applied source value are identified as **Keep manual value**. All other manual fields, official identifiers, documents, clients and team/branch assignments remain untouched.
- The original import snapshot stays intact. The latest accepted refresh, capture time, applied-field baseline and calendar result are stored separately. A case/source change since search or a replaced preview requires a new review/session. Exact successful-request retries are idempotent, including after the session's preview expiry, with access rechecked.
- Clearly labelled `Hearing History:` and `Order Metadata:` / `Orders:` lists are displayed as supplied text in preview/source details. Unavailable metadata stays empty. These are metadata from the latest record, not invented historical Hearing rows, downloaded orders or independently verified court facts. The original import snapshot also remains stored; this small phase does not add a full revision-history archive.

## API and schema

Use `POST /api/cases/court-imports/search/` with the existing CNR/source fields plus `refresh_case_id`. A refresh target must be an imported case visible through the actual CaseViewSet scope; admins are also limited to their membership branch, including the unassigned context.

Capture, preview and cancel use the existing session endpoints. A captured refresh envelope adds `refresh.changes`, `refresh.case_changed` and a calendar explanation. The existing case is not treated as a duplicate import.

Apply using:

```http
POST /api/cases/court-imports/{id}/apply-refresh/
Content-Type: application/json
```

```json
{"preview_version":"00000000-0000-4000-8000-000000000041","reviewed":true}
```

HTTP 200 returns `case_id`, `replayed` and `calendar_note`. Stale case/preview or a wrong confirmation action returns 409; expired unconfirmed sessions return 410. Authentication, current user/role, membership, tenant, branch, subscription and case visibility are revalidated inside the transaction. The import-confirm action cannot apply a refresh, and apply-refresh cannot create a case from an ordinary import session.

Migration `backend/cases/migrations/0024_court_refresh.py` adds a refresh target to sessions and latest-source/refresh metadata plus an optional one-to-one calendar-event link to provenance. It was applied to isolated test databases and to the verified local development PostgreSQL database only. The local apply checked DEBUG, loopback host and an exact plan containing only this migration. No existing case data was imported or refreshed outside the disposable test database.

## Calendar safety

One provenance-linked event is created or updated for the next known court date. It is explicitly **all day · time not provided**, with no guessed appointment duration or reminder. UTC day boundaries encode the all-day date in the existing mandatory datetime columns; they are not represented as hearing times. The Case's manual `next_hearing_date` datetime is not changed. No historical Hearing records are created.

Manual timed hearings, existing manual hearing calendar entries for that date and user-edited linked entries are preserved. The API returns the reason when automatic synchronization is skipped. Row locks, atomic case/source/event updates and idempotent receipts prevent repeated or simultaneous refreshes from adding duplicate managed events. Missing next dates do not erase the last known date or imply cancellation.

Calendar mapping and details/edit views respect all-day dates, including month boundaries and browsers outside India. Existing timed-event behavior remains intact.

## Focused verification

From `backend/`:

```sh
ANTLEGAL_COURT_E2E=1 venv/bin/python -m cases.court_import.run_postgres_tests
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations cases --check --dry-run --settings=myproject.settings_test
```

From `frontend/`:

```sh
./node_modules/.bin/tsc --noEmit --incremental false
TZ=America/Los_Angeles node --test lib/ecourts-import.test.cjs
./node_modules/.bin/eslint components/platform/ECourtsImportWizard.tsx components/platform/ECourtsImportLauncher.tsx components/platform/CourtImportSourceDetails.tsx lib/ecourts-import.ts lib/calendar-utils.ts
```

Results: **122 focused PostgreSQL tests passed** (103 previous import tests, 16 refresh API regressions, two concurrent refresh tests and one real browser integration). **16 frontend tests passed**; TypeScript, targeted lint, Django checks and migration drift checks passed. The unrelated repository regression suite was not repeated.

The browser test uses the actual running Next.js frontend at localhost:3000 and Django LiveServer with a newly created/destroyed PostgreSQL test database. API traffic is forwarded to the real test server, not mocked. Synthetic test credentials are passed privately through stdin, and all external browser requests are blocked. The manual provider is forced and live/paid access disabled. It verifies capture, reviewed diff, apply, case reload, preserved manual notes/assignments, hearing/order metadata, idempotent replay, calendar listing/details and no browser runtime errors.

New integration failures fixed during verification included PostgreSQL's inability to lock a DISTINCT advocate-visibility query directly (now a scoped subquery plus locked-row access recheck), and all-day dates at UTC calendar month boundaries. No unrelated failures were hidden or dependencies installed.

## Main files

- Backend: `cases/court_import/refresh.py`, `models.py`, `views.py`, `serializers.py`, `parser.py`, shared status mapping in `confirmation.py`, Case source serialization and migration `0024`.
- Frontend: existing `ECourtsImportWizard`, `ECourtsImportLauncher`, `CaseWorkspace`, `CourtImportSourceDetails`, centralized `lib/api.ts` / `ecourts-import.ts`, `calendar-utils.ts` and `EventDetailsModal`.
- Tests: `test_refresh.py`, `test_refresh_browser.py`, the existing migration test's latest-schema restoration, `ecourts-refresh.live.cjs` and `ecourts-import.test.cjs`.

## Manual testing

1. With the local development migration applied and Django/Next running, sign in as an authorized super admin, branch admin or assigned advocate. Open an imported case and click **Refresh from eCourts**.
2. Select pasted-record mode if a verified free provider is unavailable. Paste one permitted official record matching that case's CNR; complete any CAPTCHA yourself on the official site. Confirm permitted use and prepare the preview.
3. Inspect the before/after table, missing-field warnings and any manual-value preservation. Tick the review checkbox and choose **Apply changes**. Check status, judges, date-only dates, source metadata and unchanged notes/documents/assignments.
4. Open the calendar on the next hearing date. Check the single all-day entry and its **time not provided** details. Repeat the refresh: it must update/reuse that entry. A manual timed hearing or edited calendar entry should remain unchanged, with an explanation in source details.
5. Check that another firm's user, an out-of-branch admin, an unassigned advocate and a platform owner cannot refresh this case. Cancel a refresh and verify no case update occurred.

Screenshots use synthetic fixture records and a real isolated local API, not live court results:

![Reviewed changes](screenshots/ecourts-phase5/01-reviewed-changes.png)
![Refreshed case source](screenshots/ecourts-phase5/02-refreshed-source.png)
![Date-only calendar entry](screenshots/ecourts-phase5/03-calendar-date-only.png)
