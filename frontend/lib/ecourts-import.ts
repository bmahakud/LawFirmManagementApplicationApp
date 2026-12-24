import { API } from './api';
import { customFetch } from './fetch';

export const ORISSA_HIGH_COURT = 'High Court of Orissa';
export const OFFICIAL_ECOURTS_URL = 'https://hcservices.ecourts.gov.in/hcservices/';
export type SearchMethod = 'cnr' | 'case_number';
export type SearchSource = 'provider' | 'pasted_plain_text';
export type CourtSearch = { method: SearchMethod; source_mode: SearchSource; cnr_number?: string; refresh_case_id?: string;
  high_court?: string; bench?: string; case_type?: string; case_number?: string; year?: string };
export type CourtCandidate = { id: string; label: string; cnr_number?: string | null };
export type CourtPreview = {
  accepted: boolean; source_mode: string;
  identifiers: Record<string, string | null>;
  parties: Record<string, string[] | null>;
  court: { court_name: string | null; bench: string | null; judges: string[] | null };
  status: Record<string, string | null>; hearing_dates: Record<string, string | null>;
  provisions: Record<string, string | null>;
  missing_fields: string[]; conflicts: { code: string; field?: string | null }[]; warnings: string[];
  hearing_history?: string[] | null; orders?: string[] | null;
  filed_documents?: string[] | null; interlocutory_applications?: string[] | null;
};
export type CourtRefreshConfirm = { preview_version: string; reviewed: boolean };
export type CourtRefreshTarget = { id: string; cnr: string; onUpdated: () => void };
export type CourtImportSession = { id: string; state: string; expires_at: string; criteria: CourtSearch;
  duplicate_cnr: boolean | null; duplicate_check_complete: boolean; persistence_enabled: boolean;
  preview_version?: string | null; captured_at?: string | null; confirmation_blockers?: string[];
  refresh?: { case_id: string; case_changed: boolean; calendar_note: string; changes: { field: string; before: string | null; after: string | null; apply: boolean; reason: string }[] } | null;
  preview: CourtPreview | null; search?: { mode: 'manual_capture_required' | 'candidates'; candidates: CourtCandidate[] } };
export type CourtAssignment = { client_id: string; representing: '' | 'petitioner' | 'respondent';
  assigned_advocate_id: string; assigned_paralegal_id: string; branch_id: string; internal_reference: string };
export type CourtConfirm = { preview_version: string; reviewed: boolean; client_id?: string | null; representing?: string | null;
  assigned_advocate_id?: string | null; assigned_paralegal_id?: string | null; branch_id?: string | null; internal_reference?: string };
export type CourtSelections = { clients: { id: string; label: string }[]; advocates: { id: string; label: string }[];
  paralegals: { id: string; label: string }[]; branches: { id: string; label: string }[];
  branch_locked: boolean; branch_id: string | null; advocate_locked: boolean; default_advocate_id: string | null };
export type CourtConfirmed = { state: 'confirmed'; case_id: string; replayed: boolean; detail_path: string };

export class CourtImportApiError extends Error {
  constructor(public status: number, public code: string, message: string, public preview?: CourtPreview) {
    super(message); this.name = 'CourtImportApiError';
  }
}

export function importPortalAllowed(viewBase?: string): boolean {
  return ['/advocate/cases', '/firm-admin/cases', '/super-admin/cases'].includes(viewBase || '');
}

export function buildCourtSearch(method: SearchMethod, source: SearchSource, fields: Record<string, string>): CourtSearch {
  if (method === 'cnr') {
    if (!/^[a-zA-Z0-9\s-]+$/.test(fields.cnr || '') || !/^[\x00-\x7F]*$/.test(fields.cnr || ''))
      throw new Error('Enter a CNR using ASCII letters and numbers. Spaces and hyphens are allowed.');
    const cnr = fields.cnr.replace(/[\s-]/g, '').toUpperCase();
    if (!/^[A-Z0-9]{16}$/.test(cnr)) throw new Error('The CNR must contain 16 letters and numbers.');
    return { method, source_mode: source, cnr_number: cnr };
  }
  const bench = (fields.bench || '').trim();
  const caseType = (fields.caseType || '').replace(/\s/g, '').toUpperCase();
  const number = (fields.caseNumber || '').trim();
  const year = (fields.year || '').trim();
  if (!bench || bench.length > 255) throw new Error('Enter the exact bench label shown on the official court record.');
  if (!/^[A-Z][A-Z0-9().-]*$/.test(caseType) || caseType.length > 50) throw new Error('Enter the case type shown on the official record.');
  if (!/^[0-9]+$/.test(number) || number.length > 50) throw new Error('Enter the numeric case number, keeping any leading zeros.');
  if (!/^[0-9]{4}$/.test(year) || year === '0000') throw new Error('Enter a four-digit case year.');
  return { method, source_mode: source, high_court: ORISSA_HIGH_COURT, bench, case_type: caseType, case_number: number, year };
}

export function upcomingCourtDate(record: {
  status?: string; court_next_hearing_date?: string | null;
  court_import_details?: { latest_court_fields?: Pick<CourtPreview, 'status'> | null; original_court_fields?: Pick<CourtPreview, 'status'> } | null;
},
  today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())): string | null {
  const date = record.court_next_hearing_date;
  const source = record.court_import_details?.latest_court_fields || record.court_import_details?.original_court_fields;
  if ([record.status, source?.status.case_status].some(
    status => ['disposed', 'disposed off', 'closed', 'decided'].includes((status || '').toLowerCase())
  )) return null;
  return date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= today ? date : null;
}

