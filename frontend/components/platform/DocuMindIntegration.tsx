'use client';

import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import toast from 'react-hot-toast';
import {
  Maximize2, Minimize2, Sparkles, Loader2, RefreshCw, CheckCircle2, Zap
} from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { API } from '@/lib/api';
import {
  getShareData,
  openSharedDraftLink,
  ShareRequestError,
  type ShareDetail,
  type ShareSource,
  type ShareSummary,
} from '@/lib/annotation-shares';
import { getCaseDirectory, getCaseWorkspaceSection, withCaseDirectory } from '@/lib/caseWorkspace';
import { resolveDocuMindUrl } from '@/lib/documind-url';
import AnnotationShareDialog from './AnnotationShareDialog';
import SharedDraftFrame from './SharedDraftFrame';

const draftingPanel = 'w-full relative isolate overflow-hidden rounded-2xl border border-advocate-sidebar-line shadow-2xl bg-advocate-sidebar flex flex-col transition-all';
const caseDraftingHeight = 'max(26rem, calc(100dvh - 6rem))';

function DraftingHeader({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-advocate-sidebar-line bg-advocate-sidebar px-5 py-3 shadow-md backdrop-blur-xl z-[60]">
      <span className="text-xs font-semibold uppercase tracking-wide text-advocate-sidebar-text">
        Document &amp; Drafting Workspace
      </span>
      {children}
    </div>
  );
}

export function SharedCaseDraft({ caseId, reviewId, libraryHref }: {
  caseId: string;
  reviewId: string;
  libraryHref: string;
}) {
  return (
    <div className={draftingPanel} style={{ height: caseDraftingHeight }}>
      <DraftingHeader>
        <Link href={libraryHref} className="rounded-xl border border-[#5c134d]/80 bg-[#2d0b25]/80 px-3.5 py-2 text-xs font-semibold text-[#fdf2f9] hover:bg-[#3d0e32]">
          Drafting library
        </Link>
      </DraftingHeader>
      <SharedDraftFrame key={reviewId} reviewId={reviewId} ownerCaseId={caseId} />
    </div>
  );
}

function resolveLawfirmAppUrl() {
  if (process.env.NEXT_PUBLIC_LAWFIRM_APP_URL) {
    return process.env.NEXT_PUBLIC_LAWFIRM_APP_URL;
  }

  if (typeof window !== 'undefined') {
    return window.location.origin;
  }

  return 'https://antlegal.anthemgt.com';
}

const DOCU_MIND_URL = resolveDocuMindUrl();
const LAWFIRM_APP_URL = resolveLawfirmAppUrl();

function getOrigin(value: string) {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
}

function sanitizeNullBytes<T>(value: T): T {
  if (typeof value === 'string') {
    return value.replace(/\0/g, '') as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map(sanitizeNullBytes) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      result[k.replace(/\0/g, '')] = sanitizeNullBytes(v);
    }
    return result as unknown as T;
  }
  return value;
}

interface DocuMindIntegrationProps {
  caseId: string;
  initialDraftUrl?: string | null;
  fillWorkspace?: boolean;
  openSharedInCase?: boolean;
  caseAccess?: "manage" | "edit" | "comment" | "view" | null;
}

type CaseShareSyncResponse =
  | { changed: false }
  | { changed: true; detail: ShareDetail; comments: { id: string }[] };

