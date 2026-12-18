# AntLegal eCourts import — Phase 3 frontend

Implemented and verified locally on 18 December 2026. **Not deployed to production.**

The existing Cases module now places **Import from eCourts** beside Create Case
for the super admin, firm admin and advocate hierarchy. The wizard connects to the
Phase 2 preview-session APIs. Importing/saving remains disabled; no actual cases,
hearings, orders or calendar events are created. The manual case-creation form and
its submission flow are unchanged.

## Entry points and authorization

| Cases location | Import control |
| --- | --- |
| `/super-admin/cases` | Available to an authorized active firm super admin. |
| `/firm-admin/cases` | Available to an authorized active firm admin. |
| `/advocate/cases` | Available to an authorized firm advocate or solo advocate. |
| Client, paralegal, platform owner and partner manager contexts | Not exposed. Platform owners have no import override. |

The shared `CasesPage` uses an exact allowlist of these three `viewBase` values.
It renders the launcher next to the existing Create Case action without changing
that action's URL, category query parameters or behavior.

The launcher then calls `OPTIONS` on the existing search endpoint. This runs the
actual Phase 2 authentication, account role, active membership, branch consistency
and subscription permissions without creating a session. The frontend does not
guess eligibility from cached `user_details` or reproduce an incomplete membership
rule. A new backend regression test verifies that authorized roles pass, a platform
owner and inactive membership fail, and no preview sessions are created by OPTIONS.
All subsequent requests still enforce the same backend rules independently.

The control fails closed when the permission probe fails, including when the API
is unavailable or rate-limited. Reloading the Cases page retries the probe. Cross-tab
authentication/context changes remove the launcher and clear the open wizard;
the existing advocate firm-switch flow navigates to a new page. No session text,
preview or provider data is stored in localStorage.

## Wizard workflow

1. **Find a case:** choose CNR or case-number search, and connected provider or
   pasted-record mode. CNR formatting is normalized; leading zeros in case numbers
   are retained. Local validation prevents malformed input before a request.
2. **Capture record:** select a returned provider candidate, or open the official
   eCourts website in another tab and paste one selected, permitted plain-text
   court record. The user completes any CAPTCHA themselves on the official site.
   Permission to use the record must be confirmed before capture.
3. **Review details:** show the accepted case identity, parties/counsel, court,
   bench/judges, status/stage, registration information, previous/next hearing dates,
   listing date, and additional filing/diary/acts/sections/source information.
   Unknowns are displayed as “Not provided.” Source warnings and missing fields
   remain visible. Dates supplied without a time remain date-only displays.
4. **Refresh, replace or cancel:** refresh uses the preview API; replacement uses
   capture with the same immutable search criteria. Change Search first cancels
   the old session. Closing with a session, Cancel Import or Escape calls cancel;
   cancellation failures keep the dialog open for retry.

Initially the composite search offers only **High Court of Orissa**, using its
human-readable name. Bench and case type are exact labels entered from the official
record. There are no invented judicial IDs, state/bench codes, fabricated case-type
catalogs or seeded results. CNR syntax does not establish court membership; the
actual returned court is displayed, never inferred from the CNR prefix. The backend
still accepts its existing general CNR contract; this phase does not add a verified
jurisdiction catalog or change backend search scope.

The official link is `https://hcservices.ecourts.gov.in/hcservices/`. It uses
`target="_blank"` and `rel="noopener noreferrer"`. The frontend neither embeds the
portal nor reads its DOM, submits a CAPTCHA or makes automatic court-site requests.

## API integration

All endpoint URLs remain centralized in the existing `frontend/lib/api.ts` under
`API.COURT_IMPORTS`. The new typed client uses the existing `customFetch` so the
existing authentication and subscription handling are retained. Requests use
`cache: 'no-store'` and cancellation signals.

| Operation | Method and existing endpoint | Frontend behavior |
| --- | --- | --- |
| Permission check | `OPTIONS /api/cases/court-imports/search/` | Show the launcher only after backend approval; no session creation. |
| Search | `POST /api/cases/court-imports/search/` | Send exactly one search method with `source_mode`; retain returned session ID/criteria/expiry. |
| Capture | `POST /api/cases/court-imports/{id}/capture/` | Send either `text` or `candidate_id`, plus `permitted_use_confirmed: true`. |
| Preview | `GET /api/cases/court-imports/{id}/preview/` | Refresh the accepted preview and current duplicate result. |
| Cancel | `POST /api/cases/court-imports/{id}/cancel/` | Clear the session on successful cancellation; inaccessible/already removed sessions may close. |

The wizard supports `search.mode = candidates` and `manual_capture_required`.
Provider candidates are displayed only from the server response; none are created
by frontend logic. Candidate choices remain available after a successful capture
or refresh, even though those API responses do not repeat the search list.
Pasted replacement remains available after provider capture.

