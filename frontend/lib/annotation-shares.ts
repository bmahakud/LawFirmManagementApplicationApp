import { API } from './api';
import { customFetch } from './fetch';

export type Access = 'view' | 'comment' | 'edit';
export type Point = { x: number; y: number };
export type Annotation = {
  id: string;
  kind: 'highlight' | 'note' | 'drawing';
  page: number;
  text: string;
  color: string;
  rects?: (Point & { width: number; height: number })[];
  points?: Point[];
  stroke_width?: number;
  opacity?: number;
};

export type ShareSource = {
  documentId: string;
  title: string;
  sourceDigest: string;
  annotations: Annotation[];
  workspaceSnapshot?: Record<string, any>;
};

export type SharePerson = {
  id: string;
  name: string;
  email: string;
  contact_email?: string;
  needs_account?: boolean;
  role: string;
  is_case_person: boolean;
  is_firm_member: boolean;
};

export type ShareRecipientSummary = {
  id: string;
  name: string;
  email: string;
  role: string;
  access: Access;
  shared_at?: string;
};

export type ShareSummary = {
  id: string;
  case_id?: string;
  case_title?: string;
  document_identifier?: string;
  document_title: string;
  shared_by: string;
  access: Access | 'manage';
  created_at?: string;
  updated_at: string;
  shared_at?: string;
  unread?: boolean;
  recipients?: ShareRecipientSummary[];
};

export type ShareDetail = ShareSummary & {
  annotations: Annotation[];
  workspace_snapshot?: Record<string, any>;
  revision: number;
  owner_email?: string;
  recipients?: (SharePerson & { access: Access })[];
};

export type SharePage = { results: ShareSummary[]; count: number; previous: string | null; next: string | null };

export type DraftNotificationsData = {
  unread_count: number;
  results: (Pick<ShareSummary, 'id' | 'document_title' | 'shared_by'> & {
    access: Access;
    notified_at: string;
    unread: boolean;
  })[];
};

export const annotationSharesUrl = API.DOCUMENTS.ANNOTATION_SHARES.LIST;
export const draftNotificationsChanged = 'documind:notifications-changed';
export const sharedReviewLink = (id: string) => `/shared-annotations/${encodeURIComponent(id)}`;

export function openSharedDraftLink(review: Pick<ShareSummary, 'id' | 'access' | 'case_id'>) {
  if (review.access === 'manage' && review.case_id) {
    const query = new URLSearchParams({ tab: 'Drafting', sharedDraft: review.id });
    return `/advocate/cases/${encodeURIComponent(review.case_id)}?${query}`;
  }
  return sharedReviewLink(review.id);
}

export const accessLabel = { view: 'Can view', comment: 'Can comment', edit: 'Can edit', manage: 'Owner' };

export class ShareRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function shareRequest(url: string = API.DOCUMENTS.ANNOTATION_SHARES.LIST, init?: RequestInit) {
  const endpoint = url.startsWith('/api/') ? url : API.DOCUMENTS.ANNOTATION_SHARES.LIST + url;
  const response = await customFetch(endpoint, { ...init, cache: 'no-store' });
  if (response.ok) return response;
  const error = await response.json().catch(() => ({}));
  const message = [error.detail, error.recipients, error.workspace_node_id, error.non_field_errors]
    .flat().find(value => typeof value === 'string' && value !== 'Not found.');
  throw new ShareRequestError(response.status, message || (
    response.status === 404 ? 'This review is unavailable or your access has changed.' : 'Could not complete the request. Try again.'
  ));
}

export async function getShareData<T>(url: string = API.DOCUMENTS.ANNOTATION_SHARES.LIST, init?: RequestInit): Promise<T> {
  return (await shareRequest(url, init)).json();
}
