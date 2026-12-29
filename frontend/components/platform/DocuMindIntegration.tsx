'use client';

import { useEffect, useState } from 'react';
import { API } from '@/lib/api';
import { getShareData, ShareRequestError, type ShareSummary } from '@/lib/annotation-shares';
import SharedDraftFrame from './SharedDraftFrame';

const draftingPanel = 'w-full relative isolate overflow-hidden rounded-2xl border border-advocate-sidebar-line shadow-2xl bg-advocate-sidebar flex flex-col';
const caseDraftingHeight = 'max(26rem, calc(100dvh - 6rem))';

export function SharedCaseDraft({ caseId, reviewId }: {
  caseId: string; reviewId: string; libraryHref?: string;
}) {
  return <div className={draftingPanel} style={{ height: caseDraftingHeight }}>
    <div className="flex items-center justify-between border-b border-advocate-sidebar-line bg-advocate-sidebar px-5 py-3">
      <span className="text-xs font-semibold uppercase tracking-wide text-advocate-sidebar-text">Document &amp; Drafting Workspace</span>
    </div>
    <SharedDraftFrame key={reviewId} reviewId={reviewId} ownerCaseId={caseId} />
  </div>;
}

// Both first opening and subsequent visits use the same server-backed viewer.
// Preparing the workspace creates no recipients and grants no new permissions.
export function DocuMindIntegration({ caseId, reviewId }: {
  caseId: string; reviewId?: string; initialDraftUrl?: string | null; fillWorkspace?: boolean; openSharedInCase?: boolean;
  caseAccess?: 'manage' | 'edit' | 'comment' | 'view' | null;
}) {
  const [draft, setDraft] = useState<{ caseId: string; id: string }>();
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError('');
    if (reviewId) {
      setDraft({ caseId, id: reviewId });
      return () => controller.abort();
    }
    void getShareData<ShareSummary>(API.DOCUMENTS.ANNOTATION_SHARES.ENSURE_CASE_DRAFT, {
      method: 'POST', signal: controller.signal, body: JSON.stringify({ case_id: caseId }),
    }).then(result => {
      if (!controller.signal.aborted) setDraft({ caseId, id: result.id });
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof ShareRequestError ? cause.message : 'Could not open the drafting workspace. Try again.');
    });
    return () => controller.abort();
  }, [caseId, retry, reviewId]);
  if (draft?.caseId === caseId) return <SharedCaseDraft caseId={caseId} reviewId={draft.id} />;
  return <div className="flex min-h-72 flex-col items-center justify-center gap-3 rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
    {error ? <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)} className="rounded-lg border border-slate-200 px-4 py-2">Retry opening draft</button></> : <>
      <p role="status">Opening drafting workspace…</p>
      <div role="progressbar" aria-label="Preparing drafting workspace" aria-valuemin={0} aria-valuemax={100} className="h-2 w-full max-w-sm overflow-hidden rounded-full bg-slate-100">
        <div className="h-full w-2/5 animate-pulse rounded-full bg-advocate-brand" />
      </div>
    </>}
  </div>;
}
