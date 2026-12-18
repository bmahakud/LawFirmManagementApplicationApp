# AntLegal court import API — Phase 2

Reviewed and implemented 18 December 2026. This is a **preview-only** API. It never
creates or updates a Case, Hearing or CalendarEvent. Existing manual creation and
the old ECourtService import/sync actions are unchanged and are not used here.

## Implemented routes

All routes use the existing DRF TokenAuthentication. Requests and responses are
JSON. Import-specific responses use `Cache-Control: no-store`.

| Method | Route | Behavior |
| --- | --- | --- |
| POST | `/api/cases/court-imports/search/` | Validate CNR or court/bench/type/number/year; ask the configured provider for matches, or create a manual capture session. Returns 201 with session ID. |
| POST | `/api/cases/court-imports/{uuid}/capture/` | Accept permitted pasted plain text or an allowlisted provider candidate ID, parse and match against the session's expected identity; store an accepted structured preview only. Returns 200 or 422 with diagnostic conflicts. |
| GET | `/api/cases/court-imports/{uuid}/preview/` | Return current preview and recompute same-scope duplicate CNR detection; never create a case. A session awaiting capture returns `preview: null`. |
| POST | `/api/cases/court-imports/{uuid}/cancel/` | Idempotently cancel the session and erase its criteria/preview. Returns 200. Further preview/capture returns 410. |

There is no save/create-case endpoint, bulk import, provider sync or order download.
The collection root does not expose session listing, generic create, update or delete.

## Requests and example responses

These examples are **synthetic fixtures**, not live court lookup results. Public
case identifiers supplied for Phase 1 are used only in fixture/documentation inputs.
Use the actual UUID returned by search for later requests.

### CNR search

```json
{
  "method": "cnr",
  "cnr_number": "odhc-01 0611802025",
  "source_mode": "pasted_plain_text"
}
```

Illustrative 201 response (`expires_at` is generated 30 minutes after creation):

```json
{
  "schema_version": 1,
  "id": "00000000-0000-4000-8000-000000000001",
  "state": "awaiting_capture",
  "expires_at": "2026-12-18T12:30:00+00:00",
  "criteria": {
    "method": "cnr",
    "source_mode": "pasted_plain_text",
    "cnr_number": "ODHC010611802025"
  },
  "duplicate_cnr": false,
  "duplicate_check_complete": true,
  "preview": null,
  "persistence_enabled": false,
  "search": {"mode": "manual_capture_required", "candidates": []}
}
```

### Case-number search

```json
{
  "method": "case_number",
  "source_mode": "pasted_plain_text",
  "high_court": "High Court of Orissa",
  "bench": "Synthetic Bench A",
  "case_type": "WA",
  "case_number": "1502",
  "year": "2025"
}
```

Returns the same envelope with these criteria. No CNR exists yet, so
`duplicate_cnr` is null and `duplicate_check_complete` is false until capture
provides one. Court and bench are mandatory for this method. The captured court
and bench labels must match after whitespace/case normalization; absence or a
different court/bench rejects capture. Neither is a law-firm branch. There is no
verified judicial court/bench/type catalog yet; these are display labels, not
guessed upstream IDs. A future provider adapter must validate/map them itself.

Leading zeros are preserved: `case_number: "00007"` is valid; a numeric JSON value
is rejected. Year must also be a four-digit string. CNR accepts ASCII formatting
spaces/hyphens/case and normalizes to exactly 16 ASCII alphanumeric characters.
Mixed search methods, partial composite criteria, unsupported fields and invalid
identifiers return 400. Caller-supplied firm, owner or branch fields are rejected.

### Capture and preview

POST capture body (all names and dates below are synthetic):

```json
{
  "text": "CNR: ODHC010611802025\nCase Number: WA/1502/2025\nCourt: High Court of Orissa\nBench: Synthetic Bench A\nPetitioner: Synthetic Applicant\nRespondent: Synthetic Authority\nNext Hearing Date: 2027-01-20",
  "permitted_use_confirmed": true
}
```

