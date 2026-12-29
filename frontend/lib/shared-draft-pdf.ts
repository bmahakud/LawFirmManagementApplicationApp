import { API } from './api';
import { getShareData, shareRequest, ShareRequestError, type ShareDetail } from './annotation-shares';
import { clearDocumentSessionCache, loadSessionDocument, type DocumentProgress } from './document-session-cache';

/** Revalidate access before reusing private bytes; workspace saves do not change the PDF cache key. */
export async function loadSharedDraftPdf(reviewId: string, options: {
  signal?: AbortSignal;
  caseId?: string;
  onProgress?: (progress: DocumentProgress) => void;
  onDetail?: (detail: ShareDetail) => boolean;
} = {}) {
  const shares = API.DOCUMENTS.ANNOTATION_SHARES;
  try {
    const detail = await getShareData<ShareDetail>(shares.DETAIL(reviewId), { signal: options.signal });
    if (options.caseId && detail.case_id !== options.caseId) {
      throw new ShareRequestError(404, 'This draft is unavailable in this case.');
    }
    if (options.onDetail && !options.onDetail(detail)) throw new DOMException('Draft navigation changed', 'AbortError');
    const download = async (signal: AbortSignal, progress: (value: DocumentProgress) => void) => {
      const response = await shareRequest(shares.PDF(reviewId), { signal });
      const size = Number(response.headers.get('content-length'));
      const total = Number.isFinite(size) && size > 0 ? size : null;
      if (!response.body) {
        const blob = await response.blob();
        progress({ loaded: blob.size, total: blob.size });
        return blob;
      }
      const reader = response.body.getReader();
      const chunks: BlobPart[] = [];
      let loaded = 0;
      let lastUpdate = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.byteLength;
        const now = performance.now();
        if (now - lastUpdate > 60 || (total && loaded >= total)) {
          lastUpdate = now;
          progress({ loaded, total });
        }
      }
      const blob = new Blob(chunks, { type: 'application/pdf' });
      progress({ loaded: blob.size, total: blob.size });
      return blob;
    };
    // A server without reliable PDF revision metadata must never reuse stale bytes.
    const blob = detail.pdf_revision
      ? await loadSessionDocument(shares.PDF(reviewId), detail.pdf_revision, detail.case_id, download, options.onProgress)
      : await download(options.signal ?? new AbortController().signal, options.onProgress ?? (() => {}));
    if (options.signal?.aborted) throw new DOMException('Draft closed', 'AbortError');
    // Fresh transferable buffer: transferring must never detach cached document data.
    return await blob.arrayBuffer();
  } catch (error) {
    if (error instanceof ShareRequestError && [401, 403, 404].includes(error.status)) clearDocumentSessionCache();
    throw error;
  }
}