export function courtDate(value: string | null | undefined): string {
  if (!value) return 'Not provided';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value + 'T12:00:00Z');
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function conflictMessage(conflict: { code: string; field?: string | null }): string {
  const field = (conflict.field || 'record').replace(/_/g, ' ').replace('cnr', 'CNR');
  const messages: Record<string, string> = {
    identifier_mismatch: `The ${field} does not match your search.`,
    expected_identifier_missing: `The expected ${field} is missing from this record.`,
    invalid_or_ambiguous_date: `The ${field} is invalid or ambiguous. Use an unambiguous date.`,
    multiple_records_or_repeated_identity: 'More than one case identity was detected. Paste a single selected court record.',
    court_identity_missing_or_mismatch: `The ${field} is missing or does not match the selected court and bench.`,
    plain_text_required: 'Paste plain text rather than HTML.',
    conflicting_values: `The record contains conflicting values for ${field}.`,
  };
  return messages[conflict.code] || `Review the ${field}; this record could not be accepted.`;
}

export function previewWarnings(preview: CourtPreview): string[] {
  return preview.warnings.map(value => value.startsWith('User-pasted') ? 'Pasted details have not been independently verified.'
    : value.startsWith('Configured provider') ? 'Provider details have not been independently verified.'
    : value.startsWith('Unlabelled') ? 'Some text was not recognized. Check the extracted details against the source.'
    : value.startsWith('Missing hearing') ? 'Hearing dates are incomplete. No hearing date has been inferred.' : value);
}

async function request<T>(endpoint: string, method: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await customFetch(endpoint, { method, signal, cache: 'no-store', ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const messages: Record<number, string> = {
      401: 'Your sign-in has expired. Sign in again to continue.',
      403: 'Court import is not available in your current role, firm or subscription context.',
      404: 'This import session is no longer accessible. Start a new search.',
      409: data.code === 'duplicate_cnr' ? 'This CNR already exists in your case register. No additional case was created.'
        : data.code === 'case_changed' ? 'This case changed while you were reviewing. Start a new refresh and review the changes again.'
        : 'The preview or confirmation changed. Refresh and review before importing.',
      410: 'This import session has expired or was cancelled. Start a new search.',
      422: 'This capture was rejected. Review the issues below and try again.',
      429: 'Too many requests. Wait a moment before trying again.',
      503: data.code === 'confirmation_retryable' ? 'Confirmation is busy. Retry the same reviewed request.'
        : 'The connected provider is unavailable. You can still use a pasted court record.',
    };
    const providerErrors: Record<string, string> = {
      provider_authentication_failed: 'The court provider rejected its credentials. Ask your administrator to check the API token.',
      provider_access_denied: 'The court provider denied access. Ask your administrator to check permissions and credits.',
      provider_insufficient_credits: 'The court provider has insufficient credits. You can paste the court record instead.',
      provider_case_not_found: 'No case was found for this CNR. Check the number or paste the court record.',
      provider_rate_limited: 'The court provider rate limit was reached. Wait before searching again.',
      provider_timeout: 'The court lookup timed out. Try again or paste the court record.',
      provider_invalid_record: 'The provider record is invalid or does not match your CNR. You can paste a court record instead.',
      provider_not_configured: 'The court provider is not configured. You can paste a court record instead.',
    };
    throw new CourtImportApiError(response.status, typeof data.code === 'string' ? data.code : 'request_failed',
      providerErrors[data.code] || messages[response.status] || 'The request could not be completed. Check your entries and try again.', data.preview);
  }
  return data as T;
}

export const courtImports = {
  async allowed(signal?: AbortSignal) {
    // OPTIONS runs the actual view's authentication, membership, role and
    // subscription permissions without creating an import session.
    const response = await customFetch(API.COURT_IMPORTS.SEARCH, { method: 'OPTIONS', signal, cache: 'no-store' });
    return response.ok;
  },
  search: (criteria: CourtSearch, signal?: AbortSignal) => request<CourtImportSession>(API.COURT_IMPORTS.SEARCH, 'POST', criteria, signal),
  capture: (id: string, body: { text?: string; candidate_id?: string; permitted_use_confirmed: boolean }, signal?: AbortSignal) =>
    request<CourtImportSession>(API.COURT_IMPORTS.CAPTURE(id), 'POST', body, signal),
  preview: (id: string, signal?: AbortSignal) => request<CourtImportSession>(API.COURT_IMPORTS.PREVIEW(id), 'GET', undefined, signal),
  cancel: (id: string, signal?: AbortSignal) => request<{ id: string; state: string }>(API.COURT_IMPORTS.CANCEL(id), 'POST', {}, signal),
  selections: (branchId: string, signal?: AbortSignal) => request<CourtSelections>(API.COURT_IMPORTS.SELECTIONS + (branchId ? `?branch_id=${encodeURIComponent(branchId)}` : ''), 'GET', undefined, signal),
  confirm: (id: string, body: CourtConfirm, signal?: AbortSignal) => request<CourtConfirmed>(API.COURT_IMPORTS.CONFIRM(id), 'POST', body, signal),
  applyRefresh: (id: string, body: CourtRefreshConfirm, signal?: AbortSignal) => request<CourtConfirmed>(API.COURT_IMPORTS.APPLY_REFRESH(id), 'POST', body, signal),
};
