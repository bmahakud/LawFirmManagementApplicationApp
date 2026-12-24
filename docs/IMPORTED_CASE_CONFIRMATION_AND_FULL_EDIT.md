# Imported case confirmation and full editing

Implemented locally on 24 December 2026. No deployment, new packages, migrations or paid provider requests.

## Updated workflow

1. Import a reviewed court record as before.
2. First **Edit Case** opens the existing imported representation/client/team settings.
3. **Save changes** opens **Confirm case settings**, listing the actual selections, client-link/create action, advocate, branch, paralegal, reference, priority and notes.
4. **Back to settings** changes nothing. **Confirm and save** performs the existing atomic client-link/create and Case update.
5. Subsequent **Edit Case** opens the full case editor. **Update Lifecycle / Numbers** also uses that editor once setup is complete.
6. **Client & team settings** remains available for scoped assignment and representing-party changes, including from within the full editor.

Full editing supports matter title, court details, lifecycle/numbers, internal stage, status, priority, notes, financial and engagement information through the existing Case PATCH endpoint. Original court information remains in provenance. Imported assignment fields are displayed in the full form and changed through the confirmed, permission-scoped settings dialog.

## Fixes

- Removed the unconditional routing of imported cases back into the limited settings dialog.
- Added read-only `import_setup_complete` to Case responses, derived from saved representation and linked client, without adding a database field.
- Invalidated a stale reverse provenance cache after settings save. Otherwise, the immediate response could omit the new representation and leave the UI appearing unfinished until reload.
- Reused `CaseEditWorkspace` for imported cases across Advocate, Admin and Super Admin. Super Admin's existing manual-case editor and heading remain available for manual cases.
- Full imported edits send changed fields only, excluding assignment fields managed by the scoped dialog. Untouched null/unknown fields and date-only court hearing dates are not resubmitted or converted into invented times.
- Imported status/stage choices use valid existing model values; current source state codes remain visible instead of disappearing from the select.
- Direct edit access checks existing Case edit permission. A direct edit URL for an unfinished import offers setup rather than an unusable full form.
- Later settings saves preserve a manually edited opposing counsel when the represented party is unchanged. Shared settings entered in the full form remain populated when opening its settings dialog.

## Files

- `backend/cases/serializers.py`
- `backend/cases/court_import/editing.py`
- `backend/cases/court_import/test_imported_edit.py`
- `backend/cases/court_import/test_ecourtsindia_browser.py`
- `backend/cases/court_import/run_postgres_tests.py` — optional focused test labels; disposable database and provider safeguards retained.
- `frontend/components/platform/ImportedCaseEditDialog.tsx`
- `frontend/components/platform/CaseWorkspace.tsx`
- `frontend/components/platform/CaseEditWorkspace.tsx`
- `frontend/components/platform/CaseViewEditForm.tsx`
- `frontend/app/(platform)/super-admin/cases/[caseId]/edit/page.tsx`
- `frontend/tests/ecourtsindia.live.cjs`

## Verification

All **163 focused backend/browser tests passed**, including actual Next.js/Django import → confirmation → full edit → refresh workflows for Super Admin, Admin and Advocate. Browser checks verify that opening confirmation and going back produce no Case PATCH, and that full editing omits unchanged assignment/CNR/hearing fields. The provider is mocked and exactly the expected import/refresh lookups occur. Original source snapshots and Case identity remain preserved.

All **19 frontend import tests passed**. TypeScript passed. Django checks found no issues; migration detection found no changes.

Commands:

```sh
# backend — isolated, disposable PostgreSQL database; upstream HTTP mocked
ANTLEGAL_COURT_E2E=1 venv/bin/python -m cases.court_import.run_postgres_tests
venv/bin/python manage.py check
venv/bin/python manage.py makemigrations --check --dry-run --settings=myproject.settings_test

# frontend
./node_modules/.bin/tsc --noEmit --incremental false
node --test lib/ecourts-import.test.cjs
```

Initial browser failures identified stale setup metadata and the separate Super Admin route; both have regression coverage and pass in the final run.

## Screenshots

Synthetic data only:

- [Confirmation](screenshots/imported-case-edit/advocate-confirm.png)
- [Advocate full editor](screenshots/imported-case-edit/advocate-full-edit.png)
- [Admin full editor](screenshots/imported-case-edit/admin-full-edit.png)
- [Super Admin full editor](screenshots/imported-case-edit/super_admin-full-edit.png)

## Manual check

Open an imported case → Edit Case → choose the represented party/team → Save changes → review the confirmation → Confirm and save. Click Edit Case again and edit the court, stage, title or fees; save and reopen. Use Client & team settings for later assignment changes. Check that original court information remains visible in source details and an explicit refresh preserves the manual fields it does not manage.