If provider search returns 503, **Continue with pasted record** repeats the search
with `source_mode: pasted_plain_text`. If provider capture fails, the user can
switch to pasted capture for the existing session. The interface remains provider
neutral. No Akshit/Kleopatra credentials, upstream endpoints or headers are exposed
to or managed by the wizard.

## States, safeguards and accessibility

- **Loading:** visible status text, disabled conflicting actions and an immediate
  in-flight guard prevent duplicate submissions. Requests have a 30-second timeout.
- **Duplicates:** a same-scope duplicate CNR warning is shown from the backend;
  absent CNR leaves duplicate checking explicitly incomplete. Existing case IDs or
  private data from other firms are never requested by this UI.
- **Rejected capture:** 422 diagnostics are shown as **Rejected capture · not
  applied**. A previous accepted record remains separate and labelled **Previous
  accepted preview · not replaced**. A rejection before any accepted capture shows
  no accepted preview. A successful retry clears the rejection.
- **Missing/ambiguous values:** missing fields stay missing; parser conflicts are
  translated to readable messages. Listing date is displayed separately and never
  substituted for next hearing. Unknown data is not manufactured.
- **Expiry:** server 404/410 and the session expiry clock disable capture/refresh
  and offer a new search. Expired preview content is not treated as a new result.
- **Access loss:** 401/403 removes the preview from local state and stops further
  capture. Sensitive server HTML/debug responses are not rendered.
- **Cancellation:** unsuccessful cancellation remains visible until retried; the
  UI does not pretend the server cancelled a session. Successful close explicitly
  closes the native dialog and restores focus to the launcher.
- **Accessibility:** native modal dialog, labelled controls/descriptions, keyboard
  focus containment, Escape handling, status/alert regions, visible focus indicators
  and reduced-motion support. Layout adapts to narrow screens without horizontal
  overflow. Portal accent colors follow the existing Cases page.
- **No save:** Import Case is always disabled. No save endpoint is defined or called
  by the new frontend client. No calls are made to manual case creation APIs.
- **No fake live results:** application inputs start empty, candidate lists come
  from API responses, and accepted data is labelled unverified. Synthetic records
  appear only in tests and explicitly labelled documentation screenshots.

## Screenshots

Every screenshot below comes from the real local frontend with **mocked API
responses and synthetic test data**. A visible banner states this inside the
wizard. They are UI verification artifacts, not evidence of live court lookup or
genuine party/case details. No production credentials or private records were used.

### Cases actions

The import control sits beside the existing Create Case button.

![Cases actions — offline UI test](screenshots/ecourts-phase3/00-cases-actions.png)

### CNR search

![CNR search — offline UI test](screenshots/ecourts-phase3/01-search-desktop.png)

### Accepted preview

Shows multiple parties, missing values, date-only information and source warnings.

![Accepted preview — synthetic data](screenshots/ecourts-phase3/02-preview-desktop.png)

### Rejected replacement versus previous accepted record

![Rejected replacement — synthetic data](screenshots/ecourts-phase3/03-rejected-replacement.png)

### Mobile composite search

![Mobile case-number search — synthetic labels](screenshots/ecourts-phase3/04-case-number-mobile.png)

### Provider candidate selection

![Provider candidates — mocked, synthetic response](screenshots/ecourts-phase3/06-provider-candidates.png)

### Provider preview with pasted replacement available

![Provider preview — mocked, synthetic response](screenshots/ecourts-phase3/05-provider-capture.png)

## Tests and results

From `frontend`:

```sh
node --test lib/*.test.cjs
node tests/ecourts-import.browser.cjs
./node_modules/.bin/tsc --noEmit --incremental false
./node_modules/.bin/eslint components/platform/ECourtsImportWizard.tsx components/platform/ECourtsImportLauncher.tsx lib/ecourts-import.ts
```

From `backend`:

```sh
venv/bin/python manage.py test cases.court_import --settings=myproject.settings_test --verbosity 1
venv/bin/python -m cases.court_import.run_offline_suite
venv/bin/python manage.py check
```

| Check | Final result |
| --- | --- |
| Frontend Node regression tests | **17 passed**: 12 new import-client tests and all 5 existing tests. |
| Browser integration | **15 scenarios passed**, no runtime page errors in tested scenarios. |
| TypeScript | Passed, no errors. |
| ESLint for new production TS/TSX files | Passed, no errors/warnings. |
| Backend import tests | **72 passed**: all 71 Phase 2 tests plus the permission-probe regression. |
| Django development checks | Passed, no issues. |
| Full offline backend regression | **156 passed, 10 failed, 14 errors**; failure groups unchanged from Phase 2. |