Illustrative 200 response **excerpt**, also returned by GET preview (full parser
output includes counsel, filing/registration/diary fields, provisions, missing
fields, conflicts and warnings):

```json
{
  "schema_version": 1,
  "id": "00000000-0000-4000-8000-000000000001",
  "state": "preview_ready",
  "duplicate_cnr": false,
  "duplicate_check_complete": true,
  "persistence_enabled": false,
  "preview": {
    "accepted": true,
    "source_mode": "pasted_plain_text",
    "identifiers": {
      "cnr_number": "ODHC010611802025",
      "case_type": "WA",
      "case_number": "1502",
      "case_year": "2025"
    },
    "parties": {
      "petitioners": ["Synthetic Applicant"],
      "respondents": ["Synthetic Authority"]
    },
    "court": {
      "court_name": "High Court of Orissa",
      "bench": "Synthetic Bench A",
      "judges": null
    },
    "hearing_dates": {
      "previous_hearing_date": null,
      "next_hearing_date": "2027-01-20",
      "listing_date": null
    },
    "source_attestation": "user_confirmed_permitted_use"
  }
}
```

`permitted_use_confirmed` is a user attestation, not verification that the text is
official or that its factual contents are accurate. No genuine redacted record
with confirmed permission was available in the repository or supplied in this
phase. Both Phase 1 fixtures remain explicitly synthetic; no real party records
were harvested. Genuine samples can be supplied later through this capture API,
and sanitized, permission-confirmed samples should be added as regression fixtures
before expanding parser support.

Unknown fields remain null. Only clearly labelled fields are extracted. The Phase
1 limits remain: no PDF/HTML/OCR or full hearing-table parser, no guessing from
prose, no listing-to-next-hearing inference. Multiple cases, mismatches, conflicting
fields, ambiguous/invalid dates and malformed input are rejected. Paste size is
limited to 100,000 characters. Control/NUL and invalid Unicode input are rejected.
Raw paste is not persisted; only accepted parsed fields/warnings are stored.

Rejected capture returns 422, for example an excerpt:

```json
{
  "code": "capture_rejected",
  "preview": {
    "accepted": false,
    "conflicts": [{"code": "identifier_mismatch", "field": "cnr_number"}]
  }
}
```

An invalid recapture preserves any previous accepted preview; the rejected
diagnostic is returned only to the caller and not persisted. A caller should
display the capture error and explicitly review or replace the prior preview.

### Cancel

POST cancel with `{}` returns:

```json
{"id": "00000000-0000-4000-8000-000000000001", "state": "cancelled"}
```

GET preview after cancel returns 410 `{"code":"import_cancelled"}`. Expired
preview/capture returns 410 `{"code":"import_expired"}` and scrubs stored criteria
and preview. Nonexistent, malformed or inaccessible UUIDs return 404.

## Authorization, isolation and duplicate detection

- Allowed: active firm super admins, admins and advocates; solo advocates in solo
  context. Clients, paralegals, platform owners and partner managers are denied for
  this creation-preview workflow. A platform-wide operator needs a separately
  approved scoped workflow rather than an implicit cross-firm override.
- Firm users must have an active `UserFirmRole` matching their current firm and
  account role. Cross-firm branch memberships are rejected. Existing subscription
  restrictions apply. Unaffiliated admins/super admins cannot create sessions.
- Each session belongs to its creator and active firm. Admin/advocate sessions also
  bind to their current branch (including null). Switching firm/branch prevents
  reading the old context's session; another user in the same firm also gets 404.
  Server context determines these values, never request-body IDs.
- Duplicate CNR detection checks existing cases in the active firm, or only that
  advocate's solo cases. Legacy CNR separators/case are normalized consistently
  with the parser. No other firm's records, case IDs or titles are exposed.
- Detection is repeated on preview so later existing-case additions are reflected.
  `duplicate_cnr: true` flags a duplicate for review; it does not prevent viewing a
  preview. There is no insertion race because no case insertion is implemented.
  Future save requires transactional tenant-scoped uniqueness and conflict handling.
