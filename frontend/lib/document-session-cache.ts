/** Private authenticated PDF cache: memory plus session-scoped IndexedDB. */
import { clearStoredDocuments, documentStorageIdentity, readStoredDocument, storeDocument } from './document-cache-storage';
export type DocumentProgress = { loaded: number; total: number | null };
type Loader = (signal: AbortSignal, progress: (value: DocumentProgress) => void) => Promise<Blob>;
type Entry = { blob?: Blob; promise: Promise<Blob>; controller: AbortController; progress?: DocumentProgress; listeners: Set<(value: DocumentProgress) => void> };

export class DocumentSessionCache {
  private entries = new Map<string, Entry>();
  private identity: string | null = null;
  private generation = 0;
  private bytes = 0;
  constructor(private readIdentity: () => string | null, private maxBytes = 128 * 1024 * 1024, private onClear = () => {}) {}

  clear() {
    this.generation++;
    for (const entry of this.entries.values()) entry.controller.abort();
    this.entries.clear(); this.bytes = 0; this.identity = null; this.onClear();
  }
  private session() {
    const identity = this.readIdentity();
    if (identity !== this.identity) { this.clear(); this.identity = identity; }
    return identity;
  }
  peek(key: string) {
    if (!this.session()) return undefined;
    const entry = this.entries.get(key);
    if (entry?.blob) { this.entries.delete(key); this.entries.set(key, entry); }
    return entry?.blob;
  }
  async load(key: string, loader: Loader, onProgress?: (value: DocumentProgress) => void) {
    const identity = this.session();
    if (!identity) return loader(new AbortController().signal, onProgress ?? (() => {}));
    let entry = this.entries.get(key);
    if (!entry) {
      const controller = new AbortController(), generation = this.generation;
      entry = { controller, listeners: new Set(), promise: undefined as unknown as Promise<Blob> };
      const current = entry;
      this.entries.set(key, current);
      current.promise = Promise.resolve().then(() => loader(controller.signal, progress => {
        current.progress = progress;
        for (const listener of current.listeners) listener(progress);
      })).then(blob => {
        if (controller.signal.aborted || generation !== this.generation || identity !== this.readIdentity()) throw new DOMException('Document session ended', 'AbortError');
        if (blob.size > this.maxBytes) { this.entries.delete(key); return blob; }
        current.blob = blob; this.bytes += blob.size;
        this.entries.delete(key); this.entries.set(key, current);
        for (const [oldKey, old] of this.entries) {
          if (this.bytes <= this.maxBytes) break;
          if (old.blob) { this.entries.delete(oldKey); this.bytes -= old.blob.size; }
        }
        return blob;
      }).catch(error => {
        if (this.entries.get(key) === current) this.entries.delete(key);
        throw error;
      });
    }
    if (entry.blob) { this.entries.delete(key); this.entries.set(key, entry); }
    if (onProgress) { entry.listeners.add(onProgress); if (entry.progress) onProgress(entry.progress); }
    try { return await entry.promise; } finally { if (onProgress) entry.listeners.delete(onProgress); }
  }
}

/** Ignore expiring transport signatures only when authoritative revision metadata exists. */
export function documentCacheKey(url: string, revision?: string | number | null, caseId?: string) {
  const parsed = new URL(url, typeof window === 'undefined' ? 'http://local.invalid' : window.location.origin);
  parsed.hash = '';
  if (revision !== undefined && revision !== null && revision !== '') {
    for (const name of [...parsed.searchParams.keys()]) {
      if (/^x-amz-/i.test(name) || ['AWSAccessKeyId', 'Signature', 'Expires'].includes(name)) parsed.searchParams.delete(name);
    }
  }
  parsed.searchParams.sort();
  return JSON.stringify([caseId ?? '', revision ?? '', parsed.href]);
}

const objectUrls = new Set<string>();
function readIdentity() {
  if (typeof window === 'undefined') return null;
  try {
    const token = localStorage.getItem('auth_token'), user = JSON.parse(localStorage.getItem('user_details') || 'null');
    if (!token || !user?.id) return null;
    const id = (value: unknown) => value && typeof value === 'object' ? (value as { id?: string }).id : value;
    return JSON.stringify([token, user.id, user.user_type, id(user.firm), id(user.branch), id(user.assigned_branch), id(user.active_firm), id(user.active_branch)]);
  } catch { return null; }
}
let observedIdentity = readIdentity();
const cache = new DocumentSessionCache(readIdentity, 128 * 1024 * 1024, () => {
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
});
export function clearDocumentSessionCache() {
  cache.clear();
  void clearStoredDocuments();
  for (const url of objectUrls) URL.revokeObjectURL(url);
  objectUrls.clear();
}
export function createDocumentObjectUrl(blob: Blob) { const url = URL.createObjectURL(blob); objectUrls.add(url); return url; }
export function revokeDocumentObjectUrl(url: string) { URL.revokeObjectURL(url); objectUrls.delete(url); }
export function loadSessionDocument(url: string, revision: string | number | null | undefined, caseId: string | undefined, loader: Loader, onProgress?: (value: DocumentProgress) => void) {
  const key = documentCacheKey(url, revision, caseId), identity = readIdentity();
  observedIdentity = identity;
  return cache.load(key, async (signal, progress) => {
    const authorized = () => !signal.aborted && identity !== null && identity === readIdentity();
    // Versionless/unauthenticated files keep the conservative memory-only behavior.
    const scope = identity && revision !== undefined && revision !== null && revision !== ''
      ? await documentStorageIdentity(identity, key).catch(() => null) : null;
    if (scope && authorized()) {
      const cached = await readStoredDocument(scope, authorized);
      if (cached) { progress({ loaded: cached.size, total: cached.size }); return cached; }
    }
    if (signal.aborted) throw new DOMException('Document session ended', 'AbortError');
    const blob = await loader(signal, progress);
    if (scope && authorized()) await storeDocument(scope, blob, authorized);
    return blob;
  }, onProgress);
}
export function downloadCachedDocument(url: string, revision: string | number | null | undefined, caseId: string | undefined, filename: string) {
  const blob = cache.peek(documentCacheKey(url, revision, caseId));
  if (!blob) return false;
  const target = createDocumentObjectUrl(blob), link = document.createElement('a');
  link.href = target; link.download = /\.pdf$/i.test(filename) ? filename : `${filename}.pdf`;
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => revokeDocumentObjectUrl(target), 10000);
  return true;
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key !== null && event.key !== 'auth_token' && event.key !== 'user_details') return;
    const identity = readIdentity();
    if (event.key === null || identity !== observedIdentity) clearDocumentSessionCache();
    observedIdentity = identity;
  });
}
