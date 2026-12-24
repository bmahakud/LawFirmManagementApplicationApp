# Phase 6 — eCourtsIndia Partner API

Implemented locally on 22 December 2026.

## Implemented behavior

- The existing provider interface now supports `ECourtsIndiaProvider`. An enabled adapter uses `GET {ECOURTSINDIA_BASE_URL}/case/{normalized_cnr}` with a backend-only Bearer token.
- CNR search performs one upstream lookup. Its normalized record is retained privately in the existing import session. Candidate capture, preview and confirmation reuse that record and make no additional provider requests. A new user-triggered refresh search performs a new lookup.
- Existing search, capture, preview, confirmation, cancellation and refresh endpoints are reused. Explicit reviewed confirmation, duplicate reservations, permissions, subscription checks and tenant isolation continue to apply. Client and team details can be assigned after import.
- Official case identifiers come from `registrationNumber`, retaining leading zeros. Display type prefers `caseTypeRaw`. The provider's internal `caseNumber` is retained only in source metadata.
- All petitioners, respondents, counsel, judges and source court fields are preserved. Hearing history, judgment/interim-order metadata, provisions, filed documents and interlocutory applications are retained in the source snapshot. Available history, orders, document metadata and applications appear in the existing preview/source sections.
- Unsupported or missing dates remain empty with a warning. Listing dates never substitute for hearing dates.
- Disposed/closed source records and past next-hearing dates create no upcoming managed calendar event. An existing, untouched import-managed event is removed when the case closes. User-edited entries and manual timed hearings retain their existing protection. Historical source dates remain available in provenance.
- Case lists and details suppress disposed or past provider dates from upcoming-hearing displays, including when an internal status was manually preserved.
- Authentication failure, denied access, insufficient credits, missing case, rate limiting, timeout, invalid JSON, mismatched CNR, oversized response and redirects have safe failure handling. Provider failures retain pasted-record fallback. Responses and errors never include the token or upstream headers.
- Requests use explicit timeouts, a two-megabyte response limit and no automatic retries or redirects. No scheduler, judgment PDF downloader or cause-list integration was added.

The provider endpoint, Bearer authentication and error categories were checked against the [eCourtsIndia documentation](https://ecourtsindia.com/api/docs). Provider Case Detail requests consume account credits. AntLegal's Refresh action reads Case Detail again, it does not submit an upstream recrawl request.

## Environment configuration

Set these in the ignored backend `.env` file.

```dotenv
ECOURTSINDIA_API_KEY=your_private_api_token
ECOURTSINDIA_BASE_URL=https://webapi.ecourtsindia.com/api/partner
ECOURTSINDIA_ENABLED=True
```

The local environment and committed example currently have an empty key and `ECOURTSINDIA_ENABLED=False`. This prevents unintended charges. No private key was supplied or printed during implementation.

With the default manual provider setting, enabling eCourtsIndia selects the new adapter automatically. An explicit custom `COURT_IMPORT_PROVIDER` continues to select that custom adapter. The explicit path for this adapter is `cases.court_import.ecourtsindia.ECourtsIndiaProvider`. Existing access/no-charge gates for other live adapters are preserved.

No database migration or frontend credential is required.

## Fixture and verification

The supplied `~/ecourts_case.json` was inspected for its actual schema. A sanitized derivative is stored at `backend/cases/court_import/fixtures/ecourtsindia_case.sanitized.json`. Party/counsel/judge names, narrative text and document URLs are replaced with synthetic values. Its wrapper identifies it as test material. Application logic contains no fixture case results.

Commands run from `backend/`

```sh
ANTLEGAL_COURT_E2E=1 venv/bin/python -m cases.court_import.run_postgres_tests
venv/bin/python manage.py check
```

Commands run from `frontend/`

```sh
./node_modules/.bin/tsc --noEmit --incremental false
node --test lib/ecourts-import.test.cjs
```

Results

- 136 focused backend tests passed, including the existing manual-capture browser workflow and a new provider import/refresh browser workflow.
- Browser tests used the actual local Next.js application, Django LiveServer and a disposable PostgreSQL database. Only the upstream provider HTTP response was mocked. Tests asserted two upstream calls for one import search and one refresh search, with no capture/confirmation lookup.
- 18 frontend tests passed. TypeScript and Django checks passed.
- No live provider request was made and no API credits were spent.
- Initial browser failures came from request-count assertions including unrelated search routes, old disposed-case calendar expectations, and an in-flight request during browser teardown. These were corrected and the final run passed.

## One manual live import test

1. Privately supply the real API key and set the URL and enabled flag above. Restart the local Django process.
2. Sign in through an authorized Advocate, Firm Admin or Super Admin context.
3. Open Cases, choose **Import from eCourts**, and leave the source as **Search connected provider**.
4. Enter a permitted CNR absent from that firm's or solo advocate's case register. Click **Find case** once. This makes one potentially chargeable provider request.
5. A single CNR match opens its preview automatically. Verify the registration number, raw display type, complete parties and available metadata.
6. Check the review confirmation and choose **Import case**. The case appears in **Imported Cases** without requiring a client or team selection. Open it and use **Edit Case** to assign those details later.
7. Verify the case details and source metadata. For the supplied disposed record, confirm that no upcoming hearing or calendar event was introduced.
8. Restore `ECOURTSINDIA_ENABLED=False` after evaluation if further provider requests should be disabled.

A later click on **Refresh from eCourts → Find case** is another provider lookup and may consume additional credits.

## Relevant changed files

Backend

- `myproject/settings.py` and `.env.example`
- `cases/court_import/ecourtsindia.py`
- `cases/court_import/providers.py`, `serializers.py`, `views.py`, `refresh.py`
- `cases/court_import/test_ecourtsindia.py`, `test_ecourtsindia_browser.py`
- `cases/court_import/test_refresh.py`, `test_refresh_browser.py`
- `cases/court_import/fixtures/ecourtsindia_case.sanitized.json`

Frontend

- `lib/ecourts-import.ts`, `lib/ecourts-import.test.cjs`
- `components/platform/ECourtsImportWizard.tsx`, `CourtImportSourceDetails.tsx`
- `components/platform/CaseWorkspace.tsx`, `page-templates.tsx`
- `tests/ecourtsindia.live.cjs`, `tests/ecourts-refresh.live.cjs`

## Limits

Live credentials, account credits and live import behavior remain for the single manual test. Case-number search retains manual capture fallback because this milestone implements the supplied CNR endpoint. Missing upstream information remains empty. Full provider data remains in provenance even when display fields have narrower existing model limits.

No production deployment was performed.

## Import-first follow-up

Migration `0026_imported_case_optional_client` allows an imported case to have no client. A database constraint and the manual-create serializer continue requiring a client for manually created cases. No placeholder client is created. Case ownership, active firm/branch scope and advocate defaults are still supplied by the server. Optional client/team edits are checked against authorized choices.

The follow-up workflow automatically captures a single CNR result, presents its read-only preview, confirms with only `preview_version` and `reviewed`, and redirects to `?category=imported`. Edit Case then exposes scoped optional assignments. The local development migration was applied with a loopback PostgreSQL/DEBUG guard. Production requires applying migration 0026 during deployment.

Follow-up verification passed with 138 focused backend tests including both real local browser workflows, 19 frontend tests, TypeScript, Django system checks and migration drift checks. All provider HTTP remained mocked during testing.