- Without an available CNR, duplicate detection is explicitly incomplete (`null`),
  rather than claiming a duplicate-free import.
- Per-user throttle defaults to 30 requests/minute across these actions. It uses
  Django's configured cache. Multiple production workers need a shared cache for
  consistent rate limiting; this is not a billing or concurrency guarantee.

## Provider boundary and compatibility investigation

Default adapter: `cases.court_import.providers.ManualCourtProvider`. It never makes
an external call or returns fabricated search matches. With this adapter, both
search methods create a validated session and return `manual_capture_required`.
Users perform permitted official searches themselves and paste one selected record.
No CAPTCHA automation or LexCRM service is used.

Server-side Django settings supported through `getattr` defaults (no secrets or
provider endpoint URLs are sent to the browser):

```python
COURT_IMPORT_PROVIDER = 'cases.court_import.providers.ManualCourtProvider'
COURT_IMPORT_RATE = '30/min'
# Defaults False. These are operational approvals, not automated entitlement checks.
COURT_IMPORT_PROVIDER_ACCESS_VERIFIED = False
COURT_IMPORT_PROVIDER_NO_CHARGE_VERIFIED = False
```

A future adapter implements `search(criteria)` and returns either
`{"mode":"manual_capture_required","candidates":[]}` or
`{"mode":"candidates","candidates":[{"id":"opaque-id","label":"display label","cnr_number":null}]}`.
Candidate output is allowlisted and limited to 50 entries. This phase exposes no
provider-specific frontend endpoints or payloads. The API also supports capture
with `{"candidate_id":"opaque-id","permitted_use_confirmed":true}` instead of
`text`. Candidate IDs must have been returned by that session's search; an unknown
ID is rejected before invoking the provider. Provider identity is pinned in private
session metadata; switching the configured provider invalidates candidate capture.
Private adapter metadata is omitted from responses.

The adapter implements `capture(criteria, candidate_id)` and returns
`{"text":"clearly labelled normalized record text"}`, constructed from its documented
response schema. This runs through the same parser, court/bench matching, duplicate
check and input bounds as pasted capture. A mismatched record returns 422. Capture
failures return sanitized 503 errors and still allow pasted fallback on that session.
Provider previews report `source_mode: "configured_provider"`; pasted previews use
`pasted_plain_text`. Both remain unverified pending human review. The synthetic
provider adapter used in tests demonstrates search and capture through this stable
frontend contract. No live commercial/official connector is bundled.

Unknown/custom adapters are treated as live unless explicitly declared otherwise.
Live adapters are blocked **before instantiation** unless both approval settings
are boolean True. No live adapter is bundled or enabled in this phase. This gate
cannot establish trial eligibility; an operator must obtain provider/account proof
first. Automatic key reuse or changing the legacy base URL is not performed.

Provider/configuration/response failures return 503 with a sanitized code and
`fallback: "pasted_plain_text"`. Resubmit search with
`source_mode: "pasted_plain_text"` to bypass an unavailable external adapter. Default
`source_mode: "provider"` uses the configured adapter, currently the manual adapter.

Compatibility investigation results:

