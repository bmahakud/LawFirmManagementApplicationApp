'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw } from 'lucide-react';
import { TablePageSize, TablePagination } from '@/components/platform/ui';
import { API } from '@/lib/api';
import { customFetch } from '@/lib/fetch';

const roles = {
  admin: 'Admin',
  advocate: 'Advocate',
  paralegal: 'Paralegal',
  client: 'Client',
};

const areas = {
  account: 'Account & access',
  cases: 'Cases',
  documents: 'Documents',
  clients: 'Clients & leads',
  calendar: 'Calendar',
  billing: 'Billing',
  firm: 'Firm & team',
};

type ActivityEntry = {
  id: string;
  actor_name: string;
  actor_role: keyof typeof roles;
  activity: string;
  area: string;
  resource_id: string | null;
  created_at: string;
};

type ActivityPage = { count: number; total_pages: number; results: ActivityEntry[] };
type ActivityPerson = { id: string; name: string; role: keyof typeof roles };

const emptyFilters = { q: '', role: '', person: '', area: '', from: '', to: '' };
const inputClass = 'h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-advocate-brand';
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' });

function dayBoundary(date: string, nextDay = false) {
  const boundary = new Date(`${date}T00:00:00`);
  if (!Number.isFinite(boundary.getTime())) throw new Error('Choose a valid date range.');
  if (nextDay) boundary.setDate(boundary.getDate() + 1);
  return boundary.toISOString();
}

