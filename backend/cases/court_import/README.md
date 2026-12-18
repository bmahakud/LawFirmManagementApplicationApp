# Court text preview milestone — 18 December 2026

Implemented: a standalone Python preview parser, synthetic fixtures and offline tests.
No save endpoint, database writes, migrations, UI, dependency installation, provider
requests, calendar changes or changes to existing case creation were made.
The repository already contained unrelated modified/untracked files; those were preserved.

## Verification of the planning report against current source

Read `ANTLEGAL_ECOURTS_INTEGRATION_ANALYSIS.md`, particularly sections 4.2, 5.1,
6 and 7. The following findings remain supported by current code:

| File | Verified finding |
| --- | --- |
| `backend/cases/ecourts.py` | `ECourtService` reads `ECOURTS_BASE_URL` and `ECOURTS_API_KEY`. `_make_request` performs a JSON POST with a timeout. `get_high_court_case_by_cnr` sends a `cnr` payload to the relative `high-court/case` path. `parse_case_data` maps flat provider values without validating a single source record or date ambiguity. No High Court case-number search method is implemented. |
| `backend/myproject/settings.py` | Both service settings are declared. The non-secret source default identifies an Akshit-hosted service. Configuration presence was checked using the project's development Python and Django settings, without printing configuration values. |
| `backend/cases/views.py` | The eCourts actions belong to `CaseDraftViewSet`, whose model/serializer are `CaseDraft`/`CaseDraftSerializer` and permission is `IsAuthenticated`. Import directly calls `Case.objects.create`; sync gets a draft through `get_object()` and attempts to use case fields. These actions are not read-only previews. |
| `backend/cases/urls.py`, `backend/myproject/urls.py` | Router registers `drafts` under `/api/cases/`. Actual import path is `POST /api/cases/drafts/import_from_ecourts/`; sync is `POST /api/cases/drafts/{id}/sync_with_ecourts/`. These were inspected, not called. |
| `backend/test_ecourts_api.py` | Inspected with AST before execution decisions. It is a live script, not an offline regression suite: district CNR, party search, High Court CNR and unauthenticated test calls are invoked by its main block. It prints provider responses and makes network requests. It was NOT executed. |
| `ecourts_postman_collection.json` | Contains six operations, including import and sync. The listed paths omit the actual router's `drafts` segment. It was inspected as JSON, never executed or modified. |
| `frontend/components/platform/CaseAddForm.tsx` | Submit still sets `filing_stage='filing'`, `is_registered=false`, and clears registered identifiers. This flow is unchanged. |
| `backend/cases/models.py` | `Case.cnr_number` remains an optional 50-character string; `Case.client` is non-null. The draft import does not supply the provenance/validation/duplicate protections proposed in sections 6 and 7. This milestone does not fix or use that write flow. |

Configured flags, checked locally (values deliberately omitted):

```json
{"url_configured": true, "key_configured": true}
```

A boolean-only comparison also confirmed the configured host matches the source
default host. Presence does not prove key validity, account ownership, entitlement,
remaining credits, or permission to use the service commercially.

## Provider verdict and documentation review

**Verdict: existing Akshit-hosted integration identified; authorized no-charge
commercial access is unverified. Live lookup was not performed.**

The non-secret default in settings and literal URL in the legacy test script identify
the `apis.akshit.net` service. The Akshit.Me E-Courts India API landing page now names
Kleopatra as its successor. That establishes the public product lineage from
Akshit.Me, but does not prove this particular legacy host/key is migrated or entitled
to the successor service. No configuration was changed.

Documentation findings (public web pages only; no interactive API examples executed):

