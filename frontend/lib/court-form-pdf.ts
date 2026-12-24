import { API } from './api';
import { customFetch } from './fetch';

/** Fetch protected PDFs before handing a local URL to PDF.js/print/download. */
export async function loadCourtFormPdf(id: string, revision: string, signal?: AbortSignal): Promise<Blob> {
  const response = await customFetch(API.DOCUMENTS.FILLED_COURT_FORMS.PDF(id, revision), {
    // DRF negotiates a renderer before this action returns its raw PDF response.
    // Permit its JSON renderer (including authentication/error responses).
    signal, cache: 'no-store', headers: { Accept: '*/*' }
  });
  if (!response.ok) {
    if (response.status === 401) throw new Error('Your session has expired. Sign in again to view this court form.');
    if (response.status === 403) throw new Error('You do not have permission to view this court form.');
    if (response.status === 404) throw new Error('This court form is unavailable or your access has changed.');
    throw new Error('The court form PDF could not be loaded. Please try again.');
  }
  if (!response.headers.get('content-type')?.toLowerCase().includes('application/pdf')) {
    throw new Error('The server did not return a PDF. Please try again.');
  }
  return response.blob();
}
