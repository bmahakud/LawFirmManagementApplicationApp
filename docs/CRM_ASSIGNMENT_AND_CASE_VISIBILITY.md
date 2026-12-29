# CRM assignment and case visibility

The existing access filter omitted explicit advocate assignments on cases created by other staff. A case could therefore display an assigned advocate in the firm register while remaining absent from that advocate's case list. Production records were not queried or changed.

## Changes

- Active advocates can view and edit cases explicitly assigned to them in their active firm. Ownership and permission-management rights remain with the creator; the active assigned advocate also receives edit access, without ownership/deletion/sharing-management rights. Unassigned private cases and other tenants remain excluded.
- Super Admin CRM route and navigation reuse the existing CRM pipeline. Admin CRM continues using the same component.
- `GET /api/leads/assignment-options/` supplies authorized handlers and existing clients.
- Super Admin: self or active firm advocates. Admin: self or active advocates from their assigned branch. Advocate: self only.
- Creation, updates and conversion validate assignment/client scope on the backend. Admins cannot access other-branch leads; solo advocates cannot access unrelated solo leads.
- Conversion retains the selected handler and uses their single assigned branch (the Admin's branch for Admin conversions).
- CRM loads all result pages instead of calculating its displayed list from the first page.
- API URLs remain centralized in `frontend/lib/api.ts`.

No migrations, paid API calls or production deployment.

## Verification

Synthetic fixtures and an isolated SQLite test database:

```sh
backend/venv/bin/python backend/manage.py test clients.test_lead_roles clients.test_case_metadata documents.test_annotation_shares --settings=myproject.settings_test --noinput --verbosity 1
cd frontend
npx tsc --noEmit --incremental false
node tests/crm-lead-roles.browser.cjs
```

The browser test expects the built Next.js application on localhost:3212 and mocks API responses; backend tests exercise actual Django views and saved records. Production-specific membership/data issues still require verification after deployment.

Results: 39 backend tests passed, TypeScript checks passed, Next.js production build passed, and both Super Admin/Admin synthetic browser workflows passed.

## Manual checks

1. As Super Admin, assign a case to an advocate; sign in as that advocate in the same active firm and open Cases. Confirm it appears and opens, with creator sharing control retained.
2. Open Super Admin CRM and add leads assigned to self and an advocate.
3. As Admin, confirm CRM handler choices contain self and branch advocates, excluding other branches. Save and convert a lead; confirm its handler/branch and its visibility to the assigned advocate.
4. Confirm an unrelated advocate and a user from another firm cannot open those leads/cases.

Assigned-advocate editing follow-up: the Case API returns `access: edit` for the active assigned advocate, enabling the existing Edit Case, document editing and draft controls. Reassignment and revoked membership remove this default editing access. Other users retain their existing hierarchy/share permissions. No migration or frontend endpoint change.

## Sharing-panel consistency

The sharing candidate API previously derived `default_access` only from hierarchical viewing rules. Consequently, an assigned advocate could already edit the case/draft while remaining absent from People with access. Case access and candidate metadata now reuse `default_case_access`; candidates also expose effective access and its source.

The dialog automatically lists assigned advocates as **Can edit (default)**, labels the assignment source, and excludes existing default-access users from the add-person picker. A historical lower explicit grant does not display a misleading lower permission or duplicate the user. An optional “Use assignment access” action removes the redundant explicit grant while preserving assignment-based editing. Super Admin hierarchy viewing and explicit client-sharing requirements remain intact.

Validation: 40 focused backend tests passed (`documents.test_annotation_shares`, `clients.test_lead_roles`); TypeScript passed; two actual-component Chrome browser scenarios passed, using synthetic API fixtures (without/with a historical view grant). No API URL additions, dependencies or database migrations. Production was not modified.