export default function SuperAdminActivityLogPage() {
  const [draft, setDraft] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [filterError, setFilterError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [refresh, setRefresh] = useState(0);
  const [records, setRecords] = useState<ActivityPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [people, setPeople] = useState<ActivityPerson[]>([]);
  const [loadingPeople, setLoadingPeople] = useState(true);
  const [peopleError, setPeopleError] = useState(false);
  const hasFilters = Object.values(filters).some(Boolean);
  const peopleByRole = Object.entries(roles).filter(([role]) => !draft.role || role === draft.role)
    .map(([role, label]) => ({ label, members: people.filter(person => person.role === role) }))
    .filter(group => group.members.length > 0);

  useEffect(() => {
    const controller = new AbortController();

    async function loadPeople() {
      setLoadingPeople(true);
      setPeopleError(false);
      try {
        const response = await customFetch(API.AUDIT_LOGS.FIRM_ACTIVITY_PEOPLE, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) throw new Error('Could not load people');
        const result: ActivityPerson[] = await response.json();
        if (!controller.signal.aborted) setPeople(result);
      } catch {
        if (!controller.signal.aborted) setPeopleError(true);
      } finally {
        if (!controller.signal.aborted) setLoadingPeople(false);
      }
    }
    void loadPeople();
    return () => controller.abort();
  }, [refresh]);

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      setLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
        if (filters.q) params.set('q', filters.q);
        if (filters.role) params.set('role', filters.role);
        if (filters.person) params.set('person', filters.person);
        if (filters.area) params.set('area', filters.area);
        if (filters.from) params.set('since', dayBoundary(filters.from));
        if (filters.to) params.set('until', dayBoundary(filters.to, true));
        const response = await customFetch(`${API.AUDIT_LOGS.FIRM_ACTIVITY}?${params}`, {
          signal: controller.signal,
          cache: 'no-store',
        });
        if (!response.ok) {
          if (response.status === 403) throw new Error('Activity logs are available to the firm’s Super Admin.');
          throw new Error('The activity log could not be loaded.');
        }
        const result: ActivityPage = await response.json();
        if (!controller.signal.aborted) setRecords(result);
      } catch (failure) {
        if (!controller.signal.aborted) {
          setError(failure instanceof Error ? failure.message : 'The activity log could not be loaded.');
          setRecords(null);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [filters, page, pageSize, refresh]);

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.from && draft.to && draft.from > draft.to) {
      setFilterError('Choose an end date on or after the start date.');
      return;
    }
    setFilterError('');
    setPage(1);
    setFilters({ ...draft, q: draft.q.trim() });
  }

  return (
    <section aria-label="Firm activity log" className="workspace-card overflow-hidden">
      <form onSubmit={applyFilters} className="flex flex-wrap items-end gap-3 border-b border-slate-200 p-4 text-sm">
        <label className="min-w-40 flex-1">
          <span className="mb-1 block font-medium">Search activity</span>
          <input className={inputClass} type="search" maxLength={160} placeholder="Name, activity, or record ID"
            value={draft.q} onChange={event => setDraft({ ...draft, q: event.target.value })} />
        </label>
        <label>
          <span className="mb-1 block font-medium">Role</span>
          <select className={inputClass} value={draft.role} onChange={event => {
            const role = event.target.value;
            setDraft(current => ({
              ...current,
              role,
              person: !role || people.some(person => person.id === current.person && person.role === role) ? current.person : '',
            }));
          }}>
            <option value="">All roles</option>
            {Object.entries(roles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="min-w-44 max-w-full flex-1 lg:max-w-72">
          <span className="mb-1 block font-medium">Person</span>
          <select className={inputClass} value={draft.person}
            disabled={loadingPeople || (peopleByRole.length === 0 && !draft.person)}
            onChange={event => setDraft({ ...draft, person: event.target.value })}>
            <option value="">
              {loadingPeople ? 'Loading people…' : peopleError ? 'People unavailable' : peopleByRole.length ? 'All people' : 'No people available'}
            </option>
            {peopleByRole.map(({ label, members }) => (
              <optgroup key={label} label={label}>
                {members.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label>
          <span className="mb-1 block font-medium">Area</span>
          <select className={inputClass} value={draft.area} onChange={event => setDraft({ ...draft, area: event.target.value })}>
            <option value="">All areas</option>
            {Object.entries(areas).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label>
          <span className="mb-1 block font-medium">From</span>
          <input className={inputClass} type="date" value={draft.from} onChange={event => setDraft({ ...draft, from: event.target.value })} />
        </label>
        <label>
          <span className="mb-1 block font-medium">To</span>
          <input className={inputClass} type="date" value={draft.to} onChange={event => setDraft({ ...draft, to: event.target.value })} />
        </label>
        <button type="submit" className="advocate-action h-10 rounded-lg px-4 font-semibold">Apply filters</button>
        {(hasFilters || Object.values(draft).some(Boolean)) && (
          <button type="button" onClick={() => { setPage(1); setDraft(emptyFilters); setFilters(emptyFilters); setFilterError(''); }}
            className="h-10 rounded-lg px-3 font-semibold text-advocate-brand hover:bg-advocate-brand-surface">Clear</button>
        )}
        {peopleError && <p role="alert" className="basis-full text-red-700">The people list could not be loaded. Use Refresh to try again.</p>}
        {filterError && <p role="alert" className="basis-full text-red-700">{filterError}</p>}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 p-4 text-sm">
        <div className="flex items-center gap-3">
          <button type="button" disabled={loading} onClick={() => { setPage(1); setRefresh(value => value + 1); }}
            className="inline-flex items-center gap-2 rounded-lg border border-advocate-brand-border bg-white px-3 py-1.5 font-semibold text-advocate-brand hover:bg-advocate-brand-surface disabled:opacity-50">
            <RefreshCw aria-hidden="true" className="size-4" /> Refresh
          </button>
          {loading && <p role="status" className="text-slate-700">Loading activity…</p>}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TablePageSize value={pageSize} onChange={size => {
            setPageSize(size);
            setPage(1);
          }} />
          {records && (
            <TablePagination page={page} pageCount={records.total_pages} total={records.count}
              onPageChange={setPage} disabled={loading} />
          )}
        </div>
      </div>

      {error ? (
        <p role="alert" className="p-6 text-sm text-red-700">{error}</p>
      ) : !loading && records?.results.length === 0 ? (
        <p className="p-6 text-sm text-slate-700">{hasFilters ? 'No activity matches these filters.' : 'No activity has been recorded yet.'}</p>
      ) : !loading && records && (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Activity entries">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-700">
              <tr>
                {['Time', 'Person', 'Activity', 'Area', 'Record ID'].map(label => (
                  <th key={label} scope="col" className="px-4 py-3">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {records.results.map(entry => (
                <tr key={entry.id} className="hover:bg-slate-50">
                  <td className="whitespace-nowrap px-4 py-3 tabular-nums">
                    <time dateTime={entry.created_at}>{dateTime.format(new Date(entry.created_at))}</time>
                  </td>
                  <td className="px-4 py-3">
                    <span className="block break-words font-semibold">{entry.actor_name}</span>
                    <span className="text-xs text-slate-700">{roles[entry.actor_role]}</span>
                  </td>
                  <td className="px-4 py-3 font-medium">{entry.activity}</td>
                  <td className="px-4 py-3 text-slate-700">{entry.area}</td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-700">
                    <span className="block max-w-80 break-all">{entry.resource_id || '—'}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