| Question | Evidence and remaining uncertainty |
| --- | --- |
| High Court of Orissa coverage | The [legacy product page](https://eciapi.akshit.me/) broadly advertises all High Courts. This is not an Orissa-specific tested coverage matrix; availability and completeness of the two supplied records remain unverified. |
| High Court CNR lookup | The [Kleopatra High Court reference](https://e-courts-india-api.readme.io/reference/post_core-live-high-court-case) documents a POST CNR lookup with a 16-character string. This supports the purpose of the existing relative path, not the validity of the legacy deployment or its response mapping. |
| High Court case-number search | No supporting High Court case-number contract was verified in the accessible documentation. The [case-number operation found](https://e-courts-india-api.readme.io/reference/post_core-live-central-administrative-tribunal-case-number) is for the Central Administrative Tribunal; it cannot be substituted for High Court search. |
| Commercial use | The [legacy product page](https://eciapi.akshit.me/) discusses paid request-based access and free non-commercial use. It does not establish AntLegal's commercial redistribution/storage/synchronization rights. Current contractual permission remains unverified. |
| Trial versus free tier | That same page advertises a 30-request trial and separately free personal/educational/research use. Neither is evidence of an ongoing free commercial tier. No current numeric commercial tariff, remaining allowance or guaranteed zero-charge lookup was verified. |

Documentation access limitations: the legacy service homepage and `/docs` could not
be opened by the browsing tool; the successor homepage, documentation index and
High Court section index also could not be opened. The legacy marketing page and
the individual reference pages above were accessible. An inaccessible page is not
proof the service is down. No claims from other CRMs or unofficial pricing summaries
were used as an entitlement or free-tier guarantee.

Missing before any live test: confirmation of the provider/account and current
contract; authorization to use the configured credential; a current Orissa coverage
and response contract; commercial-use/data-retention permission; and written or
account-level confirmation that a specific read-only CNR lookup has a remaining
free allowance and cannot incur a charge. Case-number search additionally needs a
documented High Court/bench/type search contract. No LexCRM requests, government
endpoint guesses, CAPTCHA handling or bypass were attempted.

## Parser contract

```python
from cases.court_import import preview_case_text

preview = preview_case_text(
    pasted_text,
    expected_cnr="ODHC010611802025",
)
# Alternative: all three string inputs are required together.
preview = preview_case_text(
    pasted_text,
    expected_case_type="WP(C)",
    expected_case_number="17826",
    expected_year="2025",
)
```

If both expected identities are supplied, both must match. Expected identifiers
are validation targets, never fallbacks for missing pasted identifiers. Case
numbers are strings: `00007` is preserved and does not silently equal `7`.
Case type normalization removes spacing and uppercases ASCII text; no court case
type catalog or court identity is inferred. Four-digit years are strings.

`normalize_cnr` strips ASCII whitespace and hyphens and uppercases ASCII letters;
it rejects Unicode lookalikes and requires exactly 16 ASCII letters/digits. This
validates syntax, not the existence of a CNR. No supplied example identifier is
hardcoded into application logic.

Supported input consists of `Label: value` lines. Recognized labels are explicitly
listed in `parser.py:LABELS`: CNR, composite/separate case identifiers, filing and
registration numbers/dates, diary number, court/bench/judges, parties and counsel
by side, case status/stage, previous/next hearing date, listing date, acts and
sections. No unlabelled narrative is treated as factual case data.

Party/counsel/judge lists accept repeated labels, semicolons, and numbered or
bulleted lines immediately after a list label. Blank lines or another label end
the continuation block. Commas and the word “and” stay inside names. Party names
do not become AntLegal clients or assigned advocate accounts.

Dates accept ISO `YYYY-MM-DD`, English month names such as `20 January 2027`, and
unambiguous day-first numeric dates such as `20/01/2027`. Numeric `01/02/2027` is
rejected as ambiguous. Invalid dates, multiple date alternatives, differing
duplicate values, identifier mismatches, repeated CNR/case-number labels and
reversed previous/next hearing dates reject the preview. HTML is rejected. No
timezone, time of day, next hearing from listing date, or calendar event is inferred.

Return contract:

- `accepted`: false when any conflict exists; rejected previews are diagnostic only.
- `source_mode`: always `pasted_plain_text`.
- `identifiers`, `parties`, `court`, `status`, `hearing_dates`, `provisions`: structured
  values; unknown values are JSON null, including unknown party/judge lists.
- `missing_fields`: all null output fields as dotted paths, not all mandatory.
- `conflicts`: stable error codes and field names; no raw pasted text or credentials.
- `warnings`: unsupported/ignored text, unverified source and missing hearing dates.

Invalid caller arguments raise `ValueError`; invalid pasted records return
`accepted=false`. Maximum paste length is 100,000 characters. No exceptions or
logging echo the full input. The parser only returns data; a future UI must escape
displayed text and enforce authorization before any persistence.

## Offline test results and limitations

Commands run from `LawFirmManagementApplicationApp/backend` using its existing
development virtual environment:

```sh
venv/bin/python -m unittest cases.court_import.tests -v
venv/bin/python manage.py check
```

Final results: **29 tests passed**; **Django system check: no issues (0 silenced)**.
An earlier run of the first 25 tests also passed before four additional checks
were added. No test or Django-check failures occurred. Provider live tests were
**not run**, rather than passed or failed. The legacy live test script and Postman
write operations were deliberately excluded.

Tests cover both supplied identifier pairs, ASCII CNR normalization and invalid
Unicode/length/symbols, mismatched CNRs, two records with or without CNRs, repeated
identity labels, missing dates, listing-date isolation, invalid/ambiguous dates,
contradictory dates, multiple parties/counsel/judges, case-number leading zeros,
an unrelated synthetic case, separate case labels, missing expected identifiers,
both expected identities, unknown prose/fields, HTML, input bounds and JSON output.
Socket creation is blocked during every parser test. Tests do not initialize
Django, connect to the database or access provider services. Django checks were
run separately and did not run migrations or import/sync actions.

No real redacted court history was available to this milestone. Both fixture files
are explicitly **synthetic**, including all party, court-bench and date details.
The supplied CNR/number pairs are fixture inputs, not verified court results.
Untested: actual Orissa portal copy/paste layout; table/tab-separated history;
labels on separate lines without colons; HTML/PDF/OCR; regional-language labels;
wrapped unnumbered party/counsel text; linked/connected cases; old/new registration
variants; official order/judgment files; full hearing-history rows; portal/provider
availability, accuracy and schema. The parser is intentionally narrow and does not
claim to parse those formats. Do not use it as a production complete-history importer.

## Files added by this milestone

- `backend/cases/court_import/__init__.py`
- `backend/cases/court_import/parser.py`
- `backend/cases/court_import/tests.py`
- `backend/cases/court_import/fixtures/synthetic_wa.txt`
- `backend/cases/court_import/fixtures/synthetic_wpc.txt`
- `backend/cases/court_import/README.md` (this verification/milestone report)

No existing source, configuration, router, model, planning report, script or
Postman collection was changed. Persistence, tenant-scoped duplicate detection,
save authorization, calendar integration and synchronization remain future work.

## Two example previews

The following outputs are generated from the synthetic fixtures by the parser.
They are not live lookup results. Every absent source field stays null; the second
example deliberately has a listing date and no next hearing date.

### Synthetic WA preview

```json
{
  "accepted": true,
  "source_mode": "pasted_plain_text",
  "identifiers": {
    "cnr_number": "ODHC010611802025",
    "case_type": "WA",
    "case_number": "1502",
    "case_year": "2025",
    "filing_number": null,
    "filing_date": null,
    "registration_number": null,
    "registration_date": null,
    "diary_number": null
  },
  "parties": {
    "petitioners": [
      "Synthetic Petitioner Alpha",
      "Synthetic Petitioner Beta"
    ],
    "respondents": [
      "Synthetic Respondent Gamma"
    ],
    "petitioner_advocates": [
      "Synthetic Counsel Delta"
    ],
    "respondent_advocates": null
  },
  "court": {
    "court_name": "High Court of Orissa",
    "bench": "Synthetic Bench A",
    "judges": null
  },
  "status": {
    "case_status": "Pending",
    "stage": "Synthetic admission stage"
  },
  "hearing_dates": {
    "previous_hearing_date": "2026-12-17",
    "next_hearing_date": "2027-01-20",
    "listing_date": null
  },
  "provisions": {
    "acts": null,
    "sections": null
  },
  "missing_fields": [
    "identifiers.filing_number",
    "identifiers.filing_date",
    "identifiers.registration_number",
    "identifiers.registration_date",
    "identifiers.diary_number",
    "parties.respondent_advocates",
    "court.judges",
    "hearing_dates.listing_date",
    "provisions.acts",
    "provisions.sections"
  ],
  "conflicts": [],
  "warnings": [
    "Unlabelled or unsupported content was ignored; this is not a complete case history parser.",
    "User-pasted text is unverified; no court lookup or database write was performed."
  ]
}
```

### Synthetic WP(C) preview

```json
{
  "accepted": true,
  "source_mode": "pasted_plain_text",
  "identifiers": {
    "cnr_number": "ODHC010434472025",
    "case_type": "WP(C)",
    "case_number": "17826",
    "case_year": "2025",
    "filing_number": null,
    "filing_date": null,
    "registration_number": null,
    "registration_date": null,
    "diary_number": null
  },
  "parties": {
    "petitioners": [
      "Synthetic Applicant One"
    ],
    "respondents": [
      "Synthetic Authority One",
      "Synthetic Authority Two"
    ],
    "petitioner_advocates": null,
    "respondent_advocates": null
  },
  "court": {
    "court_name": "High Court of Orissa",
    "bench": null,
    "judges": null
  },
  "status": {
    "case_status": null,
    "stage": null
  },
  "hearing_dates": {
    "previous_hearing_date": null,
    "next_hearing_date": null,
    "listing_date": "2027-01-21"
  },
  "provisions": {
    "acts": null,
    "sections": null
  },
  "missing_fields": [
    "identifiers.filing_number",
    "identifiers.filing_date",
    "identifiers.registration_number",
    "identifiers.registration_date",
    "identifiers.diary_number",
    "parties.petitioner_advocates",
    "parties.respondent_advocates",
    "court.bench",
    "court.judges",
    "status.case_status",
    "status.stage",
    "hearing_dates.previous_hearing_date",
    "hearing_dates.next_hearing_date",
    "provisions.acts",
    "provisions.sections"
  ],
  "conflicts": [],
  "warnings": [
    "Unlabelled or unsupported content was ignored; this is not a complete case history parser.",
    "Listing date is retained separately and never used as the next hearing date.",
    "User-pasted text is unverified; no court lookup or database write was performed.",
    "Missing hearing dates remain null; no deadline or calendar event is inferred."
  ]
}
```
