# AntLegal — eCourts High Court Case Import: Technical Analysis

**Date:** 18 December 2026 (IST)  
**Status:** Planning and technical review only  
**Initial jurisdiction:** High Court of Orissa (Odisha), subsequently other High Courts  
**Repository:** LawFirmManagementApplicationApp

## Reading guide

- [Current architecture](#2-current-project-architecture)
- [Case-management schema](#3-current-case-management-schema)
- [Existing API inventory and legacy eCourts scaffold](#4-existing-backend-api-inventory)
- [Frontend workflow](#5-existing-frontend-workflow)
- [Official portal and acquisition feasibility](#6-official-ecourts-discovery-and-feasibility)
- [Field mapping](#7-field-mapping-and-missing-functionality)
- [Recommended integration and database changes](#8-proposed-backend-architecture-and-database-changes)
- [Proposed API](#9-proposed-api-contracts-not-implemented)
- [Risks](#10-technical-risks-and-dependencies)
- [Phases and estimates](#11-phase-by-phase-development-and-effort-estimate)
- [Detailed schema appendix](#appendix-a-source-derived-database-field-inventory) and [route appendix](#appendix-b-source-derived-api-route-and-action-inventory)

## 1. Executive assessment

AntLegal can support the proposed feature using its existing Next.js frontend, Django REST Framework backend and PostgreSQL database. The existing Case, Hearing, Client, UserDocument, CalendarEvent and CaseActivity models cover considerable functionality. They do not yet represent an externally sourced court case completely or provide safe import provenance, identity reconciliation or repeatable synchronization.

The most significant finding is that an eCourts integration scaffold already exists in `backend/cases/ecourts.py` and `backend/cases/views.py`. It expects a configurable key-authenticated external service. Its actions are currently attached to **CaseDraftViewSet** rather than CaseViewSet, and the import and sync methods contain additional schema, permission and serialization issues. This is existing source code, not evidence of an operational or officially supported court-data API.

**Recommendation:** Start with user-assisted search on the official portal, structured manual capture or user-provided case-history content, an AntLegal preview and explicit confirmation. Add an authorized provider adapter as a separate phase after confirming permissions, CAPTCHA handling, access terms, and representative data. A useful initial release can avoid a recurring API subscription, although engineering, hosting, maintenance and potentially document storage costs still apply. A fully automated, zero-cost government API or unattended sync is not established by the evidence.

### Evidence and limits

- **Verified existing** in this report means directly observed in current repository source, configuration structure, model definitions, serializer/view code, URLs or dependency manifests. It does not imply a runtime or production security certification.
- **Verified external** means documented or visible on official eCourts/High Court/Department of Justice public pages reviewed for this analysis.
- **Proposed** means design for future implementation only. **Unverified** identifies assumptions requiring a discovery spike.
- No application source was changed, no migration or package installation was performed, no authenticated production calls or database queries were made, and no court CAPTCHA was solved. Database dumps, environment file values, real user records, secrets and stored credentials were excluded from the review. Schema details reflect current Django declarations, not a live PostgreSQL catalog or migration-state inspection.
- Examples are synthetic. The two user-supplied CNRs are test inputs only, with no claims about their real case contents. All paths below are relative to this repository. Appendices list field declarations and API actions to support implementation estimates.

## 2. Current project architecture

| Area | Verified technology and version | Evidence |
|---|---|---|
| Frontend runtime | Next.js 16.2.1 (App Router), React and React DOM 19.2.4 | [package.json](frontend/package.json) |
| Frontend language/style | TypeScript 5.9.3, Tailwind CSS 4.2.2 (lockfile), CSS, Lucide icons 1.8.0 (lockfile), Framer Motion 12.38.0, Recharts 2.15.4 | [package-lock.json](frontend/package-lock.json), [app](frontend/app/) |
| Backend | Python / Django 4.2.11, Django REST Framework 3.14.0, requests 2.31.0 | [requirements.txt](backend/requirements.txt) |
| Persistence | PostgreSQL via psycopg2-binary 2.9.9; Django ORM, UUID identifiers, migrations; SQLite in tests | [settings.py](backend/myproject/settings.py), [settings_test.py](backend/myproject/settings_test.py) |
| Documents | Local media or configured S3-compatible storage via django-storages 1.14.2 and boto3 1.34.0; pypdf, xhtml2pdf, ReportLab, WeasyPrint (minimum versions declared) | [requirements.txt](backend/requirements.txt), [storage.py](backend/myproject/storage.py), [pdf_merger.py](backend/documents/services/pdf_merger.py) |
| Deployment | Gunicorn 21.2.0, WSGI, Nginx, systemd and PM2 deployment scripts; Next local development and API rewrites | [deploy](deploy/), [next.config.ts](frontend/next.config.ts) |
| Integration | HTTP JSON and multipart uploads; REST endpoints; DocuMind integration and shared draft notifications | [api.ts](frontend/lib/api.ts), [fetch.ts](frontend/lib/fetch.ts), [DocuMindIntegration.tsx](frontend/components/platform/DocuMindIntegration.tsx) |

Versions are declared or resolved from the lockfile. A read-only check of the repository virtual environment additionally found Python 3.9.6, Django 4.2.11, DRF 3.14.0, psycopg2-binary 2.9.9, django-filter 25.1, requests 2.31.0, pypdf 6.15.0, django-storages 1.14.2 and Gunicorn 21.2.0. django-filter is configured and installed locally but absent from the reviewed requirements manifest. PostgreSQL server version and production package versions require separate verification; the local environment is not proof of deployment versions. No dependency upgrade is a prerequisite to the manual import design.

### 2.1 Folder structure

```text
LawFirmManagementApplicationApp/
  frontend/
    app/                      Next.js routes, layouts and CSS
      (platform)/
        advocate/             Cases, details, calendar, client work
        firm-admin/           Branch/firm operations
        super-admin/          Firm owner, cases, branches, activity log
        paralegal/ client/     Assigned/own case views
        platform-owner/       Platform administration
        partner-manager/      Partner operations
    components/platform/      Shared case, form, calendar and document UI
    components/platform-owner/ Shared directory components
    lib/                      API constants, fetch, case types/workspace helpers
    hooks/                    Calendar and subscription hooks
    public/                   Static assets
  backend/
    myproject/                Django settings, root URLs, WSGI/ASGI/storage
    accounts/                 Users, token auth, OTP, invitations, memberships
    firms/                    Law firms, branches, subscription permission
    cases/                    Cases, hearings, drafts, requests, service, research
    clients/                  Clients and CRM leads
    documents/                Files, court forms, PDF packs, versions, shares
    calendar_events/          Calendar events
    audit/                    Activity and audit logs
    billing/ subscriptions/   Fees, invoices, subscription plans
    tasks/ partners/ core/    Supporting domain modules and reusable fields
    */migrations/             Schema history
  deploy/                     Deployment templates/scripts
  docs/                       Existing project documentation
```

The sibling Document-Mindmap project is an external drafting workspace from the law firm's perspective. The integration points in this repository are relevant to preserving case/document identity, but court-data acquisition belongs in the Django backend. No changes to DocuMind are required for the initial case importer.

### 2.2 Database architecture and tenancy

Shared relational database, application-scoped tenancy. Firm and Branch records are the tenant and office entities; there is no observed separate schema/database per firm or PostgreSQL row-level security policy in reviewed code. Key relationships:

```mermaid
erDiagram
  Firm ||--o{ Branch : owns
  Firm ||--o{ UserFirmRole : memberships
  CustomUser ||--o{ UserFirmRole : belongs
  Branch o|--o{ UserFirmRole : assigned
  Firm o|--o{ Case : owns
  Branch o|--o{ Case : office
  Client ||--o{ Case : client
  CustomUser o|--o{ Case : assigned_advocate
  CustomUser o|--o{ Case : assigned_paralegal
  CustomUser o|--o{ Case : solo_advocate
  Case ||--o{ Hearing : history
  Case ||--o{ CaseActivity : activities
  Case ||--o{ CaseDraft : drafts
  Case o|--o{ UserDocument : files
  Case o|--o{ CalendarEvent : calendar
  CalendarEvent }o--o{ CustomUser : assigned_to
  Firm o|--o{ Client : belongs
  CustomUser o|--o{ Client : user_account
```

A nullable firm supports solo practice. Branch is optional, including unassigned firm users. A Branch belongs to exactly one Firm; Court and Bench are judicial concepts, independent of Branch. UserFirmRole permits roles across firms, while CustomUser.firm and user_type are the current context and may change. A case client is mandatory. The case owner is either firm context or a solo advocate, an application convention that is not currently enforced as a model-level XOR constraint.

### 2.3 Authentication, role authorization and subscription

- CustomUser extends Django AbstractUser. The backend exposes username/password login, email/phone OTP, account recovery, and token logout via `backend/accounts/views.py` and [accounts/urls.py](backend/accounts/urls.py). DRF TokenAuthentication is the configured default. The frontend stores the token and user context in local storage and injects the authorization header in `customFetch`; AuthGuard checks role and redirects users to their intended portal. A browser role check does not enforce API permissions.
- Roles include platform_owner, partner_manager, super_admin (Firm Owner), admin (Firm Admin), advocate, paralegal and client. The active firm's membership, branch and assignments determine access in individual views. `UserFirmRole` links user, firm, branch and role, with active and last-active flags. `switch_firm` adjusts active context. `IsSubscriptionActive` is used by the primary case view and selected other views. Verify explicit declarations on each route, since overriding permission_classes replaces defaults.
- Relevant implementation: [accounts/models.py](backend/accounts/models.py), [accounts/views.py](backend/accounts/views.py), [firms/permissions.py](backend/firms/permissions.py), [AuthGuard.tsx](frontend/components/platform/AuthGuard.tsx), [fetch.ts](frontend/lib/fetch.ts), [audit/middleware.py](backend/audit/middleware.py).
- CaseViewSet: Platform Owner can list all. Firm customers are scoped to active firm; advocates/paralegals additionally to assigned cases. Firm Admin uses branch filtering if a non-null active branch membership exists; an unassigned admin currently falls back to firm case access. Solo advocate reads own solo cases; client sees cases of client profiles in active firm. Other user directory rules are stricter than this in parts of the app. Align import and subsequent case/document access explicitly before release.
- Important isolation gaps from source inspection: HearingViewSet and CaseDraftViewSet use only case__firm equality (including null); this can overexpose firm or solo records compared with case visibility. Standard create checks the selected advocate's direct firm but lacks complete validation of cross-tenant client, branch and paralegal IDs. ClientField resolves direct client IDs globally, and its user-account fallback can select a profile using query parameters. Updates have no equally comprehensive reassignment validation. Document list visibility for advocate includes entire firm, and some special filing-pack actions allow anonymous access. Calendar regular list for firm staff uses created_by/assigned_to instead of all-firm access claimed in comments. These are specific existing code findings requiring regression/security tests, not confirmed production exploits. Import must use a stricter shared policy and regressions must cover all linked objects.

### 2.4 Background execution and scheduling

No Celery, RQ, APScheduler or durable worker/broker is declared in requirements or identified in reviewed deployment/routes. There are in-process Python threads and per-case mutexes for PDF recompilation/version migration in `documents/services/pdf_merger.py`; case updates can also trigger synchronous recompilation. Calendar reminder fields and task records exist. No existing court refresh job, retry queue, reminder dispatcher or durable cross-process schedule was verified. Threading is unsuitable for guaranteed sync across Gunicorn restarts. Initial import can be synchronous at confirmation, with bounded parsing; future scheduled jobs can use Django management commands invoked by cron/systemd, backed by database job records and locks, before adopting any queue framework.

## 3. Current case-management schema

The detailed source-derived field inventory is in Appendix A. The following summarizes key semantics and constraints. C(n) denotes CharField(max_length=n); Date and DateTime are distinct. Null/blank rules and relationship declarations are in the appendix.

| Actual model (file) | Relevant fields and data types | Associations / constraints |
|---|---|---|
| Case ([cases/models.py](backend/cases/models.py)) | id UUID PK; case_title C255 blank; case_number C100 blank; cnr_number C50 nullable; case_type C100 required; case_no C50, case_year C10, advocate_ref_no C100, unregistered_no C100, registered_case_no C100, registration_number C100 nullable; filing_stage C30; is_registered bool; filing_date Date nullable; next_hearing_date DateTime nullable | firm FK nullable CASCADE; branch nullable SET_NULL; client FK non-null CASCADE; solo_advocate, assigned_advocate, assigned_paralegal nullable user FKs SET_NULL. No unique CNR or registration number, no explicit case-specific indexes/tenant constraints (FK indexes supplied by ORM). |
| Case (court and participants) | court_name C255; court_no C50; judge_name C255; district/state C100; petitioner_name/respondent_name/opposing_counsel C255; representing C50; all nullable/blank | Single string for each role; no normalized court, court bench, judge roster or party model. Internal assigned advocate is a user FK, not court counsel. |
| Case (workflow and fees) | category C20; status C20; stage C50; priority C10; description/case_summary/payment_terms/loe_notes Text; billing_type C20; estimated_value and total_fee Decimal(12,2); hearing_fee Decimal(10,2); additional_expenses C255 | Workflow status and filing lifecycle are separate. Financial/private fields must remain manual. |
| Hearing (cases/models.py) | id UUID PK; hearing_date DateTime required; purpose C255; judge_remarks Text; status C20 scheduled/completed/adjourned; order_passed Text; created_at/updated_at DateTime | case FK CASCADE, related_name hearings; no external event ID, explicit previous hearing/date-only semantics, hearing judge FK, order FK or uniqueness. |
| CaseActivity (cases/models.py) | UUID, activity_type C100, description Text, previous_status/new_status C20 nullable, created_at | case FK CASCADE; performed_by user FK SET_NULL. Separate from external court event/history. |
| CaseDraft (cases/models.py) | UUID, title C255, content Text, draft_type C100, status C20, version int, timestamps | case and created_by FKs CASCADE. A draft is internal work product, not an official order. |
| UserDocument ([documents/models.py](backend/documents/models.py)) | UUID, document_type C50 (includes order and judgment), document_title C255, document_number C100, document_file FileField, document_date Date, description Text; verification/soft-delete metadata, version int, annexure C100, custom_sequence int, bookmark_group C150, section flags | uploaded_by/firm/client/case FKs, parent_document self-FK; file is required for actual document row. No court-order identifier/URL or order-date/type structured record independent of file. |
| Client ([clients/models.py](backend/clients/models.py)) | UUID, first_name/last_name C100, email EmailField blank, phone_number C20, address/brief_summary Text, profile_image ImageField | nullable firm, assigned_advocate, user_account; unique_together(user_account, firm); one account can have multiple firm-scoped profiles. Public litigants are not automatically clients. |
| Lead (clients/models.py) | UUID, prospect name/phone/email, title, category/case_type, opposing_party, summary, intake status, fee and timestamps | firm/client/assigned_advocate FKs; converted_case OneToOne, optional. Existing convert operation is another case creation path. |
| CalendarEvent ([calendar_events/models.py](backend/calendar_events/models.py)) | UUID, title C255, description/notes Text, event_type C20, priority C10, status C20, start_datetime/end_datetime required, all_day bool, location/court_name C255, reminder_time nullable DateTime, reminder_sent bool | nullable firm/case/client/created_by, many-to-many assigned_to; indexes declared in appendix; no direct Hearing FK. |
| CaseResearch ([cases/models_prelitigation.py](backend/cases/models_prelitigation.py)) | title/content, case_citation C500, court_name C255, judgment_date Date nullable, act_name C255, section_number C100, reference_document FileField | belongs to case; intended to record research rather than a definitive current statutory provision or court order. |
| CustomUser / UserFirmRole ([accounts/models.py](backend/accounts/models.py)) | UUID, user_type C20, name/email/phone inherited or declared, bar_council_registration/state C100, membership user_type C20, is_active/is_last_active | unique phone; UserFirmRole unique_together(user, firm); branch nullable. Court listing of legal counsel is distinct from internal account. |
| Firm/Branch ([firms/models.py](backend/firms/models.py)) | UUID, firm_name C255 and firm_code C50 unique, branch_name C255/branch_code C50, contact/location/status | Branch unique within firm by branch_name. Branch is office structure, not court bench. |

### 3.1 Number lifecycle and status

Case.save() is important. Empty title and year are derived; case_number and advocate_ref_no are synchronized, and case_no may inherit the internal reference. Filing stage `filing` clears registration_number and marks is_registered false. `checking` creates a synthetic diary-like value when absent and writes it to registration_number. `registered` sets is_registered true and synchronizes registration_number/registered_case_no. A pre-litigation case becomes court_case when checking or registered. Thus an import that merely fills case_number and leaves filing_stage at its default will present a court-registered case incorrectly.

Case status values are pending, open, in_progress, on_hold, closed, won, lost, with compatibility values pre_litigation, running, disposed, created, filed, evidence, hearing and judgment. Stage values include initial_consultation, document_collection, case_research, notice_drafting, negotiation, case_filing, hearing, evidence, judgment, appeal, execution and closed. These are internal workflow stages, not a complete map of court terminology. Preserve external status and purpose verbatim and map conservatively. Never infer won/lost from disposed status.

Case.case_type is free text. `frontend/lib/caseTypes.ts` contains a static type list (e.g. BLAPL, CMP, WP(C) variants where supported), used through CaseTypeSelect; it carries no official court/bench-specific type ID. Court name, court room, judge and CNR are manually entered. No registration_date, official filing-number-specific field, dedicated government diary number, last-heard date, bench identifier, normalized acts, party/counsel arrays, or external-order records were found in Case.

### 3.2 Calendar behavior to reuse carefully

Case.save and Hearing.save both create or update hearing CalendarEvents when date changes; default duration two hours, assigned advocate/paralegal/client, reminder at 24 hours before. Case matching uses old next-hearing date, Hearing matching uses date and truncated purpose. UUIDs have defaults before insert, so the save code's self.pk-is-None new-record check is not a reliable creation test (lookup failure still leaves old date empty). Completed/adjourned Hearing status produces completed events in that path. Changing status without date changes is not guaranteed to update the event. Clearing next-hearing date may leave an old event. Importing both summary and history through these hooks could duplicate or move a manual event and schedule historical notifications. Design an explicit, idempotent reconciliation service with a stable source reference. Do not create duplicate history/calendar rows for the same hearing, or send historical reminders.

## 4. Existing backend API inventory

See Appendix B for the exact DRF routes and action suffixes, source locations and declared serializers/permissions. All URLs use trailing slashes. Standard ModelViewSet base operations: GET list, POST create, GET/PUT/PATCH/DELETE detail. Exceptions/restrictions are noted. Typical lists use count/next/previous/results with default page size 20; custom actions can return arrays or custom objects. Examples are illustrative subsets of responses based on code, not captured responses.

| Existing route prefix / action | Method / purpose | Class; serializer; authorization |
|---|---|---|
| /api/cases/cases/ | GET/POST; list/create | CaseViewSet / CaseSerializer; authenticated, subscription; create role check |
| /api/cases/cases/{id}/ | GET, PUT, PATCH, DELETE | Same; queryset scope, custom destroy role check; nested hearings, drafts, activity, service_attempts |
| /api/cases/hearings/ | GET/POST and detail CRUD | HearingViewSet / HearingSerializer; authenticated, case__firm scope |
| /api/cases/drafts/ | GET/POST and detail CRUD, by-advocate GET | CaseDraftViewSet / CaseDraftSerializer; authenticated; case__firm scope. by-advocate action builds cases but uses draft serializer, a mismatch |
| /api/clients/ | CRUD, my-clients, advocates, by-user/{user_id}, {id}/cases, {id}/documents; choose-advocate POST | ClientViewSet / ClientSerializer; authenticated; role-specific logic |
| /api/leads/ | CRUD, pipeline-stats GET, {id}/convert POST | LeadViewSet / LeadSerializer; authenticated; CRM conversion |
| /api/firms/; /api/branches/ | CRUD and admin assignment actions; law firm/office lookup | FirmViewSet/FirmSerializer; BranchViewSet/BranchSerializer; auth and subscription policies, role restrictions |
| /api/documents/ | GET/POST, record GET/PUT/PATCH/DELETE; restore, permanent-delete | UserDocumentViewSet / UserDocumentListSerializer or UserDocumentSerializer; authenticated, role scoping; DELETE soft-deletes |
| /api/documents/by_case/?case_id={id}&section=all | GET; case files plus filing-pack information | Same view; section-specific filtering; check source action scope |
| /api/documents/generate-merged-pdf/, filing-pack-items/, reorder-filing-pack/, set-bookmark-group/, filing-pack-manifest/ | POST, GET, POST, POST, GET respectively | Same view; PDF consolidation and manifest; items/manifest allow anonymous by existing override |
| /api/documents/court-form-templates/, filled-court-forms/, templates/, filled-templates/, case-signatures/, personalized-templates/, draft-versions/ | CRUD and specialized actions | views_templates.py/views_versions.py; template, signature and version serializers; see Appendix B |
| /api/cases/document-requests/, service-attempts/, document-checklists/, case-document-checklist/, case-research/, legal-notices/ | CRUD and specialized actions | Respective view/serializer files; see Appendix B |
| /api/calendar/events/ | CRUD; grouped views and mutations below | CalendarEventViewSet; CalendarEventListSerializer for list, PlatformOwnerEventSerializer for owner, CalendarEventSerializer otherwise; authenticated |
| /api/calendar/events/month_view/, week_view/, day_view/, upcoming/, today/ | GET; year/month/date filters | Same view; grouped and dated responses |
| /api/calendar/events/{id}/mark_completed/, {id}/cancel/ | POST | Same view, scoped object |
| /api/calendar/events/broadcast/, by-firm/{firm_id}/, by-advocate/{advocate_id}/, by-client/{client_id}/ | POST/GET/GET/GET | Dedicated platform-owner actions |
| /api/documents/annotation-shares/notifications/, {id}/seen/ | GET/POST | PdfAnnotationShareViewSet, IsAuthenticated; shared-draft notifications, not general hearing reminders |
| /api/audit-logs/, /api/firm-activity/, /api/firm-activity/people/ | GET | AuditLogViewSet / AuditLogSerializer, FirmActivityView / FirmActivitySerializer, FirmActivityPeopleView; owner/super-admin scoped permissions. |

### 4.1 Existing request/response examples

Normal manual case creation (dummy UUIDs; client must exist in actor scope):

```http
POST /api/cases/cases/
Authorization: Token <redacted-placeholder>
Content-Type: application/json
```

```json
{
  "case_title": "Example civil matter",
  "client": "00000000-0000-4000-8000-000000000001",
  "assigned_advocate": "00000000-0000-4000-8000-000000000002",
  "case_type": "WP(C)",
  "category": "court_case",
  "status": "open",
  "filing_stage": "filing",
  "case_number": "REF-001",
  "court_name": "High Court of Orissa",
  "state": "Odisha",
  "district": "Cuttack",
  "filing_date": "2026-12-18"
}
```

201 response subset: `{"id":"00000000-0000-4000-8000-000000000010","case_number":"REF-001","is_registered":false,"registration_number":null,"client_name":"Example Client","hearings":[],"activities":[{"activity_type":"case_created"}],"drafts":[]}`. GET detail returns same serializer with nested history. PATCH detail with `{"stage":"hearing","next_hearing_date":"2026-12-22T05:00:00Z"}` generally returns updated case, triggers calendar handling and potentially PDF regeneration; no source-level import provenance. GET list `?search=REF-001&category=court_case&ordering=-created_at&page=1` returns page envelope. DELETE normally returns custom 200 with detail/deleted on CaseViewSet, unlike standard 204.

Hearing create `POST /api/cases/hearings/`: `{"case":"00000000-0000-4000-8000-000000000010","hearing_date":"2026-12-22T05:00:00Z","purpose":"Directions","status":"scheduled"}`. 201 subset `{"id":"00000000-0000-4000-8000-000000000011","purpose":"Directions","status":"scheduled","order_passed":""}`. Update result via PATCH detail. This generic write path requires stronger case authorization before import.

Document upload `POST /api/documents/` multipart fields: case=<case UUID>, document_type=order, document_title=Example order, document_date=2026-12-18, document_file=<PDF>, is_in_other_documents=true, is_in_all_documents=false. 201 subset `{"id":"00000000-0000-4000-8000-000000000012","document_type":"order","document_title":"Example order","verification_status":"verified","file_url":"/media/example.pdf"}` for an eligible advocate/admin. Existing verification status represents internal upload policy, not official certification. For import, make court origin and review status explicit; avoid automatic insertion into filed bundles.

Calendar create `POST /api/calendar/events/` body `{"title":"Example hearing","event_type":"hearing","case":"00000000-0000-4000-8000-000000000010","start_datetime":"2026-12-22T05:00:00Z","end_datetime":"2026-12-22T07:00:00Z","assigned_to":["00000000-0000-4000-8000-000000000002"]}`. 201 returns event ID, timestamps, relations and status. The event-type and status choices are defined on CalendarEvent. CalendarEventListSerializer returns a reduced list representation. See serializer files for full fields. GET notifications returns shared-draft notification data and unread counts, not court updates.

Additional representative existing API contracts (dummy values; examples abbreviated):

| Request | Illustrative response | Notes |
|---|---|---|
| GET /api/branches/ | `{"count":1,"next":null,"previous":null,"results":[{"id":"00000000-0000-4000-8000-000000000013","branch_name":"Example Branch","admin_details":null,"associated_admins":[]}]}` | Branch directory only, no judicial bench lookup. |
| GET /api/clients/ | `{"count":1,"results":[{"id":"00000000-0000-4000-8000-000000000001","first_name":"Example","last_name":"Client","full_name":"Example Client"}]}` | ClientSerializer resolves firm-scoped profiles. |
| POST /api/clients/ with `{"first_name":"Example","last_name":"Client","phone_number":"9000000000"}` | `{"id":"00000000-0000-4000-8000-000000000001","first_name":"Example","last_name":"Client"}` | Existing permitted client creation; do not trigger this automatically from a petitioner name. |
| GET /api/documents/by_case/?case_id=00000000-0000-4000-8000-000000000010&section=all | `[{"id":"00000000-0000-4000-8000-000000000012","document_type":"order","document_title":"Example order"}]` | Specialized array response with merged pack/document page metadata when applicable. |
| GET /api/calendar/events/month_view/?year=2026&month=12&event_type=hearing | `{"year":2026,"month":12,"events":[{"title":"Example hearing","event_type":"hearing","start_datetime":"2026-12-22T05:00:00Z"}]}` | Returns filtered month events. |
| GET /api/documents/annotation-shares/notifications/ | `{"unread_count":1,"results":[{"id":"00000000-0000-4000-8000-000000000014","document_title":"Example draft","shared_by":"Example Advocate","access":"view","notified_at":"2026-12-18T12:00:00Z","unread":true}]}` | Scoped to actual share recipients, up to 10 results. |
| GET /api/cases/document-requests/by-case/?case_id=00000000-0000-4000-8000-000000000010 | `[{"document_title":"Example requested order","status":"pending"}]` | Existing user document-request workflow (separate from court lookup). |

### 4.2 Existing eCourts scaffold (verified source, unverified service)

`ECourtService` in [cases/ecourts.py](backend/cases/ecourts.py) reads configured base URL/key from Django settings, makes requests POST with JSON and timeout, and wraps success/error. No secret values inspected or included. Relative **external-provider** paths in code: district-court/case, district-court/search/party, district-court/search/advocate-name, district-court/search/filing-number, district-court/search/advocate-number, district-court/cause-list, high-court/case, central-administrative-tribunal/case-number. These are configured-provider contracts, not verified official government endpoints. No High Court case-number search implementation or court/bench/type catalog found.

| Actual AntLegal router URL | Method | Input/behavior |
|---|---|---|
| /api/cases/drafts/import_from_ecourts/ | POST | cnr_number, court_type (defaults district-court), client_id, assigned_advocate_id; fetch, parse and immediately attempt Case creation |
| /api/cases/drafts/search_ecourts_by_party/ | POST | name, stage, year, district_id, complex_id |
| /api/cases/drafts/search_ecourts_by_advocate/ | POST | name, stage, district_id, complex_id |
| /api/cases/drafts/search_ecourts_by_filing_number/ | POST | filing_number, filing_year, district_id, complex_id |
| /api/cases/drafts/get_cause_list/ | POST | date, type, court_id |
| /api/cases/drafts/{id}/sync_with_ecourts/ | POST | attempts to fetch CNR of get_object and overwrite status, next date and judge |

Import request example existing code expects `{"cnr_number":"ODHC010611802025","court_type":"high-court","client_id":"00000000-0000-4000-8000-000000000001"}`. Intended success envelope is 201 `{"message":"Case imported successfully from E-Courts","case":{...}}`; failure 400 error/details. **Do not use this in production as-is.** Docstrings refer to a different path than router. Serializer is CaseDraftSerializer on this class so serializing Case can raise; sync get_object returns CaseDraft (no cnr_number), and by-advocate similarly selects Case objects. The raw create bypasses CaseViewSet's permission/subscription/assignment/activity validation; optional client_id conflicts with non-null Case.client, IDs are globally resolved, no duplicate or transaction guard, defaults registration to filing, forces running status, omits branch and history, and exposes exception details. A post-create response error can leave an inserted case behind. The parser handles only flat identifiers, parties, court/judge, filing date, next hearing, status, district/state, with no verified response schema or date normalization. Sync would overwrite status/judge/date without conflict preview, and infers court type from substring HC. Existing frontend does not call an import or sync API in examined case views/API constants. Repository contains `ecourts_postman_collection.json` and `backend/test_ecourts_api.py`; these are not evidence that an authorized provider is available and were not executed.

## 5. Existing frontend workflow

| Surface | Verified implementation and paths |
|---|---|
| Case list | `frontend/components/platform/page-templates.tsx` exports CasesPage. Routes `app/(platform)/{advocate,firm-admin,super-admin,paralegal,client}/cases/page.tsx` use it with role-specific props. Category/registration filters, search/sort/table, status, client and advocate, number/ref, location/hearing. Where category support is enabled it traverses API pages; other contexts can stop at first page. The existing action is primaryHref/primaryLabel rendered through ActionLink in CasesPage (around line 949). |
| New case | `app/(platform)/{advocate,firm-admin,super-admin}/cases/new/page.tsx` render `components/platform/CaseAddForm.tsx`. Role-specific redirectBase. React state holds form, options, wizard step, field errors, loading/success; category may be passed in query. Fetches assigned MY_CLIENTS for advocates, user lists for others, advocate/paralegal and branch choices. Uses customFetch and API.CASES.CREATE. |
| Court selection | CaseTypeSelect + `lib/caseTypes.ts` static choices. Court name is plain input in CaseAddForm. CaseAddForm uses a static STATE_OPTIONS dropdown and free-text district input. Geographic selections elsewhere in the UI are not a High Court/bench service. CNR is optional string. Course-specific case-type codes and bench selection need new data. |
| Detail | `components/platform/CaseWorkspace.tsx` used by advocate, super-admin, firm-admin and client detail routes. Loads API.CASES.DETAIL with AbortController; shows overview, parties, court info, client data, documents/drafting and hearings. CaseSidebar and CaseWorkspaceShell support navigation using `lib/caseWorkspace.ts`. Paralegal detail uses shared template implementation. |
| Edit | `CaseEditWorkspace.tsx` for advocate and firm-admin, `CaseViewEditForm.tsx` (CaseEditForm) for super-admin. Workspace also has details modal and PATCH. Existing UI lifecycle and CNR field display provide reuse points. |
| Hearings | CaseWorkspace's Hearings tab reads nested caseData.hearings, sorts latest first, shows purpose, judge remarks, order_passed and status, links to calendar. It is primarily display; Calendar UI via `ProfessionalCalendar.tsx`, `hooks/useCalendarEvents.ts`, `lib/calendar-utils.ts` manages events. No live court hearing feed. |
| Documents & orders | `DocumentManager.tsx`, `CaseDocumentTable.tsx`, `DocumentViewer.tsx`, `CourtFormsManager.tsx`, `DocumentRequests*.tsx`, `DocuMindIntegration.tsx`. Orders/judgments can be ordinary documents and hearing text; no distinct official order collection. Draft sharing uses `annotation-shares.ts` and DraftNotifications. |
| API & state | `frontend/lib/api.ts` centralizes endpoint constants (case list/create/detail, documents, calendar); customFetch adds Token header and handles JSON/FormData, errors and cancellations. React local state, effects, context for topbar, routing/query parameters and hooks. No centralized Redux store was identified. New endpoint definitions must live in api.ts in accordance with the project's established practice. |

### 5.1 Manual case creation versus import

1. Open CasesPage and use Add/New Case.
2. CaseAddForm loads client/assignment/branch choices. Enter title, reference, case type, year, internal stage/status, optional financial details, court details and parties.
3. Submit strips empty optional values, parses monetary fields and **always resets new matters to filing, is_registered=false, clears court registration/diary IDs and sets internal reference/case number/year**. This is appropriate for its manual initiation workflow but cannot directly serve a registered-case import.
4. CaseViewSet validates serializer and permission, sets acting firm or solo owner, uses branch logic and assigned advocate, creates case, may assign client to advocate, records CaseActivity. Case.save handles lifecycle and next hearing.
5. UI redirects and case detail fetches saved case.

Recommended integration point: an import button beside the existing ActionLink, visible in authorized creation contexts (advocate, firm-admin, super-admin; Platform Owner only if a deliberately scoped admin workflow is approved). Build separate import wizard and confirmation, reuse visual fields/options and case detail, do not route imported registration numbers through the manual submit-reset logic.

## 6. Official eCourts discovery and feasibility

### 6.1 Verified external surfaces (18 December 2026)

- [Official High Courts Services home](https://hcservices.ecourts.gov.in/hcservices/) documents CNR lookup using 16 alphanumeric characters and alternative case status search by court, bench and identifiers. It also provides separate court-order search. The [case-number help](https://hcservices.ecourts.gov.in/hcservices/main.php) describes the case-registration type, number, year and CAPTCHA flow.
- The [provided Odisha/Orissa landing URL](https://hcservices.ecourts.gov.in/ecourtindiaHC/index_highcourt.php?state_cd=11&dist_cd=1&stateNm=Odisha/) resolves to an official case status page. The [indexed Odisha case-number form](https://hcservices.ecourts.gov.in/ecourtindiaHC/cases/case_no.php?court_code=1&dist_cd=1&stateNm=Odisha&state_cd=21) exposes old/new case number options, type selector, case number (up to seven digits), four-digit year, CAPTCHA and a result table with party names and detail links. Both state codes 11 and 21 occur in public indexed URLs. Treat them as opaque provider identifiers, validate via actual portal navigation before hardcoding. The [official filing-number form](https://hcservices.ecourts.gov.in/ecourtindiaHC/cases/c_index.php?court_code=1&dist_cd=1&stateNm=Odisha&state_cd=21) confirms that filing number is a distinct search option.
- The [High Court of Orissa eCourts mobile app guide](https://www.orissahighcourt.nic.in/uploads/announcement/announcement-1778495490.pdf#page=18) documents alternative search criteria and a case-history view after choosing a matching case. Its [earlier illustrated guide](https://orissahighcourt.nic.in/ecourts-mobile-app/eCourts_Services_Mobile_App_English.pdf#page=21) illustrates separate case particulars, parties/counsel, acts, hearing history and final orders/judgments. Availability and format vary per case and portal. [Orissa High Court e-filing FAQ](https://orissahighcourt.nic.in/e-filing/faq.php) confirms court portfolio search/import/export options within official systems; that does not confer access to their internal APIs.
- No supported public no-cost case-level JSON API for AntLegal was identified. Department of Justice material describes the NJDG Open API for government departments using departmental credentials. This does not establish eligibility, private-law-firm access, per-case coverage, or pricing for AntLegal. Discuss authorized access with the relevant court/eCommittee/NIC if this is a requirement. [Department of Justice annual reporting, NJDG API](https://www.doj.gov.in/static/uploads/2025/09/34b4c8790cdb20aa6d9522fd53601037.pdf#page=160).
- Official [terms](https://hcservices.ecourts.gov.in/hcservices/static_pages_for_HC/static/terms.php) and [disclaimer](https://hcservices.ecourts.gov.in/hcservices/static_pages_for_HC/static/disclaimer.php) describe reference-only information and potential inaccuracies/delays. Review permitted receipt, reuse, storage and automation with the court before using a direct connector. Display source and retrieval time, and require legal staff to verify important deadlines and orders with official records.

Test CNR inputs (format-valid, 16 characters each): `ODHC010611802025` and `ODHC010434472025`. Successful case retrieval, populated fields, actual court/bench IDs, portal search transport, order-link lifetimes, export availability and as-of-date status remain unverified. The review read public pages and search guidance; it did not submit case searches or harvest real case records.

### 6.2 Acquisition options and zero subscription cost

| Option | API subscription cost | Functional scope | Dependency / recommendation |
|---|---|---|---|
| Official browser handoff + manual structured entry | No additional paid API required | Users search manually by CNR or case number, complete CAPTCHA on court site, enter/copy returned fields into AntLegal preview. Both paths work as guided workflows; capture accuracy depends on user. | **MVP fallback and recommended starting point.** Confirm exact workflow with legal staff. |
| User-provided case history (permitted copied text or downloaded HTML/PDF) | No additional paid API required | Parse uploaded/copy-pasted result to prefill case particulars, parties, history and orders. Support manual correction for unknown or missing values. | Validate available result formats, obtain sanitized representative fixtures, PDF text extraction via existing stack. No arbitrary scripts or source HTML execution. |
| Authorized user-assisted connector | To be confirmed, potentially zero API fee | In-product search, matching candidates, preview and direct import if allowed by provider. User completes required challenge in supported interface/session. | **Conditional** on portal/provider permission and documented workflow, CORS/session handling, actual schema and sustainable access. CAPTCHA normal use only. |
| Authorized official or contracted API | Unknown | Potentially direct search, lookup, scheduled synchronization and order retrieval. | Confirm entitlement, authentication, field coverage, costs, quotas and terms before adopting. Provider-neutral adapter. |
| Public site scraping with unattended CAPTCHA handling / another CRM's private endpoints | Excluded | Excluded from design | Not part of AntLegal architecture. |

The official interactive portal is not equivalent to a supported machine-data API. Browser handoff cannot automatically read a different origin's authenticated DOM through ordinary Next.js code. Do not base MVP on embedding the portal inside an iframe or reverse proxying a protected UI. If authorized session-based retrieval is available, keep upstream sessions ephemeral on the backend; user solves the genuine challenge, retry requires a new challenge after expiration, and no background completion or automated recognition. Manual import remains available if portal networking, CAPTCHA, or permission prevents integrated retrieval.

### 6.3 Proposed end-to-end UX

Button **Import from eCourts** beside Add Case in the shared CasesPage. On authorized firm/solo context:

1. **Search method:** CNR or case number. Default High Court of Orissa for method B; method A accepts normalized uppercase 16-character alphanumeric CNR with surrounding/format separators removed. Retain raw entered identifier for review. Do not guess jurisdiction solely from arbitrary substring patterns.
2. **CNR:** validate length/format then use the available authorized connector or open official CNR lookup. If no automated authorized connector, guide the user to the portal, challenge, and paste/upload permitted returned history. Empty result, challenge expired, multiple results, portal failure and missing fields each have a distinct UI state.
3. **Case number:** select High Court from approved local catalog; then Bench (including court's sole/default bench, if documented); then type scoped to those selections. Reset dependent selections on change. Accept numeric serial (preserve zeros) and four-digit year with court-specific validation. Include optional old/new number strategy when applicable. Search returns results with CNR if exposed, number/type/year, party names and status. On manual handoff, user selects result on portal then captures that result in AntLegal. An authorized connector may instead return candidates to AntLegal.
4. **Preview:** structured source metadata plus all court data sections. Distinguish missing/unreported from blank/empty history. Explain parse warnings or truncated/unsupported fields. Show dates in IST, without manufacturing time where source supplies only a date. Check selected CNR/number consistency.
5. **Internal attachment:** existing same-scope client (mandatory), representing side, internal advocate, branch (optional if allowed), optional paralegal. Add client manually with consent if no profile exists, and never create an account or send an invitation simply from a party name. Assign users from current firm/membership; branch restrictions for admins. Allow choosing private internal title/reference, billing/stage only as needed. Check duplicate and show existing visible case. Display proposed field changes when refreshing.
6. **Confirm:** persist exactly preview version+selection in transaction, return existing/success case ID and applied/ignored/warnings. Show case detail, source, latest retrieval date, history and linked documents. On retry, return same result or a clear conflict. Cancel leaves case tables untouched.

## 7. Field mapping and missing functionality

**Existing** means a usable target exists with limits. **New** means use an extension or separate record to avoid losing data. Internal fields are explicitly preserved.

| Source datum | Existing target | Mapping rule / required improvement |
|---|---|---|
| Case CNR | Case.cnr_number C50 | Normalize to uppercase ASCII, 16 chars for import, validate, index and scope uniqueness. Preserve legacy malformed values for review. |
| Jurisdiction and High Court | Case.court_name / district / state | Use human display fields and new canonical provider court identity. Do not assume state based on opaque portal ID. |
| Bench | No dedicated field; court_name is free text | CourtBench FK in external link; keep bench label/code. Separate from firm branch. |
| Case type | Case.case_type | Map official code and label without confusing a backend ID with visible abbreviation. New CourtCaseType mapping. |
| Case registration number and year | Case.case_no, case_year, registered_case_no, registration_number | Separate serial/year/display identifier. Set filing_stage=registered and is_registered true when official registration confirmed; avoid internal reference collision. Raw values persist. |
| Filing number | No authoritative field; advocate_ref_no is internal | New external filing_number string plus raw filing year if separate; never overwrite internal advocate reference. |
| Filing date | Case.filing_date nullable Date | Parse strict jurisdiction date patterns; absent stays null. |
| Registration date | None | New nullable Date. |
| Diary/scrutiny number | Case.unregistered_no / registration_number | Store source diary number when explicitly present; keep official and internally generated numbers distinct. Existing check-stage synthetic diary needs explicit import behavior to avoid fabricated source data. |
| Case title / short number | Case.case_title / case_number | Initialize descriptive title if new; preserve manually edited title/reference. |
| Petitioner(s) / respondent(s) | Case.petitioner_name / respondent_name C255 | Display summary only if fits; new CourtParty rows preserve full names, side, order and multiple parties. |
| Court counsel for both sides | Case.opposing_counsel C255; internal assigned_advocate FK | New CourtCounsel rows or party counsel JSON; map opposing summary only after user sets representing side. Never resolve accounts by name automatically. |
| Judge(s), room/court number | Case.judge_name / court_no | Current summary + roster preserved in snapshot or hearing-level judge fields; distinguish judge on listing from historical judge. |
| Case status | Case.status | Store raw external label; map pending/open/disposed by explicit rule. Unknown retains internal status and review flag. |
| Court stage/purpose | Case.stage; Hearing.purpose | Raw external stage/purpose separate from internal legal workflow. Use approved mapping only. |
| Last/previous hearing | Derivable from Hearing; none dedicated | Persist date-only if available, distinguish actual last listing from next scheduled date. |
| Next hearing | Case.next_hearing_date DateTime | Preserve court date separately; only create calendar entry using approved all-day policy or verified time, avoid false midnight deadline. |
| Hearing history | Hearing | Existing case FK, date/purpose/remarks/status. Add stable source identity, source date/time precision, court/judge, optional next date, raw event info, provenance. Upsert history idempotently, retain duplicates only when source differentiates. |
| Acts and sections | CaseResearch.act_name / section_number are research fields | New CaseCourtProvision record, allow multiple acts/sections; preserve original citation text and avoid silently replacing existing research. |
| Orders and judgments | UserDocument(document_type order/judgment), Hearing.order_passed | New CaseCourtOrder metadata with order date/number, type, source key, URL if permitted, optional document/hearing FK. Use document record only after an actual file is available. |
| Source URL, fetched time, provider, parse warnings, original fields, synchronization | None on Case | New ExternalCourtCase, CourtCaseSnapshot and import/audit tracking. |
| Client/representing / branch / assigned advocate / assigned paralegal | Existing FKs and representing | Explicit internal user selection; do not infer from public counsel/party names. |
| Billing, LOE, case summary, descriptions, private notes, custom documents | Existing Case financial/notes and document fields | Never overwrite from court lookup; copy only a user-reviewed source summary into a separate external field. |

## 8. Proposed backend architecture and database changes

All items in this section are proposals. No migration has been created.

### 8.1 Components

```mermaid
flowchart TD
  A[CasesPage Import from eCourts] --> B[Import wizard: search or manual capture]
  B --> C[Django court-import API]
  C --> D[Role, firm, branch and subscription validation]
  D --> E[Provider adapter selector]
  E --> F[Manual capture parser]
  E --> G[Authorized court/provider connector if available]
  F --> H[Normalized snapshot and preview]
  G --> H
  H --> I[Duplicate check and field diff]
  I --> J[User confirms with client and assignments]
  J --> K[Atomic case and provenance write]
  K --> L[Case, history, order metadata and activity]
  L --> M[Calendar reconciliation and optional guarded document attachment]
```

Suggested new module `backend/cases/court_import/` (or dedicated courtdata app if maintainability benefits). Separate provider interface, Odisha adapter, parser/normalization, permissions and commit/reconciliation service. Keep transport contracts outside Case.save and existing ECourtService, using its conceptual interface only after provider audit. Centralize frontend endpoints in `frontend/lib/api.ts`. Proposed `frontend/components/platform/ECourtsImportWizard.tsx` and shared types. Use existing DRF, ORM, HTTP requests and PDF extraction where appropriate. Avoid introducing packages until representative formats justify them.

Provider methods conceptually `catalog()`, `search(query, context)`, `fetch_case(candidate)`, `capture(content)`, `fetch_order(ref)`. Each returns typed results with provenance, access status (including requires_user_action), structured errors and original values. Allow adapter capabilities to differ. The application, not adapter, handles tenancy, selection, duplicates and internal assignments.

### 8.2 Proposed minimum persistent schema

| New / extended entity | Fields and constraints (design) | Rationale |
|---|---|---|
| CourtCatalog / CourtBench / CourtCaseType | UUID PK; provider/source; canonical court code, label and state; bench code/label and FK Court; type code/label and FK Bench; active bool; refreshed_at DateTime. Unique provider court, court+bench code, bench+case-type code respectively | Curated official identifiers and display names; stable dropdowns. Global reference data only, no private matter data. |
| ExternalCourtCase | UUID; OneToOne Case or unique(case, provider) if multi-provider; firm nullable FK + solo_owner nullable FK (exactly one scope); provider, court/bench/type FK, CNR Char(16) nullable, normalized identification tuple, official filing_number/year and registration_date nullable, raw status/stage, previous/next date-only nullable, last_success_at, source URL, sync state | Canonical external identity and preservation of public details. Tenant denormalization must be validated against Case. |
| CourtCaseSnapshot | UUID; Case external-link FK; captured_by user FK nullable; source mode, sanitized source metadata, normalized JSONB, optional restricted raw content, digest, fetched_at, parser_version, warnings, optional upstream record version | Immutable court observations and change diff. Limit size/retention, treat raw court data as sensitive. Hash dedup per case only, avoid cross-tenant sharing. |
| CourtImportSession / ImportAttempt | UUID; owner+scope, branch, normalized search, candidate list, selected snapshot digest/version, state, created_at/expires_at, idempotency key, result_case FK nullable, sanitized error category | Server-bound preview, short TTL, ownership, retry-safe confirmation, audit. No stored long-term CAPTCHA or session credentials. |
| CourtParty / CourtCounsel | UUID, external case FK, source key or stable sequence, side/role, display name Text, optional party FK for counsel, original label; unique(case, source key) when stable | Multiple parties/counsel, names longer than existing Char fields. Keep external people separate from app users. MVP can preserve arrays in snapshot and summaries, normalize when UI needs search. |
| CaseCourtProvision | UUID, external case FK, normalized act/section plus raw citation, source/evidence; unique(case, normalized identity) | Multiple court-supplied provisions. |
| Hearing extension or CourtHearingObservation | optional external link FK/stable source key; source date Date, precision enum, optional actual timestamp, bench/judge/source purpose, original status/next date, snapshot FK; optional unique(case, external_key) | History, date precision and reconciliation, retain original Hearing notes. If no verified time, use observation Date field rather than fake an exact time. |
| CaseCourtOrder | UUID, external case FK, source identifier, order date nullable, type, title/number, original/approved URL, file digest optional, document FK nullable, hearing FK nullable, source state, snapshot FK | Metadata-only orders, later approved document download or manual attachment. Unique stable external key per case and version handling. |
| CalendarEvent extension / CourtCalendarLink | Stable FK to external hearing or summary identity, one active managed event per case/occurrence, last_source_time, user-edited/override detection | Allows idempotent reconcile, prevents moving manual events. |
| CourtSyncJob | UUID, external-case FK, scope, queued/processing/success/retry/requires_user_action/error, attempt count, next_due_at, lease/lock, error category, unique active job by case/source | Future only, durable tracking without additional broker. |

Possible lean first release uses ExternalCourtCase, Snapshot/Attempt, catalog and order/history metadata. If normalized party/provision tables deferred, store complete arrays in snapshot rather than truncating into Case strings. Document FK optional; no empty UserDocument created for missing file. Sources should retain distinctions between court case and derived internal summaries.

### 8.3 Deduplication and migration plan

1. Define scope precisely: same firm shares case identity even across branches; solo separate per solo_advocate. Same CNR may legitimately appear in unrelated firms. Different clients within same firm may be interested in same proceeding; initial business rule is one imported matter per firm/CNR. If separate engagement cases per client are a product requirement, adopt one shared tenant-scoped external proceeding linked to multiple internal cases rather than weakening unique identity. Confirm this in planning.
2. Normalize CNR and identifiers without altering meaning; uppercase CNR, trim formatting, validate ASCII. Prefer CNR as strong identifier. For genuinely missing CNR use provider + canonical court/bench/type + normalized serial + year + official old/new number namespace. Do not use petitioner names or internal references for uniqueness.
3. On import compare existing manual Case.cnr_number and number metadata, including legacy case_no values. If same scope and same CNR, allow opening/updating existing allowed case after explicit selection. If possible number match without CNR, show conflict review; no automatic merge. A member lacking access to existing case should receive non-disclosing duplicate conflict and referral to Firm Owner.
4. PostgreSQL conditional unique constraints for `(firm_id, normalized_cnr)` where firm present and CNR known, and `(solo_owner_id, normalized_cnr)` where firm absent, plus equivalent fallback identity constraint if CNR missing. Exclude blanks and enforce scope XOR. Need complement for legacy/manual Case creation: apply normalized identity/claim in shared case service for manual edits/imports too or dedicated tenant-scoped identity registry. Existing duplicates must be reconciled before adding uniqueness; do not silently delete or merge.
5. Proposed migration sequence: inventory counts and duplicates in a safe staging dataset, add nullable structures and indexes, backfill normalized validated CNR/identities in batches, human-review collisions, then enforce constraints and validate compatibility. Add source/provenance and calendar link fields gradually. Backup and test roll-forward/rollback. Do not backfill invented external metadata.
6. Confirmation uses transaction.atomic and stable preview ID + digest/version, actor and tenant check, scoped selection validation, select_for_update on existing match, unique constraint against races, scoped idempotency key. A duplicate-key collision resolves to replay/conflict, not two rows. Side effects outside DB (PDF, file storage, notifications) after commit via on_commit and durable tasks when needed; failed fetch/invalid preview creates no Case. Audit attempted/succeeded/cancelled outcomes with IDs only.

### 8.4 Manual data preservation and future sync

- Track per-field ownership (manual/imported/overridden) or last-applied values per snapshot. At first import, default fill missing court-specific fields only after preview. Existing manual case title, internal reference, client, assignment, stage, fees, billing, notes, attachments never changed automatically.
- Three-way reconciliation: previous source/applied value, current internal value, new source value. Update source-owned field only if current value still equals last applied or user approves diff; retain user override otherwise. Missing upstream value does not clear existing values. Keep raw source status/stage accessible even if internal workflow differs.
- Stable external keys for child records. If provider lacks IDs, deterministic fingerprints scoped to case and event type, date, purpose, court and disambiguator (do not hash mutable descriptions alone). Preserve changed events via revision and retain history; collisions trigger review. Never purge manually edited rows or remove orders on one incomplete response.
- Future refresh button uses same normalized snapshot/diff. Scheduled synchronization only when an authorized feed supports it. Database queue/cron invokes due jobs with locks, bounded batches, timeouts, retry backoff and circuit breaker; prevent overlapping import/sync; obsolete session or challenge sets requires_user_action, never auto-solves.
- Calendar service maintains one stable external hearing link/event. If date known without time, explicitly all-day IST interval, with clear user-adjustable reminder and no invented time. Existing case next-hearing projection updated through a controlled service that suppresses duplicate legacy hooks or reconciles them. Past history displayed as history, optionally completed calendar entries without notifications. Postponed, cancelled, unknown future date and disposal honor source meaning, with managed event status updates and manual override preserved. Test timezone conversion across UTC/IST and DST interfaces. Do not send client notifications automatically until product approves recipient policy and actual dispatcher exists.
- Orders: download only through verified, allowed sources with origin allowlist, bounded sizes, no arbitrary URLs, safe redirects, MIME/PDF signature validation and appropriate malware screening. Store checksum/version and metadata; unavailable file is a visible state. Keep in Supporting Files by default with source+review metadata; filing-pack incorporation explicitly chosen by authorized user. URL/token/session info never included in log or share links.

### 8.5 Role permission design (proposed)

| Role | Search/preview/confirm | Scope |
|---|---|---|
| Firm Owner (super_admin) | Yes | Own active firm, all branches or unassigned; can choose valid client/advocate/branch |
| Firm Admin | Yes within allocated branch | Branch determined server-side using active membership. If unassigned, refuse import until branch assignment or approved firm-level policy; existing case CRUD is less strict, align it. |
| Advocate | Yes | Active firm plus own assignment; authorized client and applicable membership branch. Solo case uses own solo scope. |
| Paralegal | Initially read-only | Existing assigned case scope; future review draft permission separate from confirmation. |
| Client | Read-only | Own linked case only, exclude private notes/import raw content. |
| Platform Owner | Operational oversight only in MVP | An explicit tenant-scoped support workflow, if needed, can later permit import with selected firm and audit. No implicit tenant from user-supplied payload. |
| Partner Manager | No import | Existing partner management scope. |

Preview/session, search/candidate, detail, order file, sync, cancel and all async jobs enforce same scope. Validate active UserFirmRole, branch belongs to firm, linked clients and assigned staff/role and membership on every mutation. Revalidate after context switch, subscription expiry, role change or account suspension and prior to resume. Use read-only permission for reports and source access. Test direct UUID guessing, foreign branch and client, null firm cross-solo, duplicate scope, race and unauthorized error disclosure. Reuse CaseActivity and AuditLog with distinct event types and appropriate visibility; avoid logging raw court payload or credentials.

## 9. Proposed API contracts (not implemented)

Use a purpose-built router under `/api/cases/court-imports/`; avoid the existing draft route. Requests shown are design examples with dummy values. Standard typed errors include field validation (400/422), forbidden (403), missing or expired preview (404/410), duplicate/conflict (409), throttling (429) and upstream unavailable (502/503). Error payload should be actionable and safe.

| Method and endpoint | Function | Suggested authorization / response |
|---|---|---|
| GET /api/cases/court-imports/catalog/ | Courts, provider capability, benches/types (query by IDs) | Import roles, approved catalog, list |
| POST /api/cases/court-imports/search/ | Validate query and create temporary attempt | Scoped actor; returns candidates, manual instructions or requires_user_action |
| POST /api/cases/court-imports/{attempt_id}/capture/ | Accept selected authorized result or user-provided history (JSON text or multipart file) | Own unexpired attempt, size/type checks. Returns normalized preview |
| GET /api/cases/court-imports/{attempt_id}/ | Retrieve results, preview, warnings, duplicate match if visible | Own scope, no cross-tenant caching |
| POST /api/cases/court-imports/{attempt_id}/select/ | Select candidate, retrieve details if authorized | Candidate belongs to attempt |
| POST /api/cases/court-imports/{attempt_id}/confirm/ | Atomic create/link/merge, idempotent | Revalidate actor and scope. 201 created or 200 replay/approved linked update |
| DELETE /api/cases/court-imports/{attempt_id}/ | Cancel unconfirmed session | Actor+scope, 204 |
| GET /api/cases/cases/{case_id}/court-source/ | Read normalized public metadata/history and provenance | Existing case authorization |
| POST /api/cases/cases/{case_id}/court-refresh/ | Acquire new preview for existing case | Authorized role, upstream capability, returns attempt ID |
| GET /api/cases/cases/{case_id}/court-orders/ | Metadata and authorized files | Case/document ACL |
| POST /api/cases/cases/{case_id}/court-orders/{order_id}/attach/ | Attach verified permitted file to existing order metadata | Authorized editor, actual file upload or allowed fetch |

### 9.1 Proposed request/response samples

Search A:
```json
{"method":"cnr","cnr_number":"ODHC010611802025"}
```
Search B (all catalog IDs illustrative):
```json
{"method":"case_number","court_id":"orissa-hc","bench_id":"example-bench","case_type_id":"example-writ","case_number":"123","year":2025,"number_kind":"new"}
```
Example manual fallback response:
```json
{
  "attempt_id":"00000000-0000-4000-8000-000000000020",
  "state":"requires_manual_capture",
  "official_url":"https://hcservices.ecourts.gov.in/hcservices/",
  "message":"Complete the official court search and provide the selected case history.",
  "expires_at":"2026-12-18T12:30:00Z"
}
```
Conditional authorized provider response:
```json
{"attempt_id":"00000000-0000-4000-8000-000000000020","state":"candidates","results":[{"candidate_id":"result-1","cnr_number":"<CNR returned by authorized source>","number":"WP(C) 123/2025","petitioner":"Example Petitioner","respondent":"Example Respondent"}]}
```
Preview shape (invented factual values, no real case data):
```json
{
  "attempt_id":"00000000-0000-4000-8000-000000000020",
  "state":"preview_ready",
  "preview_version":1,
  "source":{"mode":"manual_capture","retrieved_at":"2026-12-18T12:00:00Z"},
  "case":{"cnr_number":"<normalized CNR>","case_type":"WP(C)","case_no":"123","case_year":"2025","filing_number":"Example filing reference","registration_date":null,"court_name":"High Court of Orissa","bench":"Example bench","raw_status":"Pending"},
  "parties":[{"side":"petitioner","name":"Example Petitioner"},{"side":"respondent","name":"Example Respondent"}],
  "counsel":[],
  "hearings":[{"source_date":"2026-12-10","purpose":"Directions","time_precision":"date"}],
  "acts":[],
  "orders":[],
  "warnings":["Registration date unavailable","Order history not supplied"],
  "duplicate":{"state":"none"}
}
```
Confirm:
```json
{
  "preview_version":1,
  "idempotency_key":"example-import-key-001",
  "client_id":"00000000-0000-4000-8000-000000000001",
  "assigned_advocate_id":"00000000-0000-4000-8000-000000000002",
  "branch_id":null,
  "representing":"petitioner",
  "mode":"create"
}
```
Success 201: `{"case_id":"00000000-0000-4000-8000-000000000010","state":"imported","hearings_added":1,"orders_added":0,"warnings":["Registration date unavailable"]}`. Retry returns same case/result. Existing match requires explicit allowed mode of merge and selected field changes. All IDs resolved under server actor context. No client is implicitly created.

## 10. Technical risks and dependencies

| Risk / dependency | Impact | Control or acceptance check |
|---|---|---|
| No verified authorized public API | Full in-app retrieval cannot be promised free | Manual capture MVP, make connector a separate gated workstream |
| CAPTCHA or session change, rate limits and changing portal markup | Search/refresh failure | Official UI handoff, human participation if supported, stop at challenge, fixture-based parsing and graceful errors |
| Existing draft actions misrouted and unscoped | Failure, duplicate records, unauthorized attachment | Purpose-built view and serializers, validate sources and IDs, retire/secure old paths before release |
| Source completeness and stale dates | Missed deadline or confusion | Show original values, captured time and warnings, user verification of court records |
| Case number lifecycle conflicts | Wrong registration, synthetic diary or reference corruption | Separate official identifiers and validated lifecycle mapping |
| Tenant isolation gaps in linked case/document/hearing APIs | Cross-firm/branch/solo exposure | Resolve from active membership, centralize permissions, fix scoped write/read paths and add regression tests before import |
| Duplicate and concurrent writes | Wrong matter or repeated calendar entries | Tenant unique constraints, transaction, lock, idempotency, conflict UI |
| Manual changes overwritten | Loss of client/billing/work product | Per-field ownership and snapshot/diff, no automatic clearing absent fields |
| PDF/object storage effects | Unexpected recompile, storage and CPU | Metadata first, approved attachment, after-commit tasks with retries and limited sizes |
| Date-only records/timezone | False exact hearing time | date precision in source and all-day IST policy; historical reminders suppressed |
| Court party data and restricted orders | Privacy and redistribution risk | Scope access, minimize collection, retention rules, sanitized audit, authorized sources only |
| Multiple High Courts | Type codes and data shape differ | Catalog and provider adapters, recorded fixtures and court-by-court acceptance |
| Dependencies and operations | Existing versions/config, production DB and job runtime not validated | Review installed versions and migration state in staging; test under actual PostgreSQL and deployment process before release |

## 11. Phase-by-phase development and effort estimate

Engineering estimate in person-days, assuming one experienced full-stack engineer plus QA/legal reviewer availability. No time promised for obtaining government data-access approval. Estimates include testing and review but not deployment or ongoing maintenance. These are planning estimates, not a fixed quote.

| Phase | Deliverables / acceptance | Estimated days |
|---|---|---:|
| 0 — Discovery | Validate Odisha court/bench/type catalog, manually test both provided CNRs with authorized human interaction, collect redacted examples of registration, hearing, multiple parties and orders; decide permissions, duplicate policy and date handling | 2–4 |
| 1 — Schema & security | Source identity/snapshot/import tables, migrations plan and backfill; transaction+dedup; scoped validators, fix legacy import and authorization gaps; PostgreSQL race tests | 5–8 |
| 2 — Manual/capture backend | Normalize pasted text/approved downloads, preview and warnings, idempotent commit, source metadata and CaseActivity | 4–7 |
| 3 — Frontend | CasesPage button, two method wizard, catalog, official portal handoff, candidate/preview, internal selections, duplicate and error UI, responsive shared layout | 4–6 |
| 4 — History/calendar/order metadata | Upsert historical records, date-only representation, source-aware calendar reconciliation, reviewed document attachment, source detail display | 5–8 |
| 5 — Integration QA | Cross-tenant/role/branch/solo tests, manual cases and duplicate behavior, simultaneous confirmation, partial data, browser flows, staging acceptance | 3–5 |
| **Manual-assisted initial release** | **Total phases 0–5** | **23–38** |
| 6 — Authorized direct provider | Only after access/terms confirmed: connector, user challenge flow if allowed, case-number results, catalog capability, timeout/retry and contract fixtures | 5–10 |
| 7 — Future refresh/scheduling | Preview diff, job persistence, idempotent upgrades, audit and notification policy; unattended only if authorized | 5–9 |
| 8 — Additional High Courts | Per court data mapping, type/bench catalog, fixture and role validation, rollout | 2–5 per court |

Initial release roughly 5–8 working weeks with one engineer. Parallel engineering can reduce elapsed time but not the underlying person-day estimate. Complete API-assisted experience can add 10–19 days after access approval and may be infeasible if no authorized provider is available. Manual capture remains a meaningful fallback. Product sign-off gates: one matter per firm/CNR, branch policy, client selection, source-data retention, correct court date and notification semantics, and legal reviewer validation.

### Acceptance checklist for technical review

- Both search methods supported via approved acquisition mode, with user-assisted CAPTCHA and manual input fallback; no invented court records.
- Preview before write; optional missing fields clearly marked; user chooses in-scope client and assignment.
- Case title/reference and registration life cycle correct; CNR and source metadata stable; parties/counsel not truncated in storage.
- Complete available history, acts and order metadata captured; unavailable sections marked separately; documents only attached if authorized and validated.
- Same firm duplicate across branches safely reconciled; different firms/solo scopes independent; no leak if existing case inaccessible.
- Existing data preserved including manual fields, private notes, file pack and financials.
- Calendar reconciliation idempotent, date-only and historical events handled, no accidental notifications.
- Existing cases and manually created cases continue to work; unauthorized access and expired session tested; audit log correctly records import outcome.
- Pilot with authorized real test cases after design sign-off, and future provider integration only when supported by documented permission and contract.

## Appendix A. Source-derived database field inventory

The following tables are mechanically extracted from relevant Django models in the current source. They describe field types/arguments (including null, blank, defaults, relationship target, on_delete, uniqueness and choices references). Inherited fields, computed serializer-only properties, Django-generated indexes and live schema are not expanded automatically. Review referenced files and migrations before implementing. No model instances or secret values are used.


### Case

Source: [backend/cases/models.py:4](backend/cases/models.py#L4).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'cases'` |
| `branch` | ForeignKey | `'firms.Branch'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'cases'` |
| `solo_advocate` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'solo_cases'` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.CASCADE`, related_name=`'cases'` |
| `assigned_advocate` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'cases_as_advocate'` |
| `assigned_paralegal` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'cases_as_paralegal'` |
| `case_title` | CharField | max_length=`255`, blank=`True` |
| `case_number` | CharField | max_length=`100`, blank=`True` |
| `is_registered` | BooleanField | default=`False` |
| `registration_number` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `filing_stage` | CharField | max_length=`30`, choices=`FILING_STAGE_CHOICES`, default=`'filing'` |
| `advocate_ref_no` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `unregistered_no` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `registered_case_no` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `case_no` | CharField | max_length=`50`, blank=`True`, null=`True` |
| `case_year` | CharField | max_length=`10`, blank=`True`, null=`True` |
| `case_type` | CharField | max_length=`100` |
| `description` | TextField | blank=`True`, null=`True`, default=`''` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'created'` |
| `category` | CharField | max_length=`20`, choices=`CATEGORY_CHOICES`, default=`'court_case'` |
| `priority` | CharField | max_length=`10`, choices=`PRIORITY_CHOICES`, default=`'medium'` |
| `stage` | CharField | max_length=`50`, choices=`STAGE_CHOICES`, default=`'initial_consultation'` |
| `case_summary` | TextField | blank=`True`, null=`True` |
| `billing_type` | CharField | max_length=`20`, choices=`BILLING_TYPE_CHOICES`, default=`'retainer'` |
| `estimated_value` | DecimalField | max_digits=`12`, decimal_places=`2`, null=`True`, blank=`True` |
| `total_fee` | DecimalField | max_digits=`12`, decimal_places=`2`, null=`True`, blank=`True` |
| `hearing_fee` | DecimalField | max_digits=`10`, decimal_places=`2`, null=`True`, blank=`True` |
| `additional_expenses` | CharField | max_length=`255`, null=`True`, blank=`True`, default=`'At actuals'` |
| `payment_terms` | TextField | blank=`True`, null=`True` |
| `loe_notes` | TextField | blank=`True`, null=`True` |
| `petitioner_name` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `respondent_name` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `opposing_counsel` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `court_name` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `court_no` | CharField | max_length=`50`, blank=`True`, null=`True` |
| `judge_name` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `district` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `state` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `representing` | CharField | max_length=`50`, choices=`REPRESENTING_CHOICES`, blank=`True`, null=`True` |
| `cnr_number` | CharField | max_length=`50`, blank=`True`, null=`True` |
| `filing_date` | DateField | null=`True`, blank=`True` |
| `next_hearing_date` | DateTimeField | null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`.

### CaseActivity

Source: [backend/cases/models.py:366](backend/cases/models.py#L366).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'activities'` |
| `performed_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True` |
| `activity_type` | CharField | max_length=`100` |
| `description` | TextField | Default Django options |
| `previous_status` | CharField | max_length=`20`, blank=`True`, null=`True` |
| `new_status` | CharField | max_length=`20`, blank=`True`, null=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |

Meta — ordering: `['-created_at']`.

### Hearing

Source: [backend/cases/models.py:382](backend/cases/models.py#L382).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'hearings'` |
| `hearing_date` | DateTimeField | Default Django options |
| `purpose` | CharField | max_length=`255` |
| `judge_remarks` | TextField | blank=`True` |
| `status` | CharField | max_length=`20`, choices=`[('scheduled', 'Scheduled'), ('completed', 'Completed'), ('adjourned', 'Adjourned')]`, default=`'scheduled'` |
| `order_passed` | TextField | blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

### CaseDraft

Source: [backend/cases/models.py:508](backend/cases/models.py#L508).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'drafts'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.CASCADE` |
| `title` | CharField | max_length=`255` |
| `content` | TextField | Default Django options |
| `draft_type` | CharField | max_length=`100` |
| `status` | CharField | max_length=`20`, choices=`[('draft', 'Draft'), ('under_review', 'Under Review'), ('approved', 'Approved'), ('rejected', 'Rejected')]`, default=`'draft'` |
| `version` | IntegerField | default=`1` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

### DocumentChecklist

Source: [backend/cases/models_prelitigation.py:9](backend/cases/models_prelitigation.py#L9).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case_type` | CharField | max_length=`50`, choices=`CASE_TYPE_CHOICES` |
| `document_name` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `is_mandatory` | BooleanField | default=`True` |
| `display_order` | IntegerField | default=`0` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['case_type', 'display_order', 'document_name']`.

### CaseDocumentChecklistItem

Source: [backend/cases/models_prelitigation.py:44](backend/cases/models_prelitigation.py#L44).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'document_checklist_items'` |
| `checklist_template` | ForeignKey | `DocumentChecklist`, on_delete=`models.SET_NULL`, null=`True`, blank=`True` |
| `document_name` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `is_mandatory` | BooleanField | default=`True` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'pending'` |
| `uploaded_document` | ForeignKey | `'documents.UserDocument'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'checklist_items'` |
| `requested_date` | DateField | null=`True`, blank=`True` |
| `received_date` | DateField | null=`True`, blank=`True` |
| `verified_date` | DateField | null=`True`, blank=`True` |
| `verified_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'checklist_documents_verified'` |
| `notes` | TextField | blank=`True` |
| `reminder_sent` | BooleanField | default=`False` |
| `last_reminder_date` | DateField | null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['case', 'is_mandatory', 'document_name']`.

### CaseResearch

Source: [backend/cases/models_prelitigation.py:110](backend/cases/models_prelitigation.py#L110).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'research_notes'` |
| `research_type` | CharField | max_length=`50`, choices=`RESEARCH_TYPE_CHOICES`, default=`'legal_research'` |
| `title` | CharField | max_length=`255` |
| `content` | TextField | Default Django options |
| `case_citation` | CharField | max_length=`500`, blank=`True` |
| `court_name` | CharField | max_length=`255`, blank=`True` |
| `judgment_date` | DateField | null=`True`, blank=`True` |
| `act_name` | CharField | max_length=`255`, blank=`True` |
| `section_number` | CharField | max_length=`100`, blank=`True` |
| `reference_document` | FileField | upload_to=`'case_research/'`, null=`True`, blank=`True` |
| `is_favorable` | BooleanField | default=`True` |
| `relevance_score` | IntegerField | default=`5` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'research_notes_created'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`.

### LegalNotice

Source: [backend/cases/models_prelitigation.py:175](backend/cases/models_prelitigation.py#L175).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'legal_notices'` |
| `notice_type` | CharField | max_length=`50`, choices=`NOTICE_TYPE_CHOICES`, default=`'legal_notice'` |
| `subject` | CharField | max_length=`500` |
| `recipient_name` | CharField | max_length=`255` |
| `recipient_address` | TextField | Default Django options |
| `recipient_email` | EmailField | blank=`True` |
| `recipient_phone` | CharField | max_length=`20`, blank=`True` |
| `notice_content` | TextField | Default Django options |
| `notice_document` | FileField | upload_to=`'legal_notices/'`, null=`True`, blank=`True` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'draft'` |
| `delivery_method` | CharField | max_length=`30`, choices=`DELIVERY_METHOD_CHOICES`, blank=`True` |
| `delivery_attempts` | JSONField | default=`list`, blank=`True` |
| `sent_date` | DateField | null=`True`, blank=`True` |
| `delivered_date` | DateField | null=`True`, blank=`True` |
| `read_date` | DateField | null=`True`, blank=`True` |
| `email_sent` | BooleanField | default=`False` |
| `email_sent_date` | DateTimeField | null=`True`, blank=`True` |
| `email_delivered` | BooleanField | default=`False` |
| `email_opened` | BooleanField | default=`False` |
| `email_opened_date` | DateTimeField | null=`True`, blank=`True` |
| `whatsapp_sent` | BooleanField | default=`False` |
| `whatsapp_sent_date` | DateTimeField | null=`True`, blank=`True` |
| `whatsapp_delivered` | BooleanField | default=`False` |
| `whatsapp_read` | BooleanField | default=`False` |
| `whatsapp_read_date` | DateTimeField | null=`True`, blank=`True` |
| `physical_sent` | BooleanField | default=`False` |
| `physical_sent_date` | DateField | null=`True`, blank=`True` |
| `physical_delivered` | BooleanField | default=`False` |
| `physical_delivered_date` | DateField | null=`True`, blank=`True` |
| `tracking_number` | CharField | max_length=`100`, blank=`True` |
| `proof_of_delivery` | FileField | upload_to=`'notice_proofs/'`, null=`True`, blank=`True` |
| `response_deadline` | DateField | null=`True`, blank=`True` |
| `response_received_date` | DateField | null=`True`, blank=`True` |
| `response_document` | FileField | upload_to=`'notice_responses/'`, null=`True`, blank=`True` |
| `response_summary` | TextField | blank=`True` |
| `next_action` | TextField | blank=`True` |
| `status_notes` | TextField | blank=`True` |
| `last_status_update` | DateTimeField | null=`True`, blank=`True` |
| `last_status_updated_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'notice_status_updates'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'legal_notices_created'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-sent_date', '-created_at']`.

### CaseDocumentRequest

Source: [backend/cases/models_document_requests.py:5](backend/cases/models_document_requests.py#L5).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'document_requests'` |
| `document_type` | CharField | max_length=`50` |
| `document_title` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `requested_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.CASCADE`, related_name=`'document_requests_created'` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'pending'` |
| `priority` | CharField | max_length=`10`, choices=`PRIORITY_CHOICES`, default=`'medium'` |
| `due_date` | DateField | null=`True`, blank=`True` |
| `uploaded_document` | ForeignKey | `'documents.UserDocument'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'fulfills_request'` |
| `uploaded_at` | DateTimeField | null=`True`, blank=`True` |
| `advocate_notes` | TextField | blank=`True` |
| `client_notes` | TextField | blank=`True` |
| `rejection_reason` | TextField | blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-priority', '-created_at']`; indexes: `[models.Index(fields=['case', 'status']), models.Index(fields=['status', 'due_date'])]`.

### ServiceAttempt

Source: [backend/cases/models_service.py:6](backend/cases/models_service.py#L6).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `Case`, on_delete=`models.CASCADE`, related_name=`'service_attempts'` |
| `service_type` | CharField | max_length=`20`, choices=`SERVICE_TYPE_CHOICES`, default=`'summons'` |
| `service_date` | DateField | Default Django options |
| `service_method` | CharField | max_length=`30`, choices=`SERVICE_METHOD_CHOICES` |
| `served_to` | CharField | max_length=`255`, blank=`True` |
| `served_by` | CharField | max_length=`255`, blank=`True` |
| `address` | TextField | Default Django options |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'pending'` |
| `proof_document` | FileField | upload_to=`'service_proofs/'`, null=`True`, blank=`True` |
| `remarks` | TextField | blank=`True` |
| `next_attempt_date` | DateField | null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'service_attempts_created'` |

Meta — ordering: `['-service_date']`.

### Client

Source: [backend/clients/models.py:4](backend/clients/models.py#L4).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'clients'`, null=`True`, blank=`True` |
| `first_name` | CharField | max_length=`100` |
| `last_name` | CharField | max_length=`100` |
| `email` | EmailField | blank=`True` |
| `phone_number` | CharField | max_length=`20` |
| `address` | TextField | blank=`True` |
| `profile_image` | ImageField | upload_to=`'client_profiles/'`, null=`True`, blank=`True` |
| `assigned_advocate` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'assigned_clients'`, limit_choices_to=`{'user_type': 'advocate'}` |
| `brief_summary` | TextField | blank=`True` |
| `user_account` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'client_profiles'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`; unique_together: `('user_account', 'firm')`.

### Lead

Source: [backend/clients/models.py:52](backend/clients/models.py#L52).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'leads'`, null=`True`, blank=`True` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.SET_NULL`, related_name=`'leads'`, null=`True`, blank=`True` |
| `prospect_name` | CharField | max_length=`200`, blank=`True` |
| `prospect_phone` | CharField | max_length=`20`, blank=`True` |
| `prospect_email` | EmailField | blank=`True` |
| `assigned_advocate` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'assigned_leads'`, limit_choices_to=`{'user_type': 'advocate'}` |
| `title` | CharField | max_length=`255` |
| `category` | CharField | max_length=`20`, choices=`CATEGORY_CHOICES`, default=`'court_case'` |
| `case_type` | CharField | max_length=`100`, blank=`True` |
| `opposing_party` | CharField | max_length=`255`, blank=`True` |
| `brief_summary` | TextField | blank=`True` |
| `source` | CharField | max_length=`50`, choices=`SOURCE_CHOICES`, default=`'walk_in'` |
| `priority` | CharField | max_length=`10`, choices=`PRIORITY_CHOICES`, default=`'medium'` |
| `status` | CharField | max_length=`30`, choices=`STATUS_CHOICES`, default=`'new'` |
| `estimated_fee` | DecimalField | max_digits=`12`, decimal_places=`2`, null=`True`, blank=`True` |
| `consultation_date` | DateTimeField | null=`True`, blank=`True` |
| `intake_notes` | TextField | blank=`True` |
| `loss_reason` | CharField | max_length=`255`, blank=`True` |
| `converted_case` | OneToOneField | `'cases.Case'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'originating_lead'` |
| `converted_at` | DateTimeField | null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`.

### CalendarEvent

Source: [backend/calendar_events/models.py:6](backend/calendar_events/models.py#L6).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `title` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `event_type` | CharField | max_length=`20`, choices=`EVENT_TYPE_CHOICES`, default=`'other'` |
| `priority` | CharField | max_length=`10`, choices=`PRIORITY_CHOICES`, default=`'medium'` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'scheduled'` |
| `start_datetime` | DateTimeField | Default Django options |
| `end_datetime` | DateTimeField | Default Django options |
| `all_day` | BooleanField | default=`False` |
| `location` | CharField | max_length=`255`, blank=`True` |
| `court_name` | CharField | max_length=`255`, blank=`True` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'calendar_events'` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'calendar_events'` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'calendar_events'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'created_events'` |
| `assigned_to` | ManyToManyField | `'accounts.CustomUser'`, related_name=`'assigned_events'`, blank=`True` |
| `reminder_sent` | BooleanField | default=`False` |
| `reminder_time` | DateTimeField | null=`True`, blank=`True` |
| `notes` | TextField | blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['start_datetime']`; indexes: `[models.Index(fields=['firm', 'start_datetime']), models.Index(fields=['event_type', 'status']), models.Index(fields=['start_datetime', 'end_datetime'])]`.

### UserDocument

Source: [backend/documents/models.py:7](backend/documents/models.py#L7).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `uploaded_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.CASCADE`, related_name=`'uploaded_documents'`, null=`True`, blank=`True` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'firm_documents'`, null=`True`, blank=`True` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'client_documents'` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'case_documents'` |
| `document_type` | CharField | max_length=`50`, choices=`DOCUMENT_TYPE_CHOICES` |
| `document_category` | CharField | max_length=`50`, blank=`True`, null=`True` |
| `document_title` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `document_number` | CharField | max_length=`100`, blank=`True`, null=`True` |
| `document_file` | FileField | upload_to=`'documents/%Y/%m/%d/'` |
| `description` | TextField | blank=`True`, null=`True` |
| `verification_status` | CharField | max_length=`20`, choices=`VERIFICATION_STATUS_CHOICES`, default=`'pending'` |
| `verified_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'verified_documents'` |
| `verification_notes` | TextField | blank=`True` |
| `verified_at` | DateTimeField | null=`True`, blank=`True` |
| `is_in_all_documents` | BooleanField | default=`True` |
| `is_in_other_documents` | BooleanField | default=`False` |
| `is_copied` | BooleanField | default=`False` |
| `is_deleted` | BooleanField | default=`False` |
| `deleted_at` | DateTimeField | null=`True`, blank=`True` |
| `deleted_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'deleted_documents'` |
| `version` | IntegerField | default=`1` |
| `custom_sequence` | IntegerField | default=`0` |
| `annexure` | CharField | max_length=`100`, blank=`True`, default=`''` |
| `document_date` | DateField | null=`True`, blank=`True` |
| `bookmark_group` | CharField | max_length=`150`, blank=`True`, default=`''` |
| `parent_document` | ForeignKey | `'self'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'versions'` |
| `uploaded_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['custom_sequence', '-uploaded_at']`; indexes: `[models.Index(fields=['firm', 'is_deleted']), models.Index(fields=['client', 'is_deleted']), models.Index(fields=['case', 'is_deleted']), models.Index(fields=['uploaded_by', 'is_deleted'])]`.

### CourtFormTemplate

Source: [backend/documents/models_templates.py:10](backend/documents/models_templates.py#L10).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `name` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `category` | CharField | max_length=`50`, choices=`CATEGORY_CHOICES` |
| `content_structure` | JSONField | default=`dict` |
| `default_field_mappings` | JSONField | default=`dict` |
| `is_active` | BooleanField | default=`True` |
| `sequence` | IntegerField | default=`0` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'created_form_templates'` |

Meta — ordering: `['sequence', 'category', 'name']`.

### FilledCourtForm

Source: [backend/documents/models_templates.py:101](backend/documents/models_templates.py#L101).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `template` | ForeignKey | `CourtFormTemplate`, on_delete=`models.PROTECT`, related_name=`'filled_forms'` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'court_forms'` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.CASCADE`, related_name=`'court_forms'` |
| `filled_content` | JSONField | default=`dict` |
| `field_values` | JSONField | default=`dict` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'draft'` |
| `is_in_filing_pack` | BooleanField | default=`True` |
| `custom_sequence` | IntegerField | default=`0` |
| `annexure` | CharField | max_length=`100`, blank=`True`, default=`''` |
| `document_date` | DateField | null=`True`, blank=`True` |
| `bookmark_group` | CharField | max_length=`150`, blank=`True`, default=`''` |
| `advocate_signed` | BooleanField | default=`False` |
| `advocate_signature_date` | DateTimeField | null=`True`, blank=`True` |
| `advocate_signature_image` | ImageField | upload_to=`'signatures/advocate/'`, null=`True`, blank=`True` |
| `client_signed` | BooleanField | default=`False` |
| `client_signature_date` | DateTimeField | null=`True`, blank=`True` |
| `client_signature_image` | ImageField | upload_to=`'signatures/client/'`, null=`True`, blank=`True` |
| `is_digitally_signed` | BooleanField | default=`False` |
| `digital_signature_details` | JSONField | default=`dict`, blank=`True` |
| `is_shared_with_client` | BooleanField | default=`False` |
| `shared_at` | DateTimeField | null=`True`, blank=`True` |
| `generated_pdf` | FileField | upload_to=`'court_forms/generated/'`, null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'created_court_forms'` |

Meta — ordering: `['-created_at']`.

### DocumentTemplate

Source: [backend/documents/models_templates.py:207](backend/documents/models_templates.py#L207).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `name` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `category` | CharField | max_length=`50`, choices=`CATEGORY_CHOICES`, default=`'ecourts'` |
| `template_file` | FileField | upload_to=`'templates/'` |
| `file_size_kb` | IntegerField | default=`0` |
| `template_fields` | JSONField | default=`dict`, blank=`True` |
| `is_active` | BooleanField | default=`True` |
| `is_public` | BooleanField | default=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'created_templates'` |

Meta — ordering: `['category', 'name']`; indexes: `[models.Index(fields=['category', 'is_active'])]`.

### FilledTemplate

Source: [backend/documents/models_templates.py:257](backend/documents/models_templates.py#L257).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `template` | ForeignKey | `DocumentTemplate`, on_delete=`models.CASCADE`, related_name=`'filled_instances'` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'filled_templates'`, null=`True`, blank=`True` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.CASCADE`, related_name=`'filled_templates'` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'filled_templates'` |
| `filled_data` | JSONField | default=`dict` |
| `generated_file` | FileField | upload_to=`'filled_templates/'`, null=`True`, blank=`True` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'draft'` |
| `is_shared_with_client` | BooleanField | default=`False` |
| `shared_at` | DateTimeField | null=`True`, blank=`True` |
| `client_signed` | BooleanField | default=`False` |
| `client_signed_at` | DateTimeField | null=`True`, blank=`True` |
| `client_signature_image` | ImageField | upload_to=`'signatures/client/'`, null=`True`, blank=`True` |
| `advocate_signed` | BooleanField | default=`False` |
| `advocate_signed_at` | DateTimeField | null=`True`, blank=`True` |
| `advocate_signature_image` | ImageField | upload_to=`'signatures/advocate/'`, null=`True`, blank=`True` |
| `notes` | TextField | blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'created_filled_templates'` |

Meta — ordering: `['-created_at']`; indexes: `[models.Index(fields=['case', 'status']), models.Index(fields=['client', 'status'])]`.

### CaseSignature

Source: [backend/documents/models_templates.py:349](backend/documents/models_templates.py#L349).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'case_signatures'` |
| `name` | CharField | max_length=`255` |
| `signature_type` | CharField | max_length=`50`, choices=`SIGNATURE_TYPE_CHOICES`, default=`'advocate'` |
| `image` | ImageField | upload_to=`'signatures/cases/'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'created_case_signatures'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`; indexes: `[models.Index(fields=['case', 'created_at'])]`.

### PersonalizedTemplate

Source: [backend/documents/models_templates.py:404](backend/documents/models_templates.py#L404).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'personalized_templates'`, null=`True`, blank=`True` |
| `client` | ForeignKey | `'clients.Client'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'personalized_templates'` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, null=`True`, blank=`True`, related_name=`'personalized_templates'` |
| `title` | CharField | max_length=`255` |
| `template_type` | CharField | max_length=`100`, default=`'custom'` |
| `custom_type_name` | CharField | max_length=`100`, blank=`True`, default=`''` |
| `description` | TextField | blank=`True`, default=`''` |
| `content` | TextField | blank=`True`, default=`''` |
| `fields` | JSONField | default=`list`, blank=`True` |
| `field_values` | JSONField | default=`dict`, blank=`True` |
| `status` | CharField | max_length=`30`, default=`'draft'`, choices=`STATUS_CHOICES` |
| `is_added_to_all_docs` | BooleanField | default=`False` |
| `generated_document` | ForeignKey | `'documents.UserDocument'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'source_personalized_templates'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'created_personalized_templates'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`; indexes: `[models.Index(fields=['case', 'created_at'])]`.

### CaseDraftVersion

Source: [backend/documents/models_versions.py:6](backend/documents/models_versions.py#L6).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE`, related_name=`'draft_versions'` |
| `document` | ForeignKey | `'documents.UserDocument'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'draft_versions'` |
| `document_identifier` | CharField | max_length=`255`, blank=`True`, default=`''`, db_index=`True` |
| `version_number` | PositiveIntegerField | default=`1` |
| `version_name` | CharField | max_length=`255`, default=`'Auto-saved Draft'` |
| `created_by` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'created_draft_versions'` |
| `page_count` | PositiveIntegerField | default=`1` |
| `annotation_count` | PositiveIntegerField | default=`0` |
| `summary` | TextField | blank=`True`, default=`''` |
| `snapshot_data` | JSONField | default=`dict`, blank=`True` |
| `pdf_file` | FileField | upload_to=`'draft_versions/%Y/%m/%d/'`, null=`True`, blank=`True` |
| `is_named` | BooleanField | default=`False` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`.

### PdfAnnotationShare

Source: [backend/documents/models_annotation_shares.py:8](backend/documents/models_annotation_shares.py#L8).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `case` | ForeignKey | `'cases.Case'`, on_delete=`models.CASCADE` |
| `document_identifier` | CharField | max_length=`255` |
| `document_title` | CharField | max_length=`255` |
| `file_name` | CharField | max_length=`1024` |
| `shared_by` | ForeignKey | `settings.AUTH_USER_MODEL`, on_delete=`models.CASCADE` |
| `annotations` | JSONField | default=`list` |
| `workspace_snapshot` | JSONField | default=`dict`, blank=`True` |
| `revision` | PositiveIntegerField | default=`1` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at', '-id']`; indexes: `[models.Index(fields=['shared_by', 'case', 'document_identifier'], name='pdf_share_owner_document')]`.

### PdfAnnotationRecipient

Source: [backend/documents/models_annotation_shares.py:28](backend/documents/models_annotation_shares.py#L28).

| Field | Django type | Declared options |
|---|---|---|
| `share` | ForeignKey | `PdfAnnotationShare`, on_delete=`models.CASCADE`, related_name=`'recipients'` |
| `user` | ForeignKey | `settings.AUTH_USER_MODEL`, on_delete=`models.CASCADE`, related_name=`'pdf_annotation_grants'` |
| `access` | CharField | max_length=`7`, choices=`Access.choices` |
| `notified_at` | DateTimeField | default=`timezone.now` |
| `seen_at` | DateTimeField | null=`True`, blank=`True` |

Meta — constraints: `[models.UniqueConstraint(fields=['share', 'user'], name='unique_pdf_annotation_recipient')]`.

### PdfReviewComment

Source: [backend/documents/models_annotation_shares.py:44](backend/documents/models_annotation_shares.py#L44).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `share` | ForeignKey | `PdfAnnotationShare`, on_delete=`models.CASCADE`, related_name=`'comments'` |
| `author` | ForeignKey | `settings.AUTH_USER_MODEL`, on_delete=`models.SET_NULL`, null=`True` |
| `page` | PositiveIntegerField | Default Django options |
| `workspace_node_id` | CharField | max_length=`255`, blank=`True`, default=`''` |
| `workspace_label` | CharField | max_length=`160`, blank=`True`, default=`''` |
| `text` | TextField | Default Django options |
| `created_at` | DateTimeField | auto_now_add=`True` |

Meta — ordering: `['created_at', 'id']`.

### Firm

Source: [backend/firms/models.py:5](backend/firms/models.py#L5).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm_name` | CharField | max_length=`255`, unique=`True` |
| `firm_code` | CharField | max_length=`50`, unique=`True` |
| `city` | CharField | max_length=`100` |
| `state` | CharField | max_length=`100` |
| `country` | CharField | max_length=`100`, default=`'India'` |
| `address` | TextField | blank=`True` |
| `postal_code` | CharField | max_length=`20`, blank=`True` |
| `registration_number` | CharField | max_length=`100`, blank=`True` |
| `logo` | ImageField | upload_to=`'firm_logos/'`, null=`True`, blank=`True` |
| `practice_areas` | JSONField | default=`list`, blank=`True` |
| `phone_number` | CharField | max_length=`20` |
| `email` | EmailField | Default Django options |
| `website` | URLField | blank=`True` |
| `subscription_type` | CharField | max_length=`20`, choices=`SUBSCRIPTION_CHOICES`, default=`'trial'` |
| `trial_end_date` | DateTimeField | null=`True`, blank=`True` |
| `subscription_start_date` | DateTimeField | auto_now_add=`True` |
| `subscription_end_date` | DateTimeField | null=`True`, blank=`True` |
| `is_active` | BooleanField | default=`True` |
| `partner` | ForeignKey | `'partners.Partner'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'onboarded_firms'` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['-created_at']`.

### Branch

Source: [backend/firms/models.py:187](backend/firms/models.py#L187).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm` | ForeignKey | `Firm`, on_delete=`models.CASCADE`, related_name=`'branches'` |
| `branch_name` | CharField | max_length=`255` |
| `branch_code` | CharField | max_length=`50`, blank=`True` |
| `city` | CharField | max_length=`100` |
| `state` | CharField | max_length=`100` |
| `address` | TextField | blank=`True` |
| `phone_number` | CharField | max_length=`20`, blank=`True` |
| `email` | EmailField | blank=`True` |
| `is_active` | BooleanField | default=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — ordering: `['branch_name']`; unique_together: `('firm', 'branch_name')`.

### CustomUser

Source: [backend/accounts/models.py:8](backend/accounts/models.py#L8).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `user_type` | CharField | max_length=`20`, choices=`USER_TYPE_CHOICES` |
| `phone_number` | CharField | max_length=`17`, unique=`True` |
| `date_of_birth` | DateField | null=`True`, blank=`True` |
| `gender` | CharField | max_length=`1`, choices=`GENDER_CHOICES`, blank=`True` |
| `address_line_1` | CharField | max_length=`255`, blank=`True` |
| `address_line_2` | CharField | max_length=`255`, blank=`True` |
| `city` | CharField | max_length=`100`, blank=`True` |
| `state` | CharField | max_length=`100`, blank=`True` |
| `country` | CharField | max_length=`100`, blank=`True` |
| `postal_code` | CharField | max_length=`20`, blank=`True` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'users'` |
| `hourly_rate` | DecimalField | max_digits=`10`, decimal_places=`2`, null=`True`, blank=`True` |
| `consultation_fee` | DecimalField | max_digits=`10`, decimal_places=`2`, null=`True`, blank=`True` |
| `case_fee` | DecimalField | max_digits=`10`, decimal_places=`2`, null=`True`, blank=`True` |
| `fee_currency` | CharField | max_length=`3`, default=`'INR'` |
| `aadhar_number` | CharField | max_length=`12`, blank=`True`, unique=`True`, null=`True` |
| `pan_number` | CharField | max_length=`10`, blank=`True`, unique=`True`, null=`True` |
| `bar_council_registration` | CharField | max_length=`100`, blank=`True` |
| `bar_council_state` | CharField | max_length=`100`, blank=`True` |
| `profile_image` | ImageField | upload_to=`'profile_images/'`, null=`True`, blank=`True` |
| `is_phone_verified` | BooleanField | default=`False` |
| `is_email_verified` | BooleanField | default=`False` |
| `is_document_verified` | BooleanField | default=`False` |
| `is_active` | BooleanField | default=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |
| `last_login_at` | DateTimeField | null=`True`, blank=`True` |
| `password_set` | BooleanField | default=`False` |

Meta — ordering: `['-created_at']`; indexes: `[models.Index(fields=['phone_number']), models.Index(fields=['email']), models.Index(fields=['user_type']), models.Index(fields=['firm'])]`.

### UserFirmRole

Source: [backend/accounts/models.py:280](backend/accounts/models.py#L280).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `user` | ForeignKey | `CustomUser`, on_delete=`models.CASCADE`, related_name=`'firm_memberships'` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'firm_members'`, null=`True`, blank=`True` |
| `branch` | ForeignKey | `'firms.Branch'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'branch_members'` |
| `user_type` | CharField | max_length=`20`, choices=`CustomUser.USER_TYPE_CHOICES` |
| `is_active` | BooleanField | default=`True` |
| `is_last_active` | BooleanField | default=`False` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — indexes: `[models.Index(fields=['user', 'firm']), models.Index(fields=['is_active'])]`; unique_together: `('user', 'firm')`.

### AdvocateParalegalAssignment

Source: [backend/accounts/models.py:317](backend/accounts/models.py#L317).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `advocate` | ForeignKey | `CustomUser`, on_delete=`models.CASCADE`, related_name=`'assigned_paralegals'`, limit_choices_to=`{'user_type': 'advocate'}` |
| `paralegal` | ForeignKey | `CustomUser`, on_delete=`models.CASCADE`, related_name=`'assigned_advocates'`, limit_choices_to=`{'user_type': 'paralegal'}` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'advocate_paralegal_assignments'`, null=`True`, blank=`True` |
| `assigned_by` | ForeignKey | `CustomUser`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'paralegal_assignments_made'` |
| `is_active` | BooleanField | default=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

Meta — indexes: `[models.Index(fields=['advocate', 'firm']), models.Index(fields=['paralegal', 'firm']), models.Index(fields=['is_active'])]`; unique_together: `('advocate', 'paralegal', 'firm')`.

### Task

Source: [backend/tasks/models.py:4](backend/tasks/models.py#L4).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.CASCADE`, related_name=`'tasks'` |
| `assigned_to` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'assigned_tasks'` |
| `title` | CharField | max_length=`255` |
| `description` | TextField | blank=`True` |
| `status` | CharField | max_length=`20`, choices=`STATUS_CHOICES`, default=`'pending'` |
| `due_date` | DateTimeField | null=`True`, blank=`True` |
| `created_at` | DateTimeField | auto_now_add=`True` |
| `updated_at` | DateTimeField | auto_now=`True` |

### AuditLog

Source: [backend/audit/models.py:5](backend/audit/models.py#L5).

| Field | Django type | Declared options |
|---|---|---|
| `id` | UUIDField | primary_key=`True`, default=`uuid.uuid4`, editable=`False` |
| `user` | ForeignKey | `'accounts.CustomUser'`, on_delete=`models.SET_NULL`, null=`True`, related_name=`'audit_logs'` |
| `actor_name` | CharField | max_length=`320`, blank=`True` |
| `actor_role` | CharField | max_length=`20`, blank=`True` |
| `action` | CharField | max_length=`50`, choices=`ACTION_CHOICES` |
| `description` | TextField | blank=`True` |
| `ip_address` | GenericIPAddressField | null=`True`, blank=`True` |
| `user_agent` | TextField | blank=`True` |
| `resource_type` | CharField | max_length=`50`, blank=`True`, null=`True` |
| `resource_id` | CharField | max_length=`255`, blank=`True`, null=`True` |
| `firm` | ForeignKey | `'firms.Firm'`, on_delete=`models.SET_NULL`, null=`True`, blank=`True`, related_name=`'audit_logs'` |
| `created_at` | DateTimeField | auto_now_add=`True` |

Meta — ordering: `['-created_at']`; indexes: `[models.Index(fields=['user', '-created_at']), models.Index(fields=['action', '-created_at']), models.Index(fields=['firm', '-created_at', '-id'], name='audit_firm_recent_idx')]`.

## Appendix B. Source-derived API route and action inventory

Root mounts are from [myproject/urls.py](backend/myproject/urls.py). DRF default route conventions are used (underscored action names unless url_path overrides). For ModelViewSet, base collection supports GET/POST and detail GET/PUT/PATCH/DELETE unless overridden or rejected by permissions. GenericViewSet explicit handlers are shown. Dynamic permission/serializer methods and action overrides are authoritative. These are static route capabilities, not runtime guarantees. See Section 4 for examples and scope/security findings.

### CaseViewSet

Router: [backend/cases/urls.py:14](backend/cases/urls.py#L14). View: [backend/cases/views.py:14](backend/cases/views.py#L14).

Base path: `/api/cases/cases/`  
Serializer(s): CaseSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/cases/` — GET, POST. Detail `/api/cases/cases/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

### HearingViewSet

Router: [backend/cases/urls.py:15](backend/cases/urls.py#L15). View: [backend/cases/views.py:245](backend/cases/views.py#L245).

Base path: `/api/cases/hearings/`  
Serializer(s): HearingSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/cases/hearings/` — GET, POST. Detail `/api/cases/hearings/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

### CaseDraftViewSet

Router: [backend/cases/urls.py:16](backend/cases/urls.py#L16). View: [backend/cases/views.py:253](backend/cases/views.py#L253).

Base path: `/api/cases/drafts/`  
Serializer(s): CaseDraftSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/cases/drafts/` — GET, POST. Detail `/api/cases/drafts/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/drafts/by-advocate/` | [by_advocate](backend/cases/views.py#L265) | View policy |
| POST | `/api/cases/drafts/import_from_ecourts/` | [import_from_ecourts](backend/cases/views.py#L340) | View policy |
| POST | `/api/cases/drafts/search_ecourts_by_party/` | [search_ecourts_by_party](backend/cases/views.py#L422) | View policy |
| POST | `/api/cases/drafts/search_ecourts_by_advocate/` | [search_ecourts_by_advocate](backend/cases/views.py#L461) | View policy |
| POST | `/api/cases/drafts/search_ecourts_by_filing_number/` | [search_ecourts_by_filing_number](backend/cases/views.py#L497) | View policy |
| POST | `/api/cases/drafts/get_cause_list/` | [get_cause_list](backend/cases/views.py#L536) | View policy |
| POST | `/api/cases/drafts/{id}/sync_with_ecourts/` | [sync_with_ecourts](backend/cases/views.py#L571) | View policy |

### CaseDocumentRequestViewSet

Router: [backend/cases/urls.py:17](backend/cases/urls.py#L17). View: [backend/cases/views_document_requests.py:14](backend/cases/views_document_requests.py#L14).

Base path: `/api/cases/document-requests/`  
Serializer(s): CaseDocumentRequestSerializer, CaseDocumentRequestCreateSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/cases/document-requests/` — GET, POST. Detail `/api/cases/document-requests/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/document-requests/by-case/` | [by_case](backend/cases/views_document_requests.py#L115) | View policy |
| GET | `/api/cases/document-requests/my-requests/` | [my_requests](backend/cases/views_document_requests.py#L140) | View policy |
| POST | `/api/cases/document-requests/{id}/fulfill/` | [fulfill_request](backend/cases/views_document_requests.py#L195) | View policy |
| POST | `/api/cases/document-requests/{id}/verify/` | [verify_document](backend/cases/views_document_requests.py#L273) | View policy |
| GET | `/api/cases/document-requests/pending-count/` | [pending_count](backend/cases/views_document_requests.py#L360) | View policy |

### ServiceAttemptViewSet

Router: [backend/cases/urls.py:18](backend/cases/urls.py#L18). View: [backend/cases/views_service.py:11](backend/cases/views_service.py#L11).

Base path: `/api/cases/service-attempts/`  
Serializer(s): ServiceAttemptSerializer, ServiceAttemptListSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/service-attempts/` — GET, POST. Detail `/api/cases/service-attempts/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/service-attempts/by-case/` | [by_case](backend/cases/views_service.py#L96) | View policy |
| GET | `/api/cases/service-attempts/pending/` | [pending](backend/cases/views_service.py#L153) | View policy |
| GET | `/api/cases/service-attempts/statistics/` | [statistics](backend/cases/views_service.py#L178) | View policy |

### DocumentChecklistViewSet

Router: [backend/cases/urls.py:21](backend/cases/urls.py#L21). View: [backend/cases/views_prelitigation.py:29](backend/cases/views_prelitigation.py#L29).

Base path: `/api/cases/document-checklists/`  
Serializer(s): DocumentChecklistSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/document-checklists/` — GET, POST. Detail `/api/cases/document-checklists/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/document-checklists/by_case_type/` | [by_case_type](backend/cases/views_prelitigation.py#L52) | View policy |

### CaseDocumentChecklistItemViewSet

Router: [backend/cases/urls.py:22](backend/cases/urls.py#L22). View: [backend/cases/views_prelitigation.py:75](backend/cases/views_prelitigation.py#L75).

Base path: `/api/cases/case-document-checklist/`  
Serializer(s): CaseDocumentChecklistItemSerializer, CaseDocumentChecklistItemListSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/case-document-checklist/` — GET, POST. Detail `/api/cases/case-document-checklist/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/case-document-checklist/by-case/` | [by_case](backend/cases/views_prelitigation.py#L121) | View policy |
| POST | `/api/cases/case-document-checklist/create_from_template/` | [create_from_template](backend/cases/views_prelitigation.py#L176) | View policy |
| GET | `/api/cases/case-document-checklist/pending_documents/` | [pending_documents](backend/cases/views_prelitigation.py#L235) | View policy |

### CaseResearchViewSet

Router: [backend/cases/urls.py:23](backend/cases/urls.py#L23). View: [backend/cases/views_prelitigation.py:251](backend/cases/views_prelitigation.py#L251).

Base path: `/api/cases/case-research/`  
Serializer(s): CaseResearchSerializer, CaseResearchListSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/case-research/` — GET, POST. Detail `/api/cases/case-research/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/case-research/by-case/` | [by_case](backend/cases/views_prelitigation.py#L296) | View policy |

### LegalNoticeViewSet

Router: [backend/cases/urls.py:24](backend/cases/urls.py#L24). View: [backend/cases/views_prelitigation.py:327](backend/cases/views_prelitigation.py#L327).

Base path: `/api/cases/legal-notices/`  
Serializer(s): LegalNoticeSerializer, LegalNoticeListSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/cases/legal-notices/` — GET, POST. Detail `/api/cases/legal-notices/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/cases/legal-notices/by-case/` | [by_case](backend/cases/views_prelitigation.py#L378) | View policy |
| GET | `/api/cases/legal-notices/pending_responses/` | [pending_responses](backend/cases/views_prelitigation.py#L409) | View policy |
| GET | `/api/cases/legal-notices/overdue_responses/` | [overdue_responses](backend/cases/views_prelitigation.py#L430) | View policy |
| POST | `/api/cases/legal-notices/{id}/update_status/` | [update_status](backend/cases/views_prelitigation.py#L451) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_sent_email/` | [mark_sent_email](backend/cases/views_prelitigation.py#L509) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_delivered_email/` | [mark_delivered_email](backend/cases/views_prelitigation.py#L553) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_opened_email/` | [mark_opened_email](backend/cases/views_prelitigation.py#L587) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_sent_whatsapp/` | [mark_sent_whatsapp](backend/cases/views_prelitigation.py#L622) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_delivered_whatsapp/` | [mark_delivered_whatsapp](backend/cases/views_prelitigation.py#L666) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_read_whatsapp/` | [mark_read_whatsapp](backend/cases/views_prelitigation.py#L700) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_sent_physical/` | [mark_sent_physical](backend/cases/views_prelitigation.py#L735) | View policy |
| POST | `/api/cases/legal-notices/{id}/mark_delivered_physical/` | [mark_delivered_physical](backend/cases/views_prelitigation.py#L786) | View policy |
| GET | `/api/cases/legal-notices/{id}/delivery_status/` | [delivery_status](backend/cases/views_prelitigation.py#L832) | View policy |

### ClientViewSet

Router: [backend/clients/urls.py:6](backend/clients/urls.py#L6). View: [backend/clients/views.py:13](backend/clients/views.py#L13).

Base path: `/api/clients/`  
Serializer(s): ClientSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/clients/` — GET, POST. Detail `/api/clients/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/clients/advocates/` | [list_advocates](backend/clients/views.py#L162) | View policy |
| POST | `/api/clients/choose-advocate/` | [choose_advocate](backend/clients/views.py#L182) | View policy |
| GET | `/api/clients/my-clients/` | [my_clients](backend/clients/views.py#L239) | View policy |
| GET | `/api/clients/{id}/documents/` | [client_documents](backend/clients/views.py#L283) | View policy |
| GET | `/api/clients/by-user/(?P<user_id>[^/.]+)/` | [client_by_user](backend/clients/views.py#L354) | View policy |
| GET | `/api/clients/{id}/cases/` | [client_cases](backend/clients/views.py#L404) | View policy |

### LeadViewSet

Router: [backend/clients/urls_leads.py:6](backend/clients/urls_leads.py#L6). View: [backend/clients/views.py:517](backend/clients/views.py#L517).

Base path: `/api/leads/`  
Serializer(s): LeadSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/leads/` — GET, POST. Detail `/api/leads/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/leads/pipeline-stats/` | [pipeline_stats](backend/clients/views.py#L624) | View policy |
| POST | `/api/leads/{id}/convert/` | [convert](backend/clients/views.py#L641) | View policy |

### CalendarEventViewSet

Router: [backend/calendar_events/urls.py:6](backend/calendar_events/urls.py#L6). View: [backend/calendar_events/views.py:15](backend/calendar_events/views.py#L15).

Base path: `/api/calendar/events/`  
Serializer(s): CalendarEventSerializer, CalendarEventListSerializer, PlatformOwnerEventSerializer  
Permission declaration: `[permissions.IsAuthenticated]`.

- Collection `/api/calendar/events/` — GET, POST. Detail `/api/calendar/events/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/calendar/events/broadcast/` | [broadcast](backend/calendar_events/views.py#L95) | View policy |
| GET | `/api/calendar/events/by-firm/(?P<firm_id>[^/.]+)/` | [by_firm](backend/calendar_events/views.py#L135) | View policy |
| GET | `/api/calendar/events/by-advocate/(?P<advocate_id>[^/.]+)/` | [by_advocate](backend/calendar_events/views.py#L154) | View policy |
| GET | `/api/calendar/events/by-client/(?P<client_id>[^/.]+)/` | [by_client](backend/calendar_events/views.py#L179) | View policy |
| GET | `/api/calendar/events/month_view/` | [month_view](backend/calendar_events/views.py#L196) | View policy |
| GET | `/api/calendar/events/week_view/` | [week_view](backend/calendar_events/views.py#L250) | View policy |
| GET | `/api/calendar/events/day_view/` | [day_view](backend/calendar_events/views.py#L282) | View policy |
| GET | `/api/calendar/events/upcoming/` | [upcoming](backend/calendar_events/views.py#L310) | View policy |
| GET | `/api/calendar/events/today/` | [today](backend/calendar_events/views.py#L329) | View policy |
| POST | `/api/calendar/events/{id}/mark_completed/` | [mark_completed](backend/calendar_events/views.py#L348) | View policy |
| POST | `/api/calendar/events/{id}/cancel/` | [cancel](backend/calendar_events/views.py#L358) | View policy |

### DocumentTemplateViewSet

Router: [backend/documents/urls.py:17](backend/documents/urls.py#L17). View: [backend/documents/views_templates.py:609](backend/documents/views_templates.py#L609).

Base path: `/api/documents/templates/`  
Serializer(s): DocumentTemplateSerializer  
Permission declaration: `[IsAuthenticated]`.

- Collection `/api/documents/templates/` — GET, POST. Detail `/api/documents/templates/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

### FilledTemplateViewSet

Router: [backend/documents/urls.py:18](backend/documents/urls.py#L18). View: [backend/documents/views_templates.py:623](backend/documents/views_templates.py#L623).

Base path: `/api/documents/filled-templates/`  
Serializer(s): FilledTemplateSerializer  
Permission declaration: `[IsAuthenticated]`.

- Collection `/api/documents/filled-templates/` — GET, POST. Detail `/api/documents/filled-templates/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/filled-templates/{id}/share/` | [share](backend/documents/views_templates.py#L651) | View policy |
| POST | `/api/documents/filled-templates/{id}/sign/` | [sign](backend/documents/views_templates.py#L660) | View policy |

### CourtFormTemplateViewSet

Router: [backend/documents/urls.py:19](backend/documents/urls.py#L19). View: [backend/documents/views_templates.py:28](backend/documents/views_templates.py#L28).

Base path: `/api/documents/court-form-templates/`  
Serializer(s): CourtFormTemplateSerializer  
Permission declaration: `[IsAuthenticated]`.

- Collection `/api/documents/court-form-templates/` — GET, POST. Detail `/api/documents/court-form-templates/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/court-form-templates/{id}/duplicate/` | [duplicate](backend/documents/views_templates.py#L56) | View policy |

### FilledCourtFormViewSet

Router: [backend/documents/urls.py:20](backend/documents/urls.py#L20). View: [backend/documents/views_templates.py:73](backend/documents/views_templates.py#L73).

Base path: `/api/documents/filled-court-forms/`  
Serializer(s): FilledCourtFormSerializer, FilledCourtFormCreateSerializer  
Permission declaration: `[IsAuthenticated]; dynamic get_permissions override`.

- Collection `/api/documents/filled-court-forms/` — GET, POST. Detail `/api/documents/filled-court-forms/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/filled-court-forms/{id}/move-to-other/` | [move_to_other](backend/documents/views_templates.py#L187) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/move-to-all/` | [move_to_all](backend/documents/views_templates.py#L191) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/copy-to-other/` | [copy_to_other](backend/documents/views_templates.py#L195) | View policy |
| POST | `/api/documents/filled-court-forms/create_from_template/` | [create_from_template](backend/documents/views_templates.py#L238) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/refresh_index/` | [refresh_index](backend/documents/views_templates.py#L289) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/update_priority/` | [update_priority](backend/documents/views_templates.py#L355) | View policy |
| GET | `/api/documents/filled-court-forms/download_master_pdf/` | [download_master_pdf](backend/documents/views_templates.py#L378) | View policy |
| GET | `/api/documents/filled-court-forms/preview_filing_pack/` | [preview_filing_pack](backend/documents/views_templates.py#L402) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/share_with_client/` | [share_with_client](backend/documents/views_templates.py#L429) | View policy |
| POST | `/api/documents/filled-court-forms/{id}/sign/` | [sign](backend/documents/views_templates.py#L440) | View policy |
| GET | `/api/documents/filled-court-forms/{id}/docx_html/` | [docx_html](backend/documents/views_templates.py#L470) | [permissions.AllowAny] |
| GET | `/api/documents/filled-court-forms/{id}/pdf/` | [pdf](backend/documents/views_templates.py#L506) | [permissions.AllowAny] |
| POST | `/api/documents/filled-court-forms/{id}/generate_pdf/` | [generate_pdf](backend/documents/views_templates.py#L524) | View policy |

### CaseSignatureViewSet

Router: [backend/documents/urls.py:21](backend/documents/urls.py#L21). View: [backend/documents/views_templates.py:690](backend/documents/views_templates.py#L690).

Base path: `/api/documents/case-signatures/`  
Serializer(s): CaseSignatureSerializer  
Permission declaration: `Default or dynamic permission policy; dynamic get_permissions override`.

- Collection `/api/documents/case-signatures/` — GET, POST. Detail `/api/documents/case-signatures/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

### PersonalizedTemplateViewSet

Router: [backend/documents/urls.py:22](backend/documents/urls.py#L22). View: [backend/documents/views_templates.py:768](backend/documents/views_templates.py#L768).

Base path: `/api/documents/personalized-templates/`  
Serializer(s): PersonalizedTemplateSerializer  
Permission declaration: `[IsAuthenticated]`.

- Collection `/api/documents/personalized-templates/` — GET, POST. Detail `/api/documents/personalized-templates/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/personalized-templates/{id}/add_to_all_documents/` | [add_to_all_documents](backend/documents/views_templates.py#L884) | View policy |
| POST | `/api/documents/personalized-templates/{id}/remove_from_all_documents/` | [remove_from_all_documents](backend/documents/views_templates.py#L973) | View policy |
| GET | `/api/documents/personalized-templates/{id}/download_pdf/` | [download_pdf](backend/documents/views_templates.py#L1001) | View policy |
| POST | `/api/documents/personalized-templates/{id}/duplicate/` | [duplicate](backend/documents/views_templates.py#L1021) | View policy |
| POST | `/api/documents/personalized-templates/import_word/` | [import_word](backend/documents/views_templates.py#L1046) | View policy |

### CaseDraftVersionViewSet

Router: [backend/documents/urls.py:23](backend/documents/urls.py#L23). View: [backend/documents/views_versions.py:93](backend/documents/views_versions.py#L93).

Base path: `/api/documents/draft-versions/`  
Serializer(s): CaseDraftVersionSerializer, CaseDraftVersionListSerializer  
Permission declaration: `[IsAuthenticated]`.

- Collection `/api/documents/draft-versions/` — GET, POST. Detail `/api/documents/draft-versions/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/draft-versions/upload-excerpt-image/` | [upload_excerpt_image](backend/documents/views_versions.py#L242) | [AllowAny] |
| POST | `/api/documents/draft-versions/{id}/name-version/` | [name_version](backend/documents/views_versions.py#L270) | View policy |
| POST | `/api/documents/draft-versions/{id}/restore/` | [restore_version](backend/documents/views_versions.py#L284) | View policy |

### PdfAnnotationShareViewSet

Router: [backend/documents/urls.py:24](backend/documents/urls.py#L24). View: [backend/documents/views_annotation_shares.py:125](backend/documents/views_annotation_shares.py#L125).

Base path: `/api/documents/annotation-shares/`  
Serializer(s): Custom handler / explicit serialization  
Permission declaration: `[IsAuthenticated]`.

- GET `/api/documents/annotation-shares/` (list).
- POST `/api/documents/annotation-shares/` (create).
- GET `/api/documents/annotation-shares/{id}/` (retrieve).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| GET | `/api/documents/annotation-shares/notifications/` | [notifications](backend/documents/views_annotation_shares.py#L283) | View policy |
| POST | `/api/documents/annotation-shares/{id}/seen/` | [seen](backend/documents/views_annotation_shares.py#L305) | View policy |
| GET | `/api/documents/annotation-shares/candidates/` | [candidates](backend/documents/views_annotation_shares.py#L311) | View policy |
| POST | `/api/documents/annotation-shares/setup-case-client/` | [setup_case_client](backend/documents/views_annotation_shares.py#L320) | View policy |
| GET | `/api/documents/annotation-shares/{id}/eligible-recipients/` | [eligible_recipients](backend/documents/views_annotation_shares.py#L358) | View policy |
| GET | `/api/documents/annotation-shares/{id}/sync/` | [sync](backend/documents/views_annotation_shares.py#L407) | View policy |
| GET | `/api/documents/annotation-shares/{id}/pdf/` | [pdf](backend/documents/views_annotation_shares.py#L451) | View policy |
| PUT | `/api/documents/annotation-shares/{id}/annotations/` | [annotations](backend/documents/views_annotation_shares.py#L476) | View policy |
| PUT | `/api/documents/annotation-shares/{id}/workspace/` | [workspace](backend/documents/views_annotation_shares.py#L491) | View policy |
| GET, POST | `/api/documents/annotation-shares/{id}/comments/` | [comments](backend/documents/views_annotation_shares.py#L512) | View policy |
| DELETE | `/api/documents/annotation-shares/{id}/comments/(?P<comment_id>[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})/` | [remove_comment](backend/documents/views_annotation_shares.py#L531) | View policy |
| PUT | `/api/documents/annotation-shares/{id}/recipients/` | [recipients](backend/documents/views_annotation_shares.py#L541) | View policy |

### UserDocumentViewSet

Router: [backend/documents/urls.py:25](backend/documents/urls.py#L25). View: [backend/documents/views.py:14](backend/documents/views.py#L14).

Base path: `/api/documents/`  
Serializer(s): UserDocumentSerializer, UserDocumentListSerializer  
Permission declaration: `[permissions.IsAuthenticated]; dynamic get_permissions override`.

- Collection `/api/documents/` — GET, POST. Detail `/api/documents/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/documents/{id}/restore/` | [restore](backend/documents/views.py#L282) | View policy |
| POST, DELETE | `/api/documents/{id}/permanent-delete/` | [permanent_delete](backend/documents/views.py#L341) | View policy |
| GET | `/api/documents/by_case/` | [by_case](backend/documents/views.py#L444) | View policy |
| POST | `/api/documents/{id}/move-to-other/` | [move_to_other](backend/documents/views.py#L598) | View policy |
| POST | `/api/documents/{id}/copy-to-other/` | [copy_to_other](backend/documents/views.py#L611) | View policy |
| POST | `/api/documents/{id}/move-to-all/` | [move_to_all](backend/documents/views.py#L636) | View policy |
| GET | `/api/documents/by_type/` | [by_type](backend/documents/views.py#L649) | View policy |
| GET | `/api/documents/deleted/` | [deleted](backend/documents/views.py#L664) | View policy |
| GET | `/api/documents/user_documents/` | [user_documents](backend/documents/views.py#L676) | View policy |
| POST | `/api/documents/generate-merged-pdf/` | [generate_merged_pdf](backend/documents/views.py#L760) | View policy |
| GET | `/api/documents/filing-pack-items/` | [filing_pack_items](backend/documents/views.py#L780) | View policy |
| POST | `/api/documents/reorder-filing-pack/` | [reorder_filing_pack](backend/documents/views.py#L1135) | View policy |
| POST | `/api/documents/set-bookmark-group/` | [set_bookmark_group](backend/documents/views.py#L1426) | View policy |
| GET | `/api/documents/filing-pack-manifest/` | [filing_pack_manifest](backend/documents/views.py#L1597) | [permissions.AllowAny] |

### FirmViewSet

Router: [backend/firms/urls.py:6](backend/firms/urls.py#L6). View: [backend/firms/views.py:514](backend/firms/views.py#L514).

Base path: `/api/firms/`  
Serializer(s): FirmSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/firms/` — GET, POST. Detail `/api/firms/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/firms/{id}/suspend/` | [suspend](backend/firms/views.py#L556) | [permissions.IsAuthenticated] |
| POST | `/api/firms/{id}/unsuspend/` | [unsuspend](backend/firms/views.py#L578) | [permissions.IsAuthenticated] |

### BranchViewSet

Router: [backend/firms/urls.py:7](backend/firms/urls.py#L7). View: [backend/firms/views.py:600](backend/firms/views.py#L600).

Base path: `/api/branches/`  
Serializer(s): BranchSerializer  
Permission declaration: `[permissions.IsAuthenticated, IsSubscriptionActive]`.

- Collection `/api/branches/` — GET, POST. Detail `/api/branches/{id}/` — GET, PUT, PATCH, DELETE (subject to view behavior).

| Method | URL | Action | Declared permission override |
|---|---|---|---|
| POST | `/api/branches/{id}/assign_admin/` | [assign_admin](backend/firms/views.py#L711) | [permissions.IsAuthenticated] |
| POST | `/api/branches/{id}/unassign_admin/` | [unassign_admin](backend/firms/views.py#L780) | [permissions.IsAuthenticated] |
| GET | `/api/branches/{id}/admins/` | [admins](backend/firms/views.py#L825) | [permissions.IsAuthenticated] |

### DashboardViewSet

Router: [backend/firms/urls.py:8](backend/firms/urls.py#L8). View: [backend/firms/views.py:25](backend/firms/views.py#L25).

Base path: `/api/dashboard/`  
Serializer(s): Custom handler / explicit serialization  
Permission declaration: `[permissions.IsAuthenticated]`.

- GET `/api/dashboard/` (list).

Audit routes are mounted under /api/ (see [audit/urls.py](backend/audit/urls.py)); account and user routes likewise (see [accounts/urls.py](backend/accounts/urls.py)). They are described in Sections 2 and 4.