export function DocuMindIntegration({
  caseId, initialDraftUrl, fillWorkspace = false, openSharedInCase = false, caseAccess: suppliedAccess,
}: DocuMindIntegrationProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [resolvedAccess, setResolvedAccess] = useState<{ caseId: string; access: DocuMindIntegrationProps['caseAccess'] }>();
  useEffect(() => {
    if (!caseId) return;
    const controller = new AbortController();
    const refreshAccess = async () => {
      try {
        const response = await customFetch(API.CASES.DETAIL(caseId), { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (response.ok) {
          const data = await response.json();
          setResolvedAccess({ caseId, access: data.access ?? null });
        } else if ([401, 403, 404].includes(response.status)) {
          setResolvedAccess({ caseId, access: null });
        }
      } catch { /* A transient failure leaves the last confirmed access in place. */ }
    };
    void refreshAccess();
    const timer = window.setInterval(refreshAccess, 12000);
    window.addEventListener('focus', refreshAccess);
    return () => { controller.abort(); window.clearInterval(timer); window.removeEventListener('focus', refreshAccess); };
  }, [caseId, suppliedAccess]);
  const caseAccess = resolvedAccess?.caseId === caseId ? resolvedAccess.access : suppliedAccess;
  const canShareAnnotations = caseAccess === 'manage';
  const canEditCaseDraft = canShareAnnotations || caseAccess === 'edit';
  const [shareSource, setShareSource] = useState<ShareSource>();
  const [isSaving, setIsSaving] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isMerging, setIsMerging] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Document states fetched from APIs
  const [caseDocuments, setCaseDocuments] = useState<any[]>([]);
  const [filledForms, setFilledForms] = useState<any[]>([]);
  const [masterDoc, setMasterDoc] = useState<any | null>(null);
  const [iframeReady, setIframeReady] = useState(false);

  const containerRef = useRef<HTMLDivElement>(null);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const hasAutoLoadedRef = useRef(false);

  const docuMindOrigin = getOrigin(DOCU_MIND_URL);
  const lawfirmOrigin = typeof window !== 'undefined' ? window.location.origin : getOrigin(LAWFIRM_APP_URL);
  const iframeSrc = `${DOCU_MIND_URL}?caseId=${encodeURIComponent(caseId)}${lawfirmOrigin ? `&parentOrigin=${encodeURIComponent(lawfirmOrigin)}` : ''
    }${canShareAnnotations ? '&shareAnnotations=1' : ''}${canEditCaseDraft ? '' : '&readOnly=1'}`;

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      const next = !prev;
      if (next) {
        if (containerRef.current?.requestFullscreen) {
          containerRef.current.requestFullscreen().catch(() => { });
        }
      } else {
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => { });
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  const prevDocsCountRef = useRef<number>(0);
  const prevMasterUpdatedAtRef = useRef<string | null>(null);
  const activeCaseDocIdRef = useRef<string>('');
  const activeCaseShareCleanupRef = useRef<(() => void) | null>(null);
  const activeCaseShareStateRef = useRef<{
    documentId: string;
    shareId: string;
    revision: number;
    access: string;
    channel: BroadcastChannel | null;
    markLocalRevision: (rev: number) => void;
  } | null>(null);

  const postToIframe = useCallback((payload: Record<string, unknown>) => {
    if (!iframeRef.current?.contentWindow || !docuMindOrigin) return;
    iframeRef.current.contentWindow.postMessage(payload, docuMindOrigin);
  }, [docuMindOrigin]);

  const stopCaseShareSync = useCallback(() => {
    activeCaseShareCleanupRef.current?.();
    activeCaseShareCleanupRef.current = null;
    activeCaseShareStateRef.current = null;
  }, []);

  const startCaseShareSync = useCallback(async (documentId: string, initialDetail?: ShareDetail) => {
    stopCaseShareSync();
    if (!caseId || !documentId || !docuMindOrigin || !caseAccess) return;

    const controller = new AbortController();
    const { signal } = controller;
    let pollTimer: ReturnType<typeof setTimeout> | null = null;
    let pollInFlight = false;
    let lastActivityAt = Date.now();
    let lastInteractionBump = 0;
    let channel: BroadcastChannel | null = null;

    const clearPollTimer = () => {
      if (pollTimer) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
    };

    let cleanedUp = false;
    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      controller.abort();
      clearPollTimer();
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      window.removeEventListener('pointerdown', bumpActivity);
      window.removeEventListener('keydown', bumpActivity);
      if (channel) {
        channel.removeEventListener('message', onChannelMessage);
        channel.close();
        channel = null;
      }
    };
    activeCaseShareCleanupRef.current = cleanup;

    let activeShareId = '';
    let lastRevision = 0;
    let lastAccess = '';
    let knownComments: { count: number; lastId: string } | undefined;

    const rememberComments = (comments: { id: string }[]) => {
      knownComments = { count: comments.length, lastId: comments.at(-1)?.id ?? '' };
    };

    const pushPullToIframe = (detail: ShareDetail, isInitial: boolean) => {
      if (cleanedUp || signal.aborted || activeCaseDocIdRef.current !== documentId) return;
      postToIframe({
        type: 'DOCU_MIND_CASE_SHARE_PULL',
        documentId,
        shareId: detail.id,
        revision: detail.revision,
        canEdit: detail.access === 'manage' || detail.access === 'edit',
        workspaceSnapshot: detail.workspace_snapshot,
        isInitial,
      });
    };

    const syncDelayMs = () => {
      const idle = Date.now() - lastActivityAt;
      if (idle < 20_000) return 3_000;
      if (idle < 60_000) return 8_000;
      if (idle < 180_000) return 20_000;
      return 45_000;
    };

    const syncNow = async () => {
      if (cleanedUp || signal.aborted || pollInFlight || document.hidden || !activeShareId) return;
      pollInFlight = true;
      try {
        const params = new URLSearchParams({ revision: String(lastRevision) });
        if (lastAccess) params.set('access', lastAccess);
        if (knownComments) {
          params.set('comment_count', String(knownComments.count));
          params.set('last_comment_id', knownComments.lastId);
        }
        const result = await getShareData<CaseShareSyncResponse>(
          API.DOCUMENTS.ANNOTATION_SHARES.SYNC(activeShareId, params.toString()),
          { signal }
        );
        if (cleanedUp || signal.aborted) return;
        if (result.changed) {
          rememberComments(result.comments);
          const detail = result.detail;
          if (detail.revision > lastRevision || detail.access !== lastAccess) {
            lastRevision = detail.revision;
            lastAccess = detail.access;
            lastActivityAt = Date.now();
            if (activeCaseShareStateRef.current?.shareId === detail.id) {
              activeCaseShareStateRef.current.revision = detail.revision;
              activeCaseShareStateRef.current.access = detail.access;
            }
            pushPullToIframe(detail, false);
          }
        }
      } catch (err) {
        if (cleanedUp || signal.aborted) return;
        if (err instanceof ShareRequestError && (err.status === 403 || err.status === 404)) {
          postToIframe({ type: 'DOCU_MIND_CASE_SHARE_STATUS', documentId, hasShare: false });
          if (activeCaseShareStateRef.current?.shareId === activeShareId) {
            activeCaseShareStateRef.current = null;
          }
          cleanup();
        }
      } finally {
        pollInFlight = false;
      }
    };

    const scheduleNextPoll = () => {
      clearPollTimer();
      if (cleanedUp || signal.aborted || document.hidden || !activeShareId) return;
      pollTimer = setTimeout(() => {
        void syncNow().finally(scheduleNextPoll);
      }, syncDelayMs());
    };

    const onVisibilityOrFocus = () => {
      if (document.hidden) {
        clearPollTimer();
        return;
      }
      lastActivityAt = Date.now();
      void syncNow().finally(scheduleNextPoll);
    };

    const bumpActivity = () => {
      const now = Date.now();
      if (now - lastInteractionBump < 3_000) return;
      lastInteractionBump = now;
      const wasIdle = now - lastActivityAt >= 15_000;
      lastActivityAt = now;
      if (wasIdle && !document.hidden && activeShareId) {
        void syncNow().finally(scheduleNextPoll);
      }
    };

    const onChannelMessage = (ev: MessageEvent) => {
      if (ev.data?.type === 'changed') {
        lastActivityAt = Date.now();
        void syncNow().finally(scheduleNextPoll);
      }
    };

    try {
      let detail = initialDetail;
      if (!detail) {
        const selection = await getShareData<{ results?: ShareSummary[] }>(
          API.DOCUMENTS.ANNOTATION_SHARES.BY_SELECTION(caseId, documentId, true),
          { signal }
        );
        if (cleanedUp || signal.aborted || activeCaseDocIdRef.current !== documentId) return;
        const first = selection?.results?.[0];
        if (!first?.id) {
          postToIframe({ type: 'DOCU_MIND_CASE_SHARE_STATUS', documentId, hasShare: false });
          cleanup();
          return;
        }
        if (openSharedInCase && first.case_id === caseId) {
          const currentUrl = new URL(window.location.href);
          if (currentUrl.pathname === pathname && getCaseWorkspaceSection(currentUrl.searchParams) === 'Drafting') {
            cleanup();
            const target = first.access === 'manage' ? openSharedDraftLink(first) : `${pathname}?tab=Drafting&sharedDraft=${encodeURIComponent(first.id)}`;
            router.replace(withCaseDirectory(target, getCaseDirectory(currentUrl.searchParams)), { scroll: false });
            return;
          }
        }
        const result = await getShareData<CaseShareSyncResponse>(
          API.DOCUMENTS.ANNOTATION_SHARES.SYNC(first.id), { signal }
        );
        if (!result.changed) throw new Error('The initial draft snapshot is unavailable.');
        detail = result.detail;
        rememberComments(result.comments);
      }
      if (cleanedUp || signal.aborted || activeCaseDocIdRef.current !== documentId) return;

      activeShareId = detail.id;
      lastRevision = detail.revision;
      lastAccess = detail.access;
      channel = typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(`antlegal:shared-draft:${detail.id}`)
        : null;
      channel?.addEventListener('message', onChannelMessage);

      activeCaseShareStateRef.current = {
        documentId,
        shareId: detail.id,
        revision: detail.revision,
        access: detail.access,
        channel,
        markLocalRevision: (rev: number) => {
          lastRevision = Math.max(lastRevision, rev);
          lastActivityAt = Date.now();
          if (activeCaseShareStateRef.current?.shareId === detail!.id) {
            activeCaseShareStateRef.current.revision = lastRevision;
          }
          scheduleNextPoll();
        },
      };

      pushPullToIframe(detail, !initialDetail);
      window.addEventListener('focus', onVisibilityOrFocus);
      document.addEventListener('visibilitychange', onVisibilityOrFocus);
      window.addEventListener('pointerdown', bumpActivity, { passive: true });
      window.addEventListener('keydown', bumpActivity, { passive: true });
      scheduleNextPoll();
    } catch {
      if (!cleanedUp && !signal.aborted) {
        postToIframe({ type: 'DOCU_MIND_CASE_SHARE_STATUS', documentId, hasShare: false });
      }
      cleanup();
    }
  }, [caseAccess, caseId, docuMindOrigin, openSharedInCase, pathname, postToIframe, router, stopCaseShareSync]);

  useEffect(() => {
    return () => stopCaseShareSync();
  }, [stopCaseShareSync]);

  // Fetch case documents and filled court forms
  const fetchCaseFiles = useCallback(async () => {
    if (!caseId) return;
    try {
      const [caseDocsRes, filledFormsRes] = await Promise.all([
        customFetch(`${API.DOCUMENTS.BY_CASE(caseId, 'all')}`).catch(() => null),
        customFetch(`${API.DOCUMENTS.FILLED_COURT_FORMS.LIST}?case=${caseId}`).catch(() => null),
      ]);

      let docs: any[] = [];
      let forms: any[] = [];
      let foundMaster: any = null;

      if (caseDocsRes && caseDocsRes.ok) {
        const data = await caseDocsRes.json();
        docs = Array.isArray(data) ? data : data.results || [];
        setCaseDocuments(docs);

        foundMaster = docs.find((d: any) =>
          d.document_title?.toLowerCase().includes('master case filing pack')
        );
        if (foundMaster) {
          setMasterDoc(foundMaster);
        }
      }

      if (filledFormsRes && filledFormsRes.ok) {
        const data = await filledFormsRes.json();
        forms = Array.isArray(data) ? data : data.results || [];
        setFilledForms(forms);
      }

      const backendBase = process.env.NEXT_PUBLIC_API_BASE_URL || (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') ? 'http://127.0.0.1:8000' : window.location.origin);

      let masterManifest: any[] = [];
      let allFilesReplaced = false;
      let lastPageMapping: any = null;
      let lastPageMappingId: string | null = null;
      if (foundMaster?.filing_pack_manifest && Array.isArray(foundMaster.filing_pack_manifest)) {
        masterManifest = foundMaster.filing_pack_manifest;
      } else if (foundMaster?.verification_notes) {
        try {
          const parsed = typeof foundMaster.verification_notes === 'string' ? JSON.parse(foundMaster.verification_notes) : foundMaster.verification_notes;
          if (Array.isArray(parsed)) {
            masterManifest = parsed;
          } else if (parsed && typeof parsed === 'object') {
            masterManifest = parsed.manifest_json || parsed.manifest || [];
            allFilesReplaced = Boolean(parsed.all_files_replaced);
            lastPageMapping = parsed.last_page_mapping || null;
            lastPageMappingId = parsed.last_page_mapping_id || null;
          }
        } catch {}
      }

      // Sync Master PDF and actual case documents to DocuMind
      if (iframeRef.current && iframeRef.current.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'DOCU_MIND_SYNC_CASE_FILES',
          backendBaseUrl: backendBase,
          caseDocuments: docs,
          masterManifest,
          masterUpdatedAt: foundMaster?.updated_at || null,
          allFilesReplaced,
          pageMapping: lastPageMapping,
          pageMappingId: lastPageMappingId,
        }, '*');

        const storedUpdatedAt = typeof window !== 'undefined' ? localStorage.getItem(`documind_last_master_updated_${caseId}`) : null;
        const isCountChanged = prevDocsCountRef.current > 0 && docs.length !== prevDocsCountRef.current;
        const isMasterUpdated = Boolean(
          foundMaster?.updated_at &&
          ((prevMasterUpdatedAtRef.current && prevMasterUpdatedAtRef.current !== foundMaster.updated_at) ||
           (storedUpdatedAt && storedUpdatedAt !== foundMaster.updated_at))
        );

        // Check if documents were added or filing pack was reordered/recompiled
        if (isCountChanged || isMasterUpdated) {
          const diff = Math.max(1, Math.abs(docs.length - (prevDocsCountRef.current || docs.length)));
          iframeRef.current.contentWindow.postMessage({
            type: 'DOCU_MIND_NEW_FILES_AVAILABLE',
            count: diff,
            isReordered: isMasterUpdated,
            masterUrl: foundMaster?.file_url || null,
            masterManifest,
            updatedAt: foundMaster?.updated_at || null,
            forceReload: isMasterUpdated,
            allFilesReplaced,
            pageMapping: lastPageMapping,
            pageMappingId: lastPageMappingId,
          }, '*');
        }
      }
      prevDocsCountRef.current = docs.length;
      if (foundMaster?.updated_at) {
        prevMasterUpdatedAtRef.current = foundMaster.updated_at;
        if (typeof window !== 'undefined') {
          localStorage.setItem(`documind_last_master_updated_${caseId}`, foundMaster.updated_at);
        }
      }
    } catch (err) {
      console.error('Error fetching case documents:', err);
    }
  }, [caseId]);

  // Listen for filing pack reorder events from ReorderFilingPackModal
  useEffect(() => {
    const handleReorder = (e: Event) => {
      const customEvent = e as CustomEvent;
      const detail = customEvent.detail;
      if (!detail || detail.caseId !== caseId) return;

      if (iframeRef.current && iframeRef.current.contentWindow) {
        iframeRef.current.contentWindow.postMessage({
          type: 'DOCU_MIND_FILING_PACK_REORDERED',
          caseId,
          oldManifest: detail.oldManifest || [],
          newManifest: detail.newManifest || [],
          pageMapping: detail.pageMapping || {},
          pageMappingId: detail.pageMappingId || null,
          masterUrl: detail.masterUrl,
          updatedAt: detail.updatedAt,
          forceReload: true,
        }, '*');
      }

      if (detail.updatedAt) {
        prevMasterUpdatedAtRef.current = detail.updatedAt;
        if (typeof window !== 'undefined') {
          localStorage.setItem(`documind_last_master_updated_${caseId}`, detail.updatedAt);
        }
      }

      fetchCaseFiles();
    };

    window.addEventListener('documind:filing-pack-reordered', handleReorder);
    return () => {
      window.removeEventListener('documind:filing-pack-reordered', handleReorder);
    };
  }, [caseId, fetchCaseFiles]);

  useEffect(() => {
    fetchCaseFiles();
    const interval = setInterval(fetchCaseFiles, 12000);
    const onFocus = () => fetchCaseFiles();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
    };
  }, [fetchCaseFiles]);

  const loadDocumentIntoEditor = async (fileUrl: string, title: string, format: string = 'pdf') => {
    if (!iframeRef.current || !fileUrl) return;
    try {
      setIsLoading(true);
      toast.loading(`Loading "${title}" into editor...`, { id: 'documind-load' });

      let fullUrl = fileUrl;
      if (fileUrl.startsWith('/')) {
        fullUrl = `${window.location.origin}${fileUrl}`;
      }

      const response = await fetch(fullUrl);
      const blob = await response.blob();

      const msg = {
        type: 'DOCU_MIND_LOAD',
        blob,
        url: fullUrl,
        format: format || 'pdf',
        filename: title,
      };

      iframeRef.current.contentWindow?.postMessage(msg, docuMindOrigin);
      toast.success(`Loaded "${title}" into editor!`, { id: 'documind-load' });
    } catch (error) {
      toast.error('Failed to load document into editor.', { id: 'documind-load' });
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleGenerateMergedPdf = async () => {
    try {
      setIsMerging(true);
      toast.loading('Compiling all PDFs, Photos & Court Forms into Master PDF...', { id: 'documind-merge' });

      const res = await customFetch(API.DOCUMENTS.GENERATE_MERGED_PDF, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ case_id: caseId }),
      });

      if (res.ok) {
        const data = await res.json();
        setMasterDoc(data);
        toast.success('Master Case Filing PDF generated successfully!', { id: 'documind-merge' });
        fetchCaseFiles();

        const targetUrl = data.file_url || data.document_file;
        if (targetUrl) {
          loadDocumentIntoEditor(targetUrl, data.document_title || 'Master Case Filing Pack', 'pdf');
        }
      } else {
        const err = await res.json();
        toast.error(err.detail || 'Failed to generate merged PDF', { id: 'documind-merge' });
      }
    } catch (err) {
      console.error('Error generating merged PDF:', err);
      toast.error('An error occurred while compiling documents.', { id: 'documind-merge' });
    } finally {
      setIsMerging(false);
    }
  };

  const handleIframeLoad = async () => {
    if (iframeRef.current) {
      try {
        if (initialDraftUrl) {
          loadDocumentIntoEditor(initialDraftUrl, 'Document Draft', initialDraftUrl.endsWith('.json') ? 'json' : 'pdf');
        } else {
          // Open directly on Home (Documents Explorer) and sync all case files & forms
          await fetchCaseFiles();
        }
      } catch (error) {
        console.error('Error in handleIframeLoad:', error);
      }
    }
  };

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow || event.origin !== docuMindOrigin) return;
      const { type, format, blob, filename } = event.data || {};

      const writeMessages = ['DOCU_MIND_SAVE_VERSION', 'DOCU_MIND_RESTORE_VERSION', 'DOCU_MIND_DELETE_VERSION',
        'DOCU_MIND_NAME_VERSION', 'DOCU_MIND_UPLOAD_EXCERPT_IMAGE', 'DOCU_MIND_RESTORE_CASE_DOCUMENT',
        'DOCU_MIND_PERMANENT_DELETE_CASE_DOCUMENT', 'DOCU_MIND_EXPORT', 'DOCU_MIND_CASE_SHARE_PUSH'];
      if (!canEditCaseDraft && writeMessages.includes(type)) return;

      if (type === 'DOCU_MIND_GET_FILING_MANIFEST') {
        const requestId = event.data?.requestId;
        if (typeof requestId !== 'string' || event.data?.caseId !== caseId) return;
        try {
          const result = await customFetch(API.DOCUMENTS.FILING_PACK_MANIFEST(caseId));
          postToIframe({ type: 'DOCU_MIND_FILING_MANIFEST_RESULT', requestId, ok: result.ok, data: result.ok ? await result.json() : null });
        } catch {
          postToIframe({ type: 'DOCU_MIND_FILING_MANIFEST_RESULT', requestId, ok: false });
        }
        return;
      }

      if (type === 'DOCU_MIND_CASE_ACTIVE_DOCUMENT') {
        const docId = typeof event.data?.documentId === 'string' ? event.data.documentId : '';
        activeCaseDocIdRef.current = docId;
        if (docId) {
          void startCaseShareSync(docId);
        } else {
          stopCaseShareSync();
        }
        return;
      }

      if (type === 'DOCU_MIND_CASE_SHARE_PUSH') {
        const { documentId, shareId, revision, signature, workspaceSnapshot, annotations } = event.data || {};
        if (typeof shareId !== 'string' || !shareId) return;
        const activeState = activeCaseShareStateRef.current;
        const targetRevision = Math.max(
          typeof revision === 'number' ? revision : 1,
          activeState?.shareId === shareId ? activeState.revision : 1
        );
        try {
          const updated = await getShareData<ShareDetail>(API.DOCUMENTS.ANNOTATION_SHARES.WORKSPACE(shareId), {
            method: 'PUT',
            body: JSON.stringify(sanitizeNullBytes({
              revision: targetRevision,
              workspace_snapshot: workspaceSnapshot && typeof workspaceSnapshot === 'object' ? workspaceSnapshot : {},
              annotations: Array.isArray(annotations) ? annotations : [],
            })),
          });
          if (activeCaseShareStateRef.current?.shareId === shareId) {
            activeCaseShareStateRef.current.markLocalRevision(updated.revision);
            activeCaseShareStateRef.current.channel?.postMessage({ type: 'changed', reviewId: shareId });
          } else if (typeof BroadcastChannel !== 'undefined') {
            const tmp = new BroadcastChannel(`antlegal:shared-draft:${shareId}`);
            tmp.postMessage({ type: 'changed', reviewId: shareId });
            tmp.close();
          }
          postToIframe({
            type: 'DOCU_MIND_CASE_SHARE_PUSH_RESULT',
            success: true,
            documentId,
            shareId,
            revision: updated.revision,
            signature,
            workspaceSnapshot: updated.workspace_snapshot,
          });
        } catch (err) {
          if (err instanceof ShareRequestError && err.status === 409) {
            try {
              const latest = await getShareData<ShareDetail>(API.DOCUMENTS.ANNOTATION_SHARES.DETAIL(shareId));
              if (activeCaseShareStateRef.current?.shareId === shareId) {
                activeCaseShareStateRef.current.markLocalRevision(latest.revision);
              }
              postToIframe({
                type: 'DOCU_MIND_CASE_SHARE_PUSH_RESULT',
                success: false,
                conflict: true,
                documentId,
                shareId,
                detail: latest,
              });
              return;
            } catch {
              // Fall through to generic failure below
            }
          }
          postToIframe({
            type: 'DOCU_MIND_CASE_SHARE_PUSH_RESULT',
            success: false,
            documentId,
            shareId,
            error: err instanceof Error ? err.message : 'Could not sync changes.',
          });
        }
        return;
      }

      if (type === 'DOCU_MIND_SHARE_ANNOTATIONS' && canShareAnnotations) {
        const { documentId, title, sourceDigest, annotations, workspaceSnapshot } = event.data;
        if (typeof documentId === 'string' && typeof title === 'string'
          && typeof sourceDigest === 'string' && Array.isArray(annotations)) {
          setShareSource({
            documentId,
            title,
            sourceDigest,
            annotations,
            workspaceSnapshot: workspaceSnapshot && typeof workspaceSnapshot === 'object' ? workspaceSnapshot : undefined,
          });
        }
        return;
      }

      if (type === 'DOCU_MIND_READY') {
        setIframeReady(true);
        if (!hasAutoLoadedRef.current) {
          hasAutoLoadedRef.current = true;
          handleIframeLoad();
        } else {
          fetchCaseFiles();
        }
      }

      if (type === 'DOCU_MIND_TOGGLE_FULLSCREEN') {
        toggleFullscreen();
      }

      if (type === 'DOCU_MIND_GET_VERSIONS') {
        try {
          const docId = event.data?.documentId;
          const url = API.DOCUMENTS.DRAFT_VERSIONS.BY_CASE(caseId, docId);
          const list = await fetchAllPages(url);
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSIONS_LIST',
              versions: list
            }, '*');
        } catch (err) {
          iframeRef.current?.contentWindow?.postMessage({ type: 'DOCU_MIND_VERSIONS_LIST', versions: [], error: 'Could not load saved history. Please retry.' }, docuMindOrigin);
        }
      }

      if (type === 'DOCU_MIND_GET_DELETED_DOCUMENTS') {
        try {
          const res = await customFetch(API.DOCUMENTS.BY_CASE(caseId, 'deleted'));
          if (res.ok) {
            const list = await res.json();
            const docs = Array.isArray(list) ? list : list.results || [];
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_DELETED_DOCUMENTS_LIST',
              documents: docs
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_GET_DELETED_DOCUMENTS:', err);
        }
      }

      if (type === 'DOCU_MIND_RESTORE_CASE_DOCUMENT' && event.data?.documentId) {
        const rawId = event.data.documentId;
        const cleanId = String(rawId).replace(/^doc-case-/, '');
        try {
          const res = await customFetch(API.DOCUMENTS.RESTORE(cleanId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.success(`Restored "${data.document_title || 'document'}" back to Case Files!`, { id: 'documind-restore-doc' });
            
            const restoreDetail = {
              caseId,
              oldManifest: data.old_manifest || [],
              newManifest: data.new_manifest || [],
              pageMapping: data.page_mapping || {},
              pageMappingId: data.page_mapping_id || null,
              masterUrl: data.master_url,
              updatedAt: data.updated_at,
              timestamp: Date.now()
            };

            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_CASE_DOCUMENT_RESTORED',
              success: true,
              documentId: cleanId,
              document: data,
              ...restoreDetail
            }, '*');

            // Dispatch global events to refresh Case Files and recompile Master Pack
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: restoreDetail }));
              window.dispatchEvent(new CustomEvent('documind:personalized-templates-updated', { detail: { caseId, timestamp: Date.now() } }));
            }
            fetchCaseFiles();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.detail || 'Failed to restore document', { id: 'documind-restore-doc' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_CASE_DOCUMENT_RESTORED',
              success: false,
              documentId: cleanId,
              error: err.detail
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_RESTORE_CASE_DOCUMENT:', err);
          toast.error('Network error restoring document', { id: 'documind-restore-doc' });
          iframeRef.current?.contentWindow?.postMessage({
            type: 'DOCU_MIND_CASE_DOCUMENT_RESTORED',
            success: false,
            documentId: cleanId,
            error: 'Network error'
          }, '*');
        }
      }

      if (type === 'DOCU_MIND_PERMANENT_DELETE_CASE_DOCUMENT' && event.data?.documentId) {
        const rawId = event.data.documentId;
        const cleanId = String(rawId).replace(/^(?:doc-case-|deleted-)/, '');
        try {
          const res = await customFetch(API.DOCUMENTS.PERMANENT_DELETE(cleanId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            toast.success(`Permanently deleted "${data.document_title || 'document'}"`, { id: 'documind-perm-delete-doc' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_CASE_DOCUMENT_PERMANENTLY_DELETED',
              success: true,
              documentId: cleanId,
              document: data
            }, '*');

            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
              window.dispatchEvent(new CustomEvent('documind:personalized-templates-updated', { detail: { caseId, timestamp: Date.now() } }));
            }
            fetchCaseFiles();
          } else {
            const err = await res.json().catch(() => ({}));
            toast.error(err.detail || 'Failed to permanently delete document', { id: 'documind-perm-delete-doc' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_CASE_DOCUMENT_PERMANENTLY_DELETED',
              success: false,
              documentId: cleanId,
              error: err.detail
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_PERMANENT_DELETE_CASE_DOCUMENT:', err);
          toast.error('Network error deleting document', { id: 'documind-perm-delete-doc' });
          iframeRef.current?.contentWindow?.postMessage({
            type: 'DOCU_MIND_CASE_DOCUMENT_PERMANENTLY_DELETED',
            success: false,
            documentId: cleanId,
            error: 'Network error'
          }, '*');
        }
      }

      if (type === 'DOCU_MIND_SAVE_VERSION' && event.data?.payload) {
        try {
          const cleanPayload = sanitizeNullBytes(event.data.payload);
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.CREATE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(cleanPayload)
          });
          if (res.ok) {
            const saved = await res.json();
            toast.success(`Saved milestone "${cleanPayload.version_name}"!`, { id: 'documind-version-save' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_SAVED',
              success: true,
              version: saved
            }, '*');
          } else {
            const err = await res.json();
            toast.error(`Failed to save milestone: ${err.detail || 'Error'}`, { id: 'documind-version-save' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_SAVED',
              success: false,
              error: err
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_SAVE_VERSION:', err);
          toast.error('Network error saving milestone', { id: 'documind-version-save' });
        }
      }

      if (type === 'DOCU_MIND_UPLOAD_EXCERPT_IMAGE' && event.data?.payload) {
        try {
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.UPLOAD_EXCERPT_IMAGE, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(event.data.payload)
          });
          if (res.ok) {
            const data = await res.json();
            if (data?.image_url) {
              iframeRef.current?.contentWindow?.postMessage({
                type: 'DOCU_MIND_EXCERPT_IMAGE_UPLOADED',
                originalUrl: event.data.payload.data_url,
                cdnUrl: data.image_url
              }, '*');
            }
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_UPLOAD_EXCERPT_IMAGE:', err);
        }
      }

      if (type === 'DOCU_MIND_RESTORE_VERSION' && event.data?.versionId) {
        try {
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.RESTORE(event.data.versionId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
          });
          if (res.ok) {
            const data = await res.json();
            toast.success(`Restored to Version ${data.restored_version?.version_number || ''}!`, { id: 'documind-version-restore' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_RESTORED',
              success: true,
              data
            }, '*');
          } else {
            toast.error('Failed to restore version', { id: 'documind-version-restore' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_RESTORED',
              success: false
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_RESTORE_VERSION:', err);
        }
      }

      if (type === 'DOCU_MIND_GET_VERSION_DETAIL' && event.data?.versionId) {
        try {
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.DETAIL(event.data.versionId));
          if (res.ok) {
            const data = await res.json();
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_DETAIL',
              success: true,
              version: data
            }, '*');
          } else {
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_DETAIL',
              success: false,
              versionId: event.data.versionId
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_GET_VERSION_DETAIL:', err);
        }
      }

      if (type === 'DOCU_MIND_DELETE_VERSION' && event.data?.versionId) {
        try {
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.DELETE(event.data.versionId), {
            method: 'DELETE'
          });
          if (res.ok || res.status === 204) {
            toast.success('Version deleted successfully!', { id: 'documind-version-delete' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_DELETED',
              success: true,
              versionId: event.data.versionId
            }, '*');
          } else {
            toast.error('Failed to delete version', { id: 'documind-version-delete' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_DELETED',
              success: false,
              versionId: event.data.versionId
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_DELETE_VERSION:', err);
        }
      }

      if (type === 'DOCU_MIND_NAME_VERSION' && event.data?.versionId) {
        try {
          const res = await customFetch(API.DOCUMENTS.DRAFT_VERSIONS.NAME_VERSION(event.data.versionId), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ version_name: event.data.versionName })
          });
          if (res.ok) {
            const updated = await res.json();
            toast.success('Version renamed successfully!', { id: 'documind-version-name' });
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_VERSION_NAMED',
              success: true,
              version: updated
            }, '*');
          }
        } catch (err) {
          console.error('Error in DOCU_MIND_NAME_VERSION:', err);
        }
      }

      // Handled directly via client-side download/print in DocuMind editor
      if (type === 'DOCU_MIND_EXPORT' && blob) {
        // Direct exports are client-side only
      }

      // Handle byte fetching requests from DocuMind iframe to bypass CORS
      if (type === 'DOCU_MIND_FETCH_FILE_BYTES' && event.data?.url) {
        const { requestId, url } = event.data;
        try {
          let fetchUrl = url;
          if (fetchUrl.startsWith('/')) {
            fetchUrl = `${window.location.origin}${fetchUrl}`;
          } else if (typeof window !== 'undefined' && window.location.protocol === 'https:' && fetchUrl.startsWith('http:')) {
            fetchUrl = fetchUrl.replace(/^http:/, 'https:');
          }
          const fileOrigin = new URL(fetchUrl, window.location.origin);
          const backendOrigin = new URL(process.env.NEXT_PUBLIC_API_BASE_URL || window.location.origin, window.location.origin).origin;
          const resp = fileOrigin.origin === backendOrigin && fileOrigin.pathname.startsWith('/api/')
            ? await customFetch(fileOrigin.pathname + fileOrigin.search)
            : await fetch(fetchUrl);
          if (resp.ok) {
            const blob = await resp.blob();
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_FILE_BYTES_RESPONSE',
              requestId,
              success: true,
              blob,
            }, '*');
          } else {
            iframeRef.current?.contentWindow?.postMessage({
              type: 'DOCU_MIND_FILE_BYTES_RESPONSE',
              requestId,
              success: false,
              error: `HTTP ${resp.status}`,
            }, '*');
          }
        } catch (e: any) {
          console.error('Error fetching file bytes for DocuMind iframe:', e);
          iframeRef.current?.contentWindow?.postMessage({
            type: 'DOCU_MIND_FILE_BYTES_RESPONSE',
            requestId,
            success: false,
            error: e?.message || 'Fetch failed',
          }, '*');
        }
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [caseId, toggleFullscreen, fetchCaseFiles, canShareAnnotations, canEditCaseDraft, docuMindOrigin, startCaseShareSync, stopCaseShareSync, postToIframe]);



  return (
    <div
      ref={containerRef}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[99999] w-screen h-screen bg-advocate-sidebar overflow-hidden shadow-2xl flex flex-col'
          : draftingPanel
      }
      style={isFullscreen ? { height: '100vh', width: '100vw' } : { height: fillWorkspace ? caseDraftingHeight : '880px' }}
    >
      {shareSource && canShareAnnotations && (
        <AnnotationShareDialog
          caseId={caseId}
          source={shareSource}
          onClose={() => setShareSource(undefined)}
          onShareUpdated={(updated) => {
            const docId = activeCaseDocIdRef.current || shareSource.documentId || updated.document_identifier || '';
            if (docId) {
              activeCaseDocIdRef.current = docId;
              void startCaseShareSync(docId, updated);
            }
          }}
        />
      )}
      <DraftingHeader>
        {/* Right Header Controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={fetchCaseFiles}
            className="p-2 rounded-xl bg-advocate-sidebar-card hover:bg-advocate-sidebar-active text-advocate-sidebar-muted border border-advocate-sidebar-line transition-colors"
            title="Refresh case file list"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-advocate-sidebar-card hover:bg-advocate-sidebar-active text-advocate-sidebar-text text-xs font-semibold border border-advocate-sidebar-line transition-all active:scale-[0.98]"
            title={isFullscreen ? 'Exit Full Screen (Esc)' : 'Expand Editor to Full Screen'}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5 text-advocate-sidebar-muted" /> : <Maximize2 className="w-3.5 h-3.5 text-advocate-sidebar-muted" />}
            <span>{isFullscreen ? 'Exit Full Screen' : 'Full Screen'}</span>
          </button>
        </div>
      </DraftingHeader>

      {/* Saving / Merging Loading Overlay */}
      {(isSaving || isLoading || isMerging) && (
        <div className="absolute inset-0 bg-[#130310]/70 backdrop-blur-md z-50 flex items-center justify-center animate-in fade-in duration-200">
          <div className="flex flex-col items-center gap-4 bg-[#1c0517]/90 border border-[#3b0e31] p-6 rounded-2xl shadow-2xl max-w-sm text-center">
            <div className="relative flex items-center justify-center">
              <div className="w-12 h-12 border-4 border-[#86198f] border-t-transparent rounded-full animate-spin"></div>
              <Sparkles className="w-5 h-5 text-amber-300 absolute" />
            </div>
            <div>
              <p className="text-sm font-bold text-pink-100">
                {isMerging
                  ? 'Compiling Master Filing Pack PDF...'
                  : isSaving
                    ? 'Syncing to Case Database...'
                    : 'Loading Document into Editor...'}
              </p>
              <p className="text-xs text-pink-300/70 mt-1 font-medium">
                {isMerging
                  ? 'Rendering template designs, converting images & assembling pages...'
                  : 'Preparing workspace canvas...'}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Main DocuMind Editor Iframe */}
      {caseAccess ? <iframe
        key={`${caseId}-${caseAccess}`}
        ref={iframeRef}
        onLoad={handleIframeLoad}
        src={iframeSrc}
        className="w-full flex-1 border-0 bg-white"
        title="Docu Mind Editor"
        sandbox="allow-scripts allow-same-origin allow-downloads allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals"
      /> : <div className="flex flex-1 items-center justify-center bg-white p-6 text-sm text-slate-600">{caseAccess === null ? "You no longer have access to this drafting workspace." : "Checking drafting permissions…"}</div>}
    </div>
  );
}
