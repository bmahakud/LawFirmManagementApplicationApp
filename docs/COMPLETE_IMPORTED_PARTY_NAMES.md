# Complete imported party names

The Case model's 255-character summaries were intentionally abbreviated during import; the complete arrays remained in `CaseCourtProvenance`. The overview incorrectly displayed those summaries as if they were the full party lists.

The case API now exposes read-only `party_details` containing complete petitioners, respondents and applicable opposing counsel. The shared case overview renders each name with wrapping and no truncation. Existing editable summaries and original provenance remain unchanged. Resolution uses the full saved record only when the current value is missing, identical, or a matching import abbreviation; different manual corrections are preserved. Latest reviewed source data is preferred when it matches the summary.

Court-form party fields use the same resolver, including saved matching abbreviations, so the in-place PDF wrapping receives complete available names. Specific manually edited form values remain intact. No new eCourts request, endpoint, migration or private case access is needed.

Changed files in this follow-up:

- `backend/cases/court_import/party_display.py`
- `backend/cases/court_import/test_party_display.py`
- `backend/cases/serializers.py`
- `backend/documents/services/court_form_html_engine.py`
- `backend/documents/test_court_form_html.py`
- `frontend/components/platform/CaseWorkspace.tsx`

Verification:

- Backend: `venv/bin/python -m documents.run_shared_history_tests cases.court_import.test_party_display documents.test_court_form_html.CompletePartyApiTests documents.test_court_form_reflow` — 14 passing. Includes actual case detail API, unchanged stored summaries, manual-value preservation, complete counsel, form restoration/escaping and generated one-sheet PDFs.
- Frontend: `./frontend/node_modules/.bin/tsc --noEmit --incremental false --project frontend/tsconfig.json` from the repository root — passed.
- Django system checks — passed.

No production deployment. Reopen/refresh the case details to load `party_details`; reopen form previews for complete rendered names. Names absent from both source and manual data cannot be reconstructed.
