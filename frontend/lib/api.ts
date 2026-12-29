function resolveApiBaseUrl() {
  if (process.env.NEXT_PUBLIC_API_BASE_URL) {
    return process.env.NEXT_PUBLIC_API_BASE_URL.replace(/\/$/, "");
  }

  // In production, the API is typically served from the same public origin.
  if (typeof window !== "undefined") {
    return window.location.origin.replace(/\/$/, "");
  }

  // Server-side fallback for local development/build time.
  return "http://127.0.0.1:8000";
}

export const API_BASE_URL = resolveApiBaseUrl();

/**
 * Complete AntLegal API Reference Layer.
 * Base URL: Configurable via NEXT_PUBLIC_API_BASE_URL environment variable
 * Production requests use the configured API URL or current origin.
 */
export const API = {
  AVATARS: {
    FIRM: (name: string) => `https://ui-avatars.com/api/?name=${encodeURIComponent(name)}&background=0e2340&color=fff`,
  },
  AUTH: {
    LOGIN_USERNAME_PASSWORD: "/api/auth/login_username_password/",
    LOGOUT: "/api/auth/logout/",
    REQUEST_PHONE_OTP: "/api/auth/send_otp/",
    REQUEST_EMAIL_OTP: "/api/auth/request_email_otp/",
    VERIFY_OTP: "/api/auth/verify_otp/",
    FORGOT_PASSWORD_LOOKUP: "/api/auth/forgot_password_lookup/",
    FORGOT_PASSWORD_REQUEST_OTP: "/api/auth/forgot_password_request_otp/",
    FORGOT_PASSWORD_VERIFY_OTP: "/api/auth/forgot_password_verify_otp/",
    FORGOT_PASSWORD_RESET: "/api/auth/forgot_password_reset/"
  },
  DASHBOARD: {
    GET: "/api/dashboard/"
  },
  USERS: {
    LIST: "/api/users/",
    ME: "/api/users/me/",
    DETAIL: (id: string) => `/api/users/${id}/`,
    REGISTER: "/api/users/register/",
    // Firm Owner onboarding accepts either firm: UUID or new_firm: { firm_name, email, phone_number, city, state, country }.
    // new_firm creates the firm and its Super Admin together in one transaction.
    ADD_USER: "/api/users/add_user/",
    SWITCH_FIRM: "/api/users/switch_firm/",
    CHANGE_PASSWORD: "/api/users/change_password/",
    ALL_ADVOCATES: "/api/users/all_advocates/",
    BY_TYPE: (userType: string) => `/api/users/?user_type=${encodeURIComponent(userType)}`,
    DIRECTORY: (userType: string, branch?: string) => `/api/users/?${new URLSearchParams({ ...(userType === 'all' ? {} : { user_type: userType }), ...(branch ? { branch } : {}) }).toString()}`,
    BY_ASSOCIATED_FIRM: (firmId: string) => `/api/users/?${new URLSearchParams({ associated_firm: firmId })}`,
    LOOKUP: "/api/users/lookup/",
    LOOKUP_BY: (type: 'email' | 'phone', value: string) => `/api/users/lookup/?${type}=${encodeURIComponent(value)}`,
    // Phone verification endpoints
    SEND_PHONE_OTP: "/api/users/send_phone_otp/",
    VERIFY_PHONE_OTP: "/api/users/verify_phone_otp/",
    // Email verification endpoints
    REQUEST_EMAIL_OTP: "/api/auth/request_email_otp/",
    VERIFY_OTP: "/api/auth/verify_otp/",
    // Paralegal assignment
    ASSIGN_PARALEGAL: "/api/users/assign_paralegal/",
    UNASSIGN_PARALEGAL: "/api/users/unassign_paralegal/",
    MY_PARALEGALS: "/api/users/my_paralegals/",
    MY_ADVOCATES: "/api/users/my_advocates/"
  },
  FIRMS: {
    LIST: "/api/firms/",
    CREATE: "/api/firms/",
    DETAIL: (uuid: string) => `/api/firms/${uuid}/`,
    ACTION: (uuid: string, action: string) => `/api/firms/${uuid}/${action}/`,
    BRANCHES: {
      LIST: "/api/branches/",
      CREATE: "/api/branches/",
      DETAIL: (uuid: string) => `/api/branches/${uuid}/`,
      ASSIGN_ADMIN: (uuid: string) => `/api/branches/${uuid}/assign_admin/`,
      UNASSIGN_ADMIN: (uuid: string) => `/api/branches/${uuid}/unassign_admin/`,
      ADMINS: (uuid: string) => `/api/branches/${uuid}/admins/`
    }
  },
  DOCUMENTS: {
    LIST: "/api/documents/",
    UPLOAD: "/api/documents/",
    DETAIL: (uuid: string) => `/api/documents/${uuid}/`,
    RESTORE: (id: string) => `/api/documents/${id}/restore/`,
    PERMANENT_DELETE: (id: string) => `/api/documents/${id}/permanent-delete/`,
    USER_DOCUMENTS: "/api/documents/user_documents/",
    BY_CLIENT: (id: string) => `/api/documents/by_client/?client_id=${id}`,
    BY_CASE: (id: string, section: string = 'all') => `/api/documents/by_case/?case_id=${id}&section=${section}`,
    STATS: "/api/documents/stats/",
    MOVE_TO_OTHER: (id: string) => `/api/documents/${id}/move-to-other/`,
    COPY_TO_OTHER: (id: string) => `/api/documents/${id}/copy-to-other/`,
    MOVE_TO_ALL: (id: string) => `/api/documents/${id}/move-to-all/`,
    PROXY_DOWNLOAD: (url: string, filename: string) =>
      `/api/proxy-download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(filename)}`,
    GENERATE_MERGED_PDF: "/api/documents/generate-merged-pdf/",
    FILING_PACK_MANIFEST: (caseId: string) => `/api/documents/filing-pack-manifest/?case_id=${encodeURIComponent(caseId)}`,
    FILING_PACK_ITEMS: (caseId: string) => `/api/documents/filing-pack-items/?case_id=${encodeURIComponent(caseId)}`,
    REORDER_FILING_PACK: "/api/documents/reorder-filing-pack/",
    SET_BOOKMARK_GROUP: "/api/documents/set-bookmark-group/",
    TEMPLATES: "/api/documents/templates/",
    TEMPLATES_OBJ: {
      LIST: "/api/documents/templates/",
      DETAIL: (id: string) => `/api/documents/templates/${id}/`,
      CREATE_FILLED: (id: string) => `/api/documents/templates/${id}/create_filled/`,
    },
    COURT_FORM_TEMPLATES: {
      LIST: "/api/documents/court-form-templates/",
      DETAIL: (id: string) => `/api/documents/court-form-templates/${id}/`,
      PREVIEW: (id: string) => `/api/documents/court-form-templates/${id}/preview/`,
      INITIALIZE_FORMS: "/api/documents/court-form-templates/initialize_forms/",
    },
    FILLED_TEMPLATES: {
      LIST: "/api/documents/filled-templates/",
      CREATE: "/api/documents/filled-templates/",
      DETAIL: (id: string) => `/api/documents/filled-templates/${id}/`,
      BY_CASE: (caseId: string) => `/api/documents/filled-templates/by_case/?case_id=${caseId}`,
      SHARE: (id: string) => `/api/documents/filled-templates/${id}/share_with_client/`,
      SIGN: (id: string) => `/api/documents/filled-templates/${id}/sign/`,
      CLIENT_SIGN: (id: string) => `/api/documents/filled-templates/${id}/client_sign/`,
      ADVOCATE_SIGN: (id: string) => `/api/documents/filled-templates/${id}/advocate_sign/`,
      GENERATE_PDF: (id: string) => `/api/documents/filled-templates/${id}/generate_pdf/`,
      SIGNING_VIEW: (id: string) => `/api/documents/filled-templates/${id}/signing_view/`,
      PUBLIC_CLIENT_SIGN: (id: string) => `/api/documents/filled-templates/${id}/public_client_sign/`,
    },
    FILLED_COURT_FORMS: {
      MOVE_TO_OTHER: (id: string) => `/api/documents/filled-court-forms/${id}/move-to-other/`,
      COPY_TO_OTHER: (id: string) => `/api/documents/filled-court-forms/${id}/copy-to-other/`,
      MOVE_TO_ALL: (id: string) => `/api/documents/filled-court-forms/${id}/move-to-all/`,
      LIST: "/api/documents/filled-court-forms/",
      BY_CASE: (caseId: string) => `/api/documents/filled-court-forms/?case=${encodeURIComponent(caseId)}`,
      CREATE: "/api/documents/filled-court-forms/",
      DETAIL: (id: string) => `/api/documents/filled-court-forms/${id}/`,
      CREATE_FROM_TEMPLATE: "/api/documents/filled-court-forms/create_from_template/",
      SHARE_WITH_CLIENT: (id: string) => `/api/documents/filled-court-forms/${id}/share_with_client/`,
      SIGN: (id: string) => `/api/documents/filled-court-forms/${id}/sign/`,
      PDF: (id: string, revision?: string) =>
        revision
          ? `/api/documents/filled-court-forms/${id}/pdf/?revision=${encodeURIComponent(revision)}`
          : `/api/documents/filled-court-forms/${id}/pdf/`,
      DOCX_HTML: (id: string) => `/api/documents/filled-court-forms/${id}/docx_html/`,
      REFRESH_INDEX: (id: string) => `/api/documents/filled-court-forms/${id}/refresh_index/`,
      PREVIEW_FILING_PACK: (caseId: string) => `/api/documents/filled-court-forms/preview_filing_pack/?case_id=${caseId}`,
      GENERATE_FORM_PDF: (id: string) => `/api/documents/filled-court-forms/${id}/generate_pdf/`,
      GENERATE_MASTER_PACK: "/api/documents/filled-court-forms/generate_master_pack/",
      DOWNLOAD_MASTER_PDF: (caseId: string) => `/api/documents/filled-court-forms/download_master_pdf/?case_id=${encodeURIComponent(caseId)}`,
      UPDATE_PRIORITY: (id: string) => `/api/documents/filled-court-forms/${id}/update_priority/`,
    },
    DRAFT_VERSIONS: {
      LIST: "/api/documents/draft-versions/",
      CREATE: "/api/documents/draft-versions/",
      DETAIL: (id: string) => `/api/documents/draft-versions/${id}/`,
      BY_CASE: (caseId: string, documentIdentifier?: string) =>
        documentIdentifier
          ? `/api/documents/draft-versions/?case_id=${encodeURIComponent(caseId)}&document_identifier=${encodeURIComponent(documentIdentifier)}`
          : `/api/documents/draft-versions/?case_id=${encodeURIComponent(caseId)}`,
      NAME_VERSION: (id: string) => `/api/documents/draft-versions/${id}/name-version/`,
      RESTORE: (id: string) => `/api/documents/draft-versions/${id}/restore/`,
      DELETE: (id: string) => `/api/documents/draft-versions/${id}/`,
      UPLOAD_EXCERPT_IMAGE: "/api/documents/draft-versions/upload-excerpt-image/",
    },
    CASE_SIGNATURES: {
      LIST: "/api/documents/case-signatures/",
      CREATE: "/api/documents/case-signatures/",
      BY_CASE: (caseId: string) => `/api/documents/case-signatures/?case=${encodeURIComponent(caseId)}`,
      DETAIL: (id: string) => `/api/documents/case-signatures/${id}/`,
    },
    ANNOTATION_SHARES: {
      ENSURE_CASE_DRAFT: "/api/documents/annotation-shares/ensure-case-draft/",
      VERSIONS: (id: string, before?: number, named = false) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/versions/?${new URLSearchParams({ ...(before ? { before: String(before) } : {}), ...(named ? { named: '1' } : {}) })}`,
      VERSION: (id: string, version: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/`,
      NAME_VERSION: (id: string, version: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/name/`,
      RESTORE_VERSION: (id: string, version: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/versions/${encodeURIComponent(version)}/restore/`,
      LIST: "/api/documents/annotation-shares/",
      CREATE: "/api/documents/annotation-shares/",
      BY_DIRECTION: (direction: 'received' | 'sent', page: number) =>
        `/api/documents/annotation-shares/?direction=${direction}&page=${page}`,
      BY_SELECTION: (caseId: string, documentIdentifier: string, currentOnly = false) =>
        `/api/documents/annotation-shares/?case_id=${encodeURIComponent(caseId)}&document_identifier=${encodeURIComponent(documentIdentifier)}${currentOnly ? '&current=1' : ''}`,
      CANDIDATES: (caseId: string, documentIdentifier: string) =>
        `/api/documents/annotation-shares/candidates/?case_id=${encodeURIComponent(caseId)}&document_identifier=${encodeURIComponent(documentIdentifier)}`,
      SETUP_CASE_CLIENT: "/api/documents/annotation-shares/setup-case-client/",
      NOTIFICATIONS: "/api/documents/annotation-shares/notifications/",
      DETAIL: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/`,
      SYNC: (id: string, query = '') =>
        query
          ? `/api/documents/annotation-shares/${encodeURIComponent(id)}/sync/?${query}`
          : `/api/documents/annotation-shares/${encodeURIComponent(id)}/sync/`,
      SEEN: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/seen/`,
      PDF: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/pdf/`,
      EXCERPT_URL: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/excerpt-url/`,
      ELIGIBLE_RECIPIENTS: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/eligible-recipients/`,
      RECIPIENTS: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/recipients/`,
      ANNOTATIONS: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/annotations/`,
      WORKSPACE: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/workspace/`,
      COMMENTS: (id: string) => `/api/documents/annotation-shares/${encodeURIComponent(id)}/comments/`,
      REMOVE_COMMENT: (id: string, commentId: string) =>
        `/api/documents/annotation-shares/${encodeURIComponent(id)}/comments/${encodeURIComponent(commentId)}/`,
    },
    PERSONALIZED_TEMPLATES: {
      LIST: "/api/documents/personalized-templates/",
      CREATE: "/api/documents/personalized-templates/",
      DETAIL: (id: string) => `/api/documents/personalized-templates/${id}/`,
      BY_CASE: (caseId: string) => `/api/documents/personalized-templates/?case_id=${encodeURIComponent(caseId)}`,
      ADD_TO_ALL_DOCUMENTS: (id: string) => `/api/documents/personalized-templates/${id}/add_to_all_documents/`,
      REMOVE_FROM_ALL_DOCUMENTS: (id: string) => `/api/documents/personalized-templates/${id}/remove_from_all_documents/`,
      DOWNLOAD_PDF: (id: string) => `/api/documents/personalized-templates/${id}/download_pdf/`,
      DUPLICATE: (id: string) => `/api/documents/personalized-templates/${id}/duplicate/`,
      IMPORT_WORD: "/api/documents/personalized-templates/import_word/",
    }
  },
  DOCUMENT_REQUESTS: {
    LIST: "/api/cases/document-requests/",
    DETAIL: (id: string) => `/api/cases/document-requests/${id}/`,
    BY_CASE: (caseId: string) => `/api/cases/document-requests/by-case/?case_id=${caseId}`,
    MY_REQUESTS: "/api/cases/document-requests/my-requests/",
    FULFILL: (id: string) => `/api/cases/document-requests/${id}/fulfill/`,
    VERIFY: (id: string) => `/api/cases/document-requests/${id}/verify/`,
    PENDING_COUNT: "/api/cases/document-requests/pending-count/",
  },
  CLIENTS: {
    LIST: "/api/users/?user_type=client",
    DETAIL: (uuid: string) => `/api/clients/${uuid}/`,
    MY_CLIENTS: "/api/clients/my-clients/",
    CLIENT_DOCUMENTS: (uuid: string) => `/api/clients/${uuid}/documents/`,
    CLIENT_CASES: (uuid: string) => `/api/clients/${uuid}/cases/`
  },
  LEADS: {
    ASSIGNMENT_OPTIONS: "/api/leads/assignment-options/",
    LIST: "/api/leads/",
    CREATE: "/api/leads/",
    DETAIL: (id: string) => `/api/leads/${id}/`,
    UPDATE: (id: string) => `/api/leads/${id}/`,
    DELETE: (id: string) => `/api/leads/${id}/`,
    CONVERT: (id: string) => `/api/leads/${id}/convert/`,
    PIPELINE_STATS: "/api/leads/pipeline-stats/",
  },
  PARALEGALS: {
    MY_PARALEGALS: "/api/users/my_paralegals/",
    ADD_USER: "/api/users/add_user/",
  },
  PARTNERS: {
    LIST: "/api/partners/",
    ADD: "/api/partners/",
    DETAIL: (uuid: string) => `/api/partners/${uuid}/`
  },
  AUDIT_LOGS: {
    LIST: "/api/audit-logs/",
    FIRM_ACTIVITY: "/api/firm-activity/",
    FIRM_ACTIVITY_PEOPLE: "/api/firm-activity/people/",
    DETAIL: (uuid: string) => `/api/audit-logs/${uuid}/`
  },
  CONFIG: {
    GET: "/api/config/settings/",
    PUBLIC: "/api/config/settings/public/",
    UPDATE: "/api/config/update_settings/"
  },
  CASES: {
    LIST: "/api/cases/cases/",
    CREATE: "/api/cases/cases/",
    IMPORT_EDIT_OPTIONS: (id: string) => `/api/cases/cases/${encodeURIComponent(id)}/import-options/`,
    DETAIL: (id: string) => `/api/cases/cases/${id}/`
  },
  COURT_IMPORTS: {
    SEARCH: "/api/cases/court-imports/search/",
    CAPTURE: (id: string) => `/api/cases/court-imports/${encodeURIComponent(id)}/capture/`,
    PREVIEW: (id: string) => `/api/cases/court-imports/${encodeURIComponent(id)}/preview/`,
    CANCEL: (id: string) => `/api/cases/court-imports/${encodeURIComponent(id)}/cancel/`,
    SELECTIONS: "/api/cases/court-imports/selections/",
    CONFIRM: (id: string) => `/api/cases/court-imports/${encodeURIComponent(id)}/confirm/`,
    APPLY_REFRESH: (id: string) => `/api/cases/court-imports/${encodeURIComponent(id)}/apply-refresh/`
  },
  JOIN_LINKS: {
    LIST: "/api/join-links/",
    CREATE: "/api/join-links/",
    DETAIL: (id: string) => `/api/join-links/${id}/`,
    DELETE: (id: string) => `/api/join-links/${id}/`,
    GET_DETAILS: (id: string) => `/api/join-links/${id}/details/`,
    JOIN: (id: string) => `/api/join-links/${id}/join/`
  },
  CALENDAR: {
    EVENTS: "/api/calendar/events/",
    MONTH_VIEW: (year: number, month: number) => `/api/calendar/events/month_view/?year=${year}&month=${month}`,
    WEEK_VIEW: (date?: string) => date ? `/api/calendar/events/week_view/?date=${date}` : "/api/calendar/events/week_view/",
    DAY_VIEW: (date: string) => `/api/calendar/events/day_view/?date=${date}`,
    TODAY: "/api/calendar/events/today/",
    UPCOMING: "/api/calendar/events/upcoming/",
    DETAIL: (id: string) => `/api/calendar/events/${id}/`,
    MARK_COMPLETED: (id: string) => `/api/calendar/events/${id}/mark_completed/`,
    CANCEL: (id: string) => `/api/calendar/events/${id}/cancel/`
  },
  BILLING: {
    FINANCE_OVERVIEW: {
      DASHBOARD: "/api/billing/finance-overview/dashboard/",
      MONTHLY_REPORT: (year: number) => `/api/billing/finance-overview/monthly_report/?year=${year}`,
    },
    INVOICES: {
      LIST: "/api/billing/invoices/",
      PAGE: (page: number) => `/api/billing/invoices/?page=${page}`,
      CREATE: "/api/billing/invoices/",
      DETAIL: (id: string) => `/api/billing/invoices/${id}/`,
      MARK_PAID: (id: string) => `/api/billing/invoices/${id}/mark_paid/`,
      MY_INVOICES: "/api/billing/invoices/my_invoices/",
      STATS: "/api/billing/invoices/stats/",
      OVERDUE: "/api/billing/invoices/overdue/",
      UNPAID: "/api/billing/invoices/unpaid/",
    },
    ADVOCATE_INVOICES: {
      LIST: "/api/billing/advocate-invoices/",
      CREATE: "/api/billing/advocate-invoices/",
      DETAIL: (id: string) => `/api/billing/advocate-invoices/${id}/`,
      SUBMIT: (id: string) => `/api/billing/advocate-invoices/${id}/submit/`,
      SEND_TO_ADVOCATE: (id: string) => `/api/billing/advocate-invoices/${id}/send_to_advocate/`,
      REVIEW: (id: string) => `/api/billing/advocate-invoices/${id}/review/`,
      PAY: (id: string) => `/api/billing/advocate-invoices/${id}/pay/`,
      MY_INVOICES: "/api/billing/advocate-invoices/my_invoices/",
      PENDING_APPROVAL: "/api/billing/advocate-invoices/pending_approval/",
      STATS: "/api/billing/advocate-invoices/stats/",
    },
    TIME_ENTRIES: {
      LIST: "/api/billing/time-entries/",
      CREATE: "/api/billing/time-entries/",
      DETAIL: (id: string) => `/api/billing/time-entries/${id}/`,
      MY_ENTRIES: (startDate: string, endDate: string) => `/api/billing/time-entries/my_entries/?start_date=${startDate}&end_date=${endDate}`,
      UNBILLED: "/api/billing/time-entries/unbilled/",
    },
    EXPENSES: {
      LIST: "/api/billing/expenses/",
      CREATE: "/api/billing/expenses/",
      DETAIL: (id: string) => `/api/billing/expenses/${id}/`,
      UNBILLED: "/api/billing/expenses/unbilled/",
    }
  },
  SUBSCRIPTIONS: {
    FIRM_SUBSCRIPTIONS: "/api/subscriptions/firm-subscriptions/",
    ACTIVATE: "/api/subscriptions/firm-subscriptions/activate/",
    UPGRADE: "/api/subscriptions/firm-subscriptions/upgrade/",
    REFILL: "/api/subscriptions/firm-subscriptions/refill/",
    STATUS: "/api/subscriptions/firm-subscriptions/status/",
    PLANS: {
      LIST: "/api/subscriptions/plans/",
      DETAIL: (id: string) => `/api/subscriptions/plans/${id}/`,
      ACTIVATE: (id: string) => `/api/subscriptions/plans/${id}/activate/`,
    },
    PLATFORM_INVOICES: {
      LIST: "/api/subscriptions/platform-invoices/",
      CREATE: "/api/subscriptions/platform-invoices/",
      DETAIL: (id: string) => `/api/subscriptions/platform-invoices/${id}/`,
      SEND: (id: string) => `/api/subscriptions/platform-invoices/${id}/send/`,
      MARK_PAID: (id: string) => `/api/subscriptions/platform-invoices/${id}/mark_paid/`,
      CANCEL: (id: string) => `/api/subscriptions/platform-invoices/${id}/cancel/`,
      MY_INVOICES: "/api/subscriptions/platform-invoices/my_invoices/",
    }
  }
};

export const SUBSCRIPTION_PLANS = [
  { id: 'da973639-6c65-48ec-b23f-09568671748f', name: 'Trial', price: '₹0', period: '1 month (30 days)' },
  { id: 'd6b8bcb2-37d5-49fe-b6b5-76081ac38a1d', name: 'Basic', price: '₹999', period: 'month' },
  { id: '81d8de45-4415-42f8-8864-8e2b7d9d7812', name: 'Business', price: '₹2,499', period: 'month' },
  { id: '4f468d40-a761-4e26-a7f5-a4f8e45c7534', name: 'Enterprise', price: 'Custom', period: '' },
] as const;