| Check | Result |
| --- | --- |
| Legacy configuration present | `url_configured: true`, `key_configured: true`. eCourts URL/key values and provider request authentication data were omitted. |
| Provider lineage | The [Akshit.Me legacy page](https://eciapi.akshit.me/) names Kleopatra as the successor. The existing source points to a legacy Akshit-hosted deployment. This is not proof of credential migration. |
| High Court CNR contract | The [successor reference](https://e-courts-india-api.readme.io/reference/post_core-live-high-court-case) documents a CNR lookup and an authentication requirement. Similar purpose/payload does not prove that the old credential works with the successor tenant. |
| Trial/cost eligibility | The [legacy page](https://eciapi.akshit.me/) advertises a 30-request trial, non-commercial free use and request-based charging. Account eligibility, unused requests, current commercial rates and a zero-charge guarantee were not established. A trial is not an ongoing free commercial tier. |
| Court/bench/type search | No verified High Court case-number contract or judicial catalog was available. The documented CAT case-number method cannot be substituted for High Courts. Orissa-specific coverage/completeness of these records is not live-verified. |
| Live test | **Not run.** Missing: account/tenant migration confirmation, authorization for this credential, commercial-use/retention terms, remaining trial allowance and confirmation a test request cannot incur a charge. No credentials were sent to a successor host. |

The successor homepage could not be opened by the browsing tool. Accessible legacy
marketing and individual successor reference pages are documentary evidence only,
not service-health or entitlement verification. No provider support message was sent.

## Session storage and deployment

`CourtImportSession` is a new, separate table with UUID, owner, nullable firm/branch,
criteria JSON, nullable preview JSON, state, creation time and indexed expiry time.
Sessions last 30 minutes. Capture/cancel/expiry use a transaction and row lock.
Cases, hearings, calendars and manually entered data are never updated by this API.

Migration: `backend/cases/migrations/0021_court_import_session.py`. It creates only
the preview-session table and was applied successfully in isolated SQLite test
databases. A guarded development-database migration then verified that the only
pending step was this migration and applied that table alone. No older migrations
or court-data writes ran. Production deployment remains separate; review its plan
before migration since older pending steps may have their own effects.

Session access expires automatically; physical removal of unvisited expired rows
requires the provided cleanup command. Cancel immediately erases parsed contents.
For deployment, arrange periodic execution using existing server scheduling:

```sh
venv/bin/python manage.py purge_court_imports
```

This deletes only expired/cancelled preview sessions. No scheduler was installed
or enabled. PostgreSQL row-lock/concurrency behavior has not been integration-tested
against a live database in this phase; focused tests use SQLite.

## Verification commands and results

Commands below were run from `backend` using the existing virtual environment:

```sh
venv/bin/python manage.py test cases.court_import --settings=myproject.settings_test --verbosity 1
venv/bin/python -m cases.court_import.run_offline_suite
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations cases --check --dry-run --settings=myproject.settings_test
```

From `frontend`:

```sh
node --test lib/*.test.cjs
./node_modules/.bin/tsc --noEmit --incremental false
```

Focused results: **71 passed** (29 unchanged Phase 1 parser tests + 42 API tests).
Django development checks pass. Case migration drift check passes. Frontend's five
existing Node tests pass and TypeScript checks pass.

The broad runner selects project-app tests and inspected top-level regression
modules, uses isolated SQLite settings and blocks socket connections. Detailed
test output is captured in a private temporary log. Legacy top-level HTTP probes
(`test_ecourts_api.py`, `test_health.py`, `test_login_with_expired_subscription.py`,
`test_subscription_error.py`) were inspected and excluded because they perform live
requests rather than isolated offline tests. The external provider trial/cost gate
also remains unverified. No live test is reported as passing.

The broader suite is **not green**: **155 passed, 10 failed, 14 errors** (178
collected test items plus one collection error). No unrelated modules were patched
to hide those failures. Initial
new API test failures in strict serializer error shape, malformed UUID routing and
test expectations were fixed; the final focused suite has no failures.

Broader-suite failures and errors in unchanged modules:

| Area | Observed issue |
| --- | --- |
| `documents/test_filing_pack.py` | Collection error: the existing environment lacks `xhtml2pdf`. No package was installed. |
| `cases/test_service_tracking.py` | 13 setup errors: fixtures reference the removed/nonexistent `CustomUser.client_profile` attribute. |
| `cases/tests.py::CaseManagementTests::test_subscription_suspension_blocks_access` | Assertion expects the word `subscription`; current suspension message does not include it. |
| `documents/test_document_api.py` | Seven failures: old document URL/method expectations yield 404/405, and a document-path segment is treated as a UUID in one request. |
| `test_advocate_endpoints.py::AdvocateClientDocumentTest::test_advocate_cannot_see_other_advocate_client_documents` | Response is 200 where the existing test expects 404. |
| `test_document_visibility.py::test_document_visibility` | Test accesses the database without a pytest database mark/fixture. |

These results are distinct from provider verification: live credential
compatibility and trial eligibility were not tested. A broad first run stopped
on the missing-package collection error; the final runner uses
`--continue-on-collection-errors` so the remaining tests also execute.

One settings excerpt inadvertently included a hardcoded mail credential during
inspection. Its value is deliberately absent from this report; that credential
should be rotated. No eCourts credential was sent to any external service.

## Phase 2 changed files

Existing files modified:

- `backend/cases/models.py`: register/export the separate session model.
- `backend/cases/urls.py`: register the preview-only viewset.
- `frontend/lib/api.ts`: centralize all four API endpoint constants; no UI changes.

New files:

- `backend/cases/court_import/models.py`
- `backend/cases/court_import/serializers.py`
- `backend/cases/court_import/permissions.py`
- `backend/cases/court_import/providers.py`
- `backend/cases/court_import/views.py`
- `backend/cases/court_import/test_api.py`
- `backend/cases/court_import/run_offline_suite.py`
- `backend/cases/migrations/0021_court_import_session.py`
- `backend/cases/management/__init__.py`
- `backend/cases/management/commands/__init__.py`
- `backend/cases/management/commands/purge_court_imports.py`
- `docs/ANTLEGAL_ECOURTS_PHASE2.md`

Phase 1 parser, its 29 tests and synthetic fixtures are unchanged. Existing unrelated
worktree edits were preserved. No packages were installed.

## Remaining limits

This is a backend preview milestone, not a live-search or save implementation.
Provider credential migration, trial eligibility, exact commercial costs, real
Orissa record formatting, official catalogs, complete hearing/order extraction,
automatic synchronization, production database migration/cleanup scheduling and
PostgreSQL concurrency validation remain outstanding. Duplicate normalization
currently scans CNR values only inside the authorized firm/solo scope; a future
save phase should introduce indexed canonical CNRs and tenant uniqueness. Expired
preview data retention requires deployment of the purge command. No save endpoint
or actual court-data insertion was started.

## Final broad-suite failure inventory

```text
FAILED cases/tests.py::CaseManagementTests::test_subscription_suspension_blocks_access
FAILED documents/test_document_api.py::DocumentAPITestCase::test_advocate_can_see_assigned_client_documents
FAILED documents/test_document_api.py::DocumentAPITestCase::test_get_documents_by_case
FAILED documents/test_document_api.py::DocumentAPITestCase::test_get_documents_by_client
FAILED documents/test_document_api.py::DocumentAPITestCase::test_restore_document
FAILED documents/test_document_api.py::DocumentAPITestCase::test_soft_delete_document
FAILED documents/test_document_api.py::DocumentAPITestCase::test_upload_document_as_admin
FAILED documents/test_document_api.py::DocumentAPITestCase::test_verify_document
FAILED test_advocate_endpoints.py::AdvocateClientDocumentTest::test_advocate_cannot_see_other_advocate_client_documents
FAILED test_document_visibility.py::test_document_visibility - RuntimeError: ...
ERROR documents/test_filing_pack.py
ERROR cases/test_service_tracking.py::TestServiceAttemptModel::test_create_service_attempt
ERROR cases/test_service_tracking.py::TestServiceAttemptModel::test_service_attempt_auto_creates_activity
ERROR cases/test_service_tracking.py::TestServiceAttemptModel::test_successful_service_updates_case_stage
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_create_service_attempt
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_list_service_attempts
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_get_service_attempts_by_case
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_get_pending_service_attempts
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_update_service_attempt
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_get_service_statistics
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_validation_served_requires_served_to
ERROR cases/test_service_tracking.py::TestServiceAttemptAPI::test_validation_unserved_requires_next_attempt_date
ERROR cases/test_service_tracking.py::TestServiceAttemptPermissions::test_client_can_view_their_case_service_attempts
ERROR cases/test_service_tracking.py::TestServiceAttemptPermissions::test_unauthenticated_cannot_access
```
