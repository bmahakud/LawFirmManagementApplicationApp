import { customFetch } from './fetch';

/** Load every API page before computing directory totals or filtering locally. */
export async function fetchAllPages<T = any>(endpoint: string): Promise<T[]> {
  const records: T[] = [];
  const seen = new Set<string>();
  let next: string | null = endpoint;
  while (next) {
    // DRF may return absolute internal-host URLs. Keep requests on the configured API.
    const url = new URL(next, 'http://pagination.local');
    const path = `${url.pathname}${url.search}`;
    if (seen.has(path)) throw new Error('The API returned a repeated pagination link.');
    seen.add(path);
    const response = await customFetch(path);
    if (!response.ok) throw new Error('Could not load the complete directory. Please retry.');
    const data = await response.json();
    if (Array.isArray(data)) return [...records, ...data];
    if (!Array.isArray(data.results)) throw new Error('Invalid directory response.');
    records.push(...data.results);
    next = data.next || null;
  }
  return records;
}
