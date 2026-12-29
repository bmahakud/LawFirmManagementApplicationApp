/** Same-origin browser storage for the current authenticated session's PDFs. */
const DB_NAME = 'antlegal-document-session';
const STORE = 'documents';
const MAX_BYTES = 128 * 1024 * 1024;
const MAX_FILES = 64;
type StoredDocument = { id: string; session: string; blob: Blob; touched: number };
let database: Promise<IDBDatabase | null> | undefined;
let operations: Promise<unknown> = Promise.resolve();

function openDatabase() {
  if (!database) database = new Promise<IDBDatabase | null>(resolve => {
    if (typeof indexedDB === 'undefined') { resolve(null); return; }
    try {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      request.onerror = () => { database = undefined; resolve(null); };
      request.onblocked = () => { database = undefined; resolve(null); };
      request.onsuccess = () => {
        request.result.onversionchange = () => { request.result.close(); database = undefined; };
        resolve(request.result);
      };
    } catch { database = undefined; resolve(null); }
  });
  return database;
}
function serialize<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  const result = operations.then(work).catch(() => fallback);
  operations = result;
  return result;
}
export async function documentStorageIdentity(identity: string, key: string) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  const digest = async (value: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), byte => byte.toString(16).padStart(2, '0')).join('');
  // No authentication token, private URL, user name or file title is stored as a key.
  const session = await digest(identity);
  return { session, id: await digest(`${session}\n${key}`) };
}
export function readStoredDocument(scope: { session: string; id: string }, stillAuthorized: () => boolean) {
  return serialize<Blob | undefined>(async () => {
    const db = await openDatabase();
    if (!db || !stillAuthorized()) return undefined;
    return new Promise(resolve => {
      let blob: Blob | undefined;
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
      // Old login/firm sessions cannot be reopened, and their bytes are removed.
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const row = cursor.result;
        if (!row) return;
        const value = row.value as StoredDocument;
        if (value.session !== scope.session) row.delete();
        else if (value.id === scope.id && value.blob instanceof Blob) {
          blob = value.blob;
          row.update({ ...value, touched: Date.now() });
        }
        row.continue();
      };
      tx.oncomplete = () => resolve(stillAuthorized() ? blob : undefined);
      tx.onerror = tx.onabort = () => resolve(undefined);
    });
  }, undefined);
}
export function storeDocument(scope: { session: string; id: string }, blob: Blob, stillAuthorized: () => boolean) {
  return serialize(async () => {
    const db = await openDatabase();
    if (!db || blob.size > MAX_BYTES || !stillAuthorized()) return;
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE, 'readwrite'), store = tx.objectStore(STORE);
      store.put({ ...scope, blob, touched: Date.now() } satisfies StoredDocument);
      const rows = store.getAll();
      rows.onsuccess = () => {
        if (!stillAuthorized()) { tx.abort(); return; }
        const current: StoredDocument[] = [];
        for (const row of rows.result as StoredDocument[]) {
          if (row.session !== scope.session) store.delete(row.id);
          else current.push(row);
        }
        current.sort((a, b) => a.touched - b.touched);
        let bytes = current.reduce((sum, row) => sum + row.blob.size, 0), count = current.length;
        for (const row of current) {
          if (bytes <= MAX_BYTES && count <= MAX_FILES) break;
          store.delete(row.id); bytes -= row.blob.size; count--;
        }
      };
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
  }, undefined);
}
export function clearStoredDocuments() {
  return serialize(async () => {
    const db = await openDatabase();
    if (!db) return;
    await new Promise<void>(resolve => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).clear();
      tx.oncomplete = tx.onerror = tx.onabort = () => resolve();
    });
  }, undefined);
}
