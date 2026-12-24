import { API, API_BASE_URL } from './api';
import { customFetch } from './fetch';

/** Preserve API-relative assets when authenticated HTML is displayed in srcDoc. */
export function courtFormHtmlDocument(html: string, sourceUrl: string): string {
  const source = new URL(sourceUrl);
  if (!['http:', 'https:'].includes(source.protocol)) throw new Error('Invalid court form source.');
  const href = source.href.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const base = `<base href="${href}">`;
  return /<head\b[^>]*>/i.test(html)
    ? html.replace(/<head\b[^>]*>/i, head => head + base)
    : `<!doctype html><html><head>${base}</head><body>${html}</body></html>`;
}

export async function loadCourtFormHtml(id: string, parentOrigin: string, signal?: AbortSignal): Promise<string> {
  const endpoint = API.DOCUMENTS.FILLED_COURT_FORMS.DOCX_HTML(id);
  const response = await customFetch(endpoint, { signal, cache: 'no-store', headers: { Accept: 'text/html' } });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has expired. Sign in again to open this court form.');
    if (response.status === 403) throw new Error('You do not have permission to open this court form.');
    if (response.status === 404) throw new Error('This court form is unavailable or your access has changed.');
    throw new Error('The court form could not be loaded. Please try again.');
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('text/html')) {
    throw new Error('The server did not return a court form. Please try again.');
  }
  return courtFormHtmlDocument(await response.text(), new URL(API_BASE_URL + endpoint, parentOrigin).href);
}
