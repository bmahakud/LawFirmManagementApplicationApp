'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import AnnotationShareDialog from './AnnotationShareDialog';
import { resolveDocuMindUrl } from '@/lib/documind-url';
import { API } from '@/lib/api';
import { draftNotificationsChanged, getShareData, openSharedDraftLink, shareRequest, ShareRequestError, type ShareDetail } from '@/lib/annotation-shares';

const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export default function SharedDraftFrame({ reviewId, ownerCaseId }: { reviewId: string; ownerCaseId?: string }) {
  const router = useRouter();
  const [src, setSrc] = useState('');
  const [manage, setManage] = useState(false);
  const [renderingPdf, setRenderingPdf] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [retryEpoch, setRetryEpoch] = useState(0);
  const [pdfLoad, setPdfLoad] = useState<{
    active: boolean;
    percent: number | null;
    loadedBytes: number;
    totalBytes: number | null;
  }>({ active: true, percent: 0, loadedBytes: 0, totalBytes: null });
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    setPdfLoad({ active: true, percent: null, loadedBytes: 0, totalBytes: null });
    setRenderingPdf(false);
    setLoadError('');
    const deadline = window.setTimeout(() => {
      controller.abort();
      setPdfLoad(current => ({ ...current, active: false }));
      setLoadError('The draft is taking too long to load. Check your connection and retry.');
    }, 180000);
    const endpoint = new URL(resolveDocuMindUrl());
    const origin = endpoint.origin;
    endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}/shared/${encodeURIComponent(reviewId)}`;
    endpoint.search = new URLSearchParams({ parentOrigin: window.location.origin }).toString();
    const shares = API.DOCUMENTS.ANNOTATION_SHARES;
    const init = { signal: controller.signal };
    let caseVerified = false;
    const acceptDetail = (detail: ShareDetail) => {
      if (controller.signal.aborted) return false;
      const isOwned = detail.access === 'manage';
      if (ownerCaseId) {
        caseVerified = detail.case_id === ownerCaseId;
        if (!caseVerified) throw new ShareRequestError(404, 'This draft is unavailable in this case.');
      } else if (isOwned && detail.case_id) {
        router.replace(openSharedDraftLink(detail));
        return false;
      }
      return true;
    };
    const channel = typeof BroadcastChannel !== 'undefined'
      ? new BroadcastChannel(`antlegal:shared-draft:${reviewId}`)
      : null;
    const notifyTabs = () => {
      channel?.postMessage({ type: 'changed', reviewId });
    };

    const receive = async (event: MessageEvent) => {
      if (event.origin !== origin || event.source !== frame.current?.contentWindow) return;
      const message = event.data;
      if (message?.type === 'DOCU_MIND_SHARED_READY' || message?.type === 'DOCU_MIND_SHARED_LOAD_ERROR') {
        window.clearTimeout(deadline);
        setPdfLoad(current => ({ ...current, active: false }));
        setRenderingPdf(false);
        setLoadError(message.type === 'DOCU_MIND_SHARED_LOAD_ERROR' ? 'The draft could not be loaded. Please retry.' : '');
        return;
      }
      if (message?.type !== 'DOCU_MIND_SHARED_REQUEST' || typeof message.requestId !== 'string') return;
      const reply = (response: object, transfers: Transferable[] = []) => {
        if (!controller.signal.aborted) frame.current?.contentWindow?.postMessage({
          type: 'DOCU_MIND_SHARED_RESULT', requestId: message.requestId, ...response,
        }, origin, transfers);
      };
      try {
        if (ownerCaseId && !caseVerified && !['detail', 'sync'].includes(message.action)) {
          // A remounted bridge may receive a history/save request after an
          // unchanged sync response. Revalidate the binding rather than denying
          // a legitimate owner until the iframe is reloaded.
          const detail = await getShareData<ShareDetail>(shares.DETAIL(reviewId), init);
          if (!acceptDetail(detail)) return;
        }
        switch (message.action) {
          case 'detail': {
            const detail = await getShareData<ShareDetail>(shares.DETAIL(reviewId), init);
            if (!acceptDetail(detail)) return;
            reply({ result: detail });
            if (detail.unread) {
              void shareRequest(shares.SEEN(reviewId), { ...init, method: 'POST' }).then(() => {
                window.dispatchEvent(new Event(draftNotificationsChanged));
              }).catch(() => {});
            }
            break;
          }
          case 'sync': {
            const params = new URLSearchParams();
            if (message.data && typeof message.data === 'object') {
              const payload = message.data as Record<string, unknown>;
              for (const key of ['revision', 'access', 'comment_count', 'last_comment_id']) {
                if (payload[key] !== undefined && payload[key] !== null) {
                  params.set(key, String(payload[key]));
                }
              }
            }
            const syncResult = await getShareData<{ changed: boolean; detail?: ShareDetail }>(
              shares.SYNC(reviewId, params.toString()),
              init,
            );
            if (syncResult.detail && !acceptDetail(syncResult.detail)) return;
            reply({ result: syncResult });
            if (syncResult.changed && syncResult.detail?.unread) {
              void shareRequest(shares.SEEN(reviewId), { ...init, method: 'POST' }).then(() => {
                window.dispatchEvent(new Event(draftNotificationsChanged));
              }).catch(() => {});
            }
            break;
          }
          case 'pdf': {
            if (!controller.signal.aborted) {
              setPdfLoad({ active: true, percent: 0, loadedBytes: 0, totalBytes: null });
            }
            try {
              const pdf = await shareRequest(shares.PDF(reviewId), init);
              const contentLengthHeader = pdf.headers.get('content-length');
              const parsedTotal = contentLengthHeader ? parseInt(contentLengthHeader, 10) : NaN;
              const total = Number.isFinite(parsedTotal) && parsedTotal > 0 ? parsedTotal : null;
              if (!controller.signal.aborted) {
                setPdfLoad({ active: true, percent: total ? 0 : null, loadedBytes: 0, totalBytes: total });
              }

              let bytes: ArrayBuffer;
              if (pdf.body) {
                const reader = pdf.body.getReader();
                const chunks: Uint8Array[] = [];
                let received = 0;
                let lastUpdate = 0;

                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;
                  if (value) {
                    chunks.push(value);
                    received += value.byteLength;
                    const now = performance.now();
                    if (!controller.signal.aborted && (now - lastUpdate > 60 || (total && received >= total))) {
                      lastUpdate = now;
                      setPdfLoad({
                        active: true,
                        percent: total ? Math.min(100, Math.round((received / total) * 100)) : null,
                        loadedBytes: received,
                        totalBytes: total,
                      });
                    }
                  }
                }

                const merged = new Uint8Array(received);
                let offset = 0;
                for (const chunk of chunks) {
                  merged.set(chunk, offset);
                  offset += chunk.byteLength;
                }
                bytes = merged.buffer;
              } else {
                bytes = await pdf.arrayBuffer();
              }

              if (!controller.signal.aborted) {
                setRenderingPdf(true);
                setPdfLoad({ active: true, percent: null, loadedBytes: bytes.byteLength, totalBytes: bytes.byteLength });
              }
              reply({ result: bytes }, [bytes]);
            } catch (err) {
              if (!controller.signal.aborted) {
                setPdfLoad({ active: false, percent: 0, loadedBytes: 0, totalBytes: null });
              }
              throw err;
            }
            break;
          }
          case 'excerptUrl':
            reply({ result: await getShareData(shares.EXCERPT_URL(reviewId), { ...init, method: 'POST', body: JSON.stringify({ image_url: message.data?.image_url }) }) });
            break;
          case 'comments':
            reply({ result: await getShareData(shares.COMMENTS(reviewId), init) });
            break;
          case 'postComment': {
            const result = await getShareData(shares.COMMENTS(reviewId), { ...init, method: 'POST', body: JSON.stringify(message.data) });
            notifyTabs();
            reply({ result });
            break;
          }
          case 'removeComment':
            if (!uuid.test(String(message.data?.id))) throw new ShareRequestError(400, 'Invalid comment.');
            await shareRequest(shares.REMOVE_COMMENT(reviewId, String(message.data.id)), { ...init, method: 'DELETE' });
            notifyTabs();
            reply({ result: null });
            break;
          case 'saveAnnotations': {
            const result = await getShareData(shares.ANNOTATIONS(reviewId), { ...init, method: 'PUT', body: JSON.stringify(message.data) });
            notifyTabs();
            reply({ result });
            break;
          }
          case 'saveWorkspace': {
            const result = await getShareData(shares.WORKSPACE(reviewId), { ...init, method: 'PUT', body: JSON.stringify(message.data) });
            notifyTabs();
            reply({ result });
            break;
          }
          case 'versions': {
            const before = message.data?.before;
            if (before !== undefined && (!Number.isInteger(before) || before < 1)) throw new ShareRequestError(400, 'Invalid history cursor.');
            reply({ result: await getShareData(shares.VERSIONS(reviewId, before, message.data?.named === true), init) });
            break;
          }
          case 'versionDetail':
          case 'nameVersion':
          case 'restoreVersion': {
            const id = String(message.data?.version_id || '');
            if (!uuid.test(id)) throw new ShareRequestError(400, 'Invalid version.');
            const { version_id: unused, ...body } = message.data;
            void unused;
            const url = message.action === 'versionDetail' ? shares.VERSION(reviewId, id)
              : message.action === 'nameVersion' ? shares.NAME_VERSION(reviewId, id) : shares.RESTORE_VERSION(reviewId, id);
            const result = await getShareData(url, { ...init, ...(message.action === 'versionDetail' ? {} : { method: 'POST', body: JSON.stringify(body) }) });
            if (message.action !== 'versionDetail') notifyTabs();
            reply({ result });
            break;
          }
          case 'manage': {
            const detail = await getShareData<ShareDetail>(shares.DETAIL(reviewId), init);
            if (detail.access !== 'manage') throw new ShareRequestError(403, 'Only the owner can change access.');
            if (!controller.signal.aborted) setManage(true);
            reply({ result: null });
            break;
          }
          default:
            throw new ShareRequestError(400, 'This DocuMind action is unavailable.');
        }
      } catch (cause) {
        reply({
          error: cause instanceof Error ? cause.message : 'Could not open the shared draft.',
          status: cause instanceof ShareRequestError ? cause.status : 500,
        });
      }
    };

    const refresh = () => {
      if (!document.hidden) frame.current?.contentWindow?.postMessage({ type: 'DOCU_MIND_SHARED_REFRESH' }, origin);
    };
    const onChannel = (event: MessageEvent) => {
      if (event.data?.type === 'changed') refresh();
    };
    channel?.addEventListener('message', onChannel);
    window.addEventListener('message', receive);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    setSrc(endpoint.href);
    return () => {
      window.clearTimeout(deadline);
      controller.abort();
      channel?.removeEventListener('message', onChannel);
      channel?.close();
      window.removeEventListener('message', receive);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reviewId, ownerCaseId, router, retryEpoch]);

  const formatMb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <>
      <div className="relative flex min-h-0 w-full flex-1 flex-col">
        {src ? (
          <iframe
            key={retryEpoch}
            ref={frame}
            src={src}
            title="DocuMind shared draft"
            className={`min-h-0 w-full flex-1 bg-white ${ownerCaseId ? '' : 'rounded-xl border border-gray-200'}`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-downloads allow-modals"
            allowFullScreen
          />
        ) : <p className="p-4 text-sm" role="status">Opening DocuMind…</p>}

        {loadError && <div role="alert" className="absolute inset-x-4 top-4 z-30 rounded-xl border border-red-200 bg-white p-4 text-sm">
          {loadError} <button type="button" onClick={() => setRetryEpoch(value => value + 1)}>Retry draft</button>
        </div>}
        {pdfLoad.active && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/85 p-6 backdrop-blur-[2px]">
            <div className="w-full max-w-sm rounded-2xl border border-advocate-brand-border/80 bg-white p-6 shadow-lg">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-gray-900">Loading LiquidText draft…</p>
                  <p className="mt-0.5 text-xs text-gray-500">
                    {renderingPdf ? 'PDF downloaded. Preparing pages and workspace…' : pdfLoad.totalBytes
                      ? `${formatMb(pdfLoad.loadedBytes)} of ${formatMb(pdfLoad.totalBytes)}`
                      : pdfLoad.loadedBytes > 0
                        ? `Downloaded ${formatMb(pdfLoad.loadedBytes)}…`
                        : 'Preparing document…'}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-bold tabular-nums text-advocate-brand">
                  {pdfLoad.percent !== null ? `${pdfLoad.percent}%` : '…'}
                </span>
              </div>
              <div
                className="mt-4 h-2.5 w-full overflow-hidden rounded-full bg-advocate-brand-surface"
                role="progressbar"
                aria-label="Loading LiquidText draft"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={pdfLoad.percent !== null ? pdfLoad.percent : undefined}
              >
                {pdfLoad.percent !== null ? (
                  <div
                    className="h-full rounded-full bg-advocate-brand transition-[width] duration-150 ease-out"
                    style={{ width: `${Math.max(4, pdfLoad.percent)}%` }}
                  />
                ) : (
                  <div className="h-full w-2/5 rounded-full bg-advocate-brand animate-pulse" />
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {manage && <AnnotationShareDialog manageId={reviewId} onClose={() => {
        setManage(false);
        frame.current?.contentWindow?.postMessage({ type: 'DOCU_MIND_SHARED_REFRESH' }, new URL(resolveDocuMindUrl()).origin);
      }} />}
    </>
  );
}