Browser scenarios cover all three authorized roles; client, paralegal and platform
owner exclusion; backend permission denial; manual capture, duplicate warnings,
preview refresh and rejected replacement; mobile case-number search with leading
zeros; provider candidate capture and pasted replacement; provider unavailable
fallback; expiry/restart; cancellation failure/retry; local input validation;
loading-state controls; initial capture rejection and successful retry; and Escape
cancellation/focus restoration. The local paralegal page initially timed out during
navigation, but responded on retry and passed in the final browser run.

The browser harness intercepts **every API request** and aborts external website
requests. It fails if a non-import API write is attempted. It uses a dummy token
only within its isolated browser context. It connects to the running local Next.js
frontend and uses the already installed Playwright from the sibling Document-Mindmap
workspace, with local Chrome on macOS; no package was installed. Other environments
can provide `PLAYWRIGHT_MODULE`, `CHROME_PATH` and `ANTLEGAL_UI_URL` as appropriate.

Broader backend failures remain in existing, unchanged areas:

- One document test collection error: missing `xhtml2pdf`.
- Thirteen service-tracking fixture errors: obsolete `CustomUser.client_profile`.
- Seven document API URL/method expectation failures.
- One subscription-message assertion failure.
- One advocate document-visibility expectation failure.
- One unmarked pytest database-access failure.

Their detailed inventory is retained in `docs/ANTLEGAL_ECOURTS_PHASE2.md` and the
offline runner's private temporary log. No unrelated implementation or test was
changed to suppress them. Live-request scripts remain excluded by the offline
runner; no provider trial, charged lookup, CAPTCHA or LexCRM request was made.

## Migration verification

`backend/cases/migrations/0021_court_import_session.py` is present and now indexed
in Git. It was previously untracked; this task staged **only that migration** as
requested. Verification commands:

```sh
git ls-files --error-unmatch backend/cases/migrations/0021_court_import_session.py
git status --short -- backend/cases/migrations/0021_court_import_session.py
```

The status is `A` (added to the index). No commit or production migration/deployment
was performed. Migration content is unchanged, and fresh isolated test databases
successfully apply it as part of the backend test run.

## Phase 3 changed files

| File | Change |
| --- | --- |
| `frontend/components/platform/page-templates.tsx` | Add the permitted launcher beside the existing Cases action. |
| `frontend/components/platform/ECourtsImportLauncher.tsx` | Backend permission probe, modal lifecycle and focus restoration. |
| `frontend/components/platform/ECourtsImportWizard.tsx` | Search/capture/preview/cancel wizard and all preview/error states. |
| `frontend/components/platform/ecourts-import.css` | Responsive layout, portal accents and accessible focus styling. |
| `frontend/lib/ecourts-import.ts` | Typed API client, validation, readable diagnostics and date formatting. |
| `frontend/lib/ecourts-import.test.cjs` | Twelve offline client/validation regression tests. |
| `frontend/tests/ecourts-import.browser.cjs` | Fifteen mocked browser scenarios and screenshot generation. |
| `backend/cases/court_import/test_api.py` | Add one no-write OPTIONS permission regression. |
| `backend/cases/migrations/0021_court_import_session.py` | Existing Phase 2 content staged for tracking, unchanged. |
| `docs/screenshots/ecourts-phase3/*.png` | Seven labelled offline UI screenshots. |
| `docs/ANTLEGAL_ECOURTS_PHASE3.md` | This implementation and verification report. |

The centralized `frontend/lib/api.ts` endpoints already existed in Phase 2 and did
not need changes in this phase. Existing unrelated repository edits were preserved.
No new runtime or test dependency was installed, and no application secret was read
or added for this phase.

## Remaining limitations

- Save/import is intentionally disabled until Phase 4. No real Case/Hearing/Event
  persistence, automatic sync, calendar updates or order downloads are implemented.
- Provider credential compatibility, authorization, Orissa coverage, trial balance
  and guaranteed no-charge access remain unverified. The default backend provider
  still uses manual capture; candidate behavior is tested with mocked responses.
- Bench/case-type choices are exact official display labels entered by the user;
  verified searchable judicial catalogs remain future work. CNR syntax alone does
  not prove jurisdiction or existence.
- The narrow Phase 1 parser still requires clearly labelled plain text. Genuine
  permission-confirmed Orissa histories, PDF/OCR, full hearing tables and variant
  portal layouts have not been validated in this phase.
- The wizard is transient: reload/navigation clears its local state. Closing normally
  cancels the known session; browser termination or a timed-out search can leave an
  unknown server session to expire. A timeout is not reported as successful cancel.
- Session access expiry and server-side retention/purge requirements remain as
  documented in Phase 2. No scheduler was enabled here.
- Browser verification uses local Chrome, mocked APIs and SQLite-backed backend
  tests separately, not a live authenticated end-to-end provider import or a
  production PostgreSQL concurrency/load test.
- The full backend suite is not green for the existing reasons above. Production
  deployment is outside this task and was not performed.
