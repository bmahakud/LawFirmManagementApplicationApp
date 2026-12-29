'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowUpRight, Check, Copy, LockKeyhole, Plus, Search, Share2, X } from 'lucide-react';
import { API } from '@/lib/api';
import {
  accessLabel, getShareData, openSharedDraftLink, sharedReviewLink, ShareRequestError,
  type Access, type ShareDetail, type SharePage, type SharePerson, type ShareSource, type ShareSummary,
} from '@/lib/annotation-shares';

const button = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50';
const primary = 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-advocate-brand px-3 py-2 text-sm font-semibold text-white hover:bg-advocate-brand-hover disabled:opacity-50';
const input = 'rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-sm';
const roleLabel = (role: string) => {
  if (role === 'super_admin' || role === 'firm_owner') return 'Super Admin';
  if (role === 'admin' || role === 'firm_admin') return 'Firm Admin';
  return role.replaceAll('_', ' ').replace(/^./, letter => letter.toUpperCase());
};

type Props = {
  onClose: () => void;
  onShareUpdated?: (share: ShareDetail) => void;
} & (
  { caseId: string; source: ShareSource; manageId?: never } |
  { caseId?: never; source?: never; manageId: string }
);

export default function AnnotationShareDialog({ caseId, source, manageId, onClose, onShareUpdated }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [people, setPeople] = useState<SharePerson[]>([]);
  const [older, setOlder] = useState<ShareSummary[]>([]);
  const [share, setShare] = useState<ShareDetail>();
  const [selected, setSelected] = useState<Record<string, Access>>({});
  const [owner, setOwner] = useState({ name: 'You', email: '' });
  const [showPicker, setShowPicker] = useState(false);
  const [scope, setScope] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [settingUpClient, setSettingUpClient] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const documentIdentifier = source?.documentId;

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
    try {
      const user = JSON.parse(localStorage.getItem('user_details') ?? '{}');
      const name = [user.first_name, user.last_name].filter(Boolean).join(' ') || user.username || 'You';
      setOwner({ name, email: user.email ?? '' });
    } catch { /* The access list can be shown without a local display name. */ }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const init = { signal: controller.signal };
    const shares = API.DOCUMENTS.ANNOTATION_SHARES;
    async function load() {
      try {
        if (manageId) {
          const [detail, candidates] = await Promise.all([
            getShareData<ShareDetail>(shares.DETAIL(manageId), init),
            getShareData<SharePerson[]>(shares.ELIGIBLE_RECIPIENTS(manageId), init),
          ]);
          setShare(detail);
          setPeople(candidates);
          setSelected(Object.fromEntries(candidates.filter(person => person.granted_access).map(person => [person.id, person.granted_access!])));
          return;
        }

        if (!caseId || !documentIdentifier) return;
        const [current, previous, candidates] = await Promise.all([
          getShareData<SharePage>(shares.BY_SELECTION(caseId, documentIdentifier, true), init),
          getShareData<SharePage>(shares.BY_SELECTION(caseId, documentIdentifier), init),
          getShareData<SharePerson[]>(shares.CANDIDATES(caseId, documentIdentifier), init),
        ]);
        const latest = current.results[0];
        const detail = latest ? await getShareData<ShareDetail>(shares.DETAIL(latest.id), init) : undefined;
        setShare(detail);
        setPeople(candidates);
        setOlder(previous.results.filter(review => review.id !== latest?.id));
        setSelected(Object.fromEntries(candidates.filter(person => person.granted_access).map(person => [person.id, person.granted_access!])));
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError((cause as Error).message);
          setLoadFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [manageId, caseId, documentIdentifier, retry]);

  const recipients = [...people, ...(share?.recipients ?? []).filter(person => !people.some(candidate => candidate.id === person.id))];
  const lookup = new Map(recipients.map(person => [person.id, person]));
  const query = search.trim().toLowerCase();
  const choices = people.filter(person => !person.default_access && !selected[person.id]
    && (scope === 'all' || (scope === 'case' && person.is_case_person) || (scope === 'firm' && person.is_firm_member))
    && `${person.name} ${person.email} ${person.contact_email ?? ''} ${roleLabel(person.role)}`.toLowerCase().includes(query));
  const existing = share?.recipients ?? [];
  const dirty = existing.length !== Object.keys(selected).length || existing.some(person => selected[person.id] !== person.access);
  const hasChanges = dirty || Boolean(share && !saved && source?.workspaceSnapshot);

  function setAccess(id: string, access: Access | '') {
    setSaved(false);
    setSelected(current => {
      if (access) return { ...current, [id]: access };
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  async function selectPerson(person: SharePerson) {
    if (settingUpClient) return;
    if (person.needs_account) {
      setError('');
      setSettingUpClient(true);
      try {
        const account = await getShareData<SharePerson>(API.DOCUMENTS.ANNOTATION_SHARES.SETUP_CASE_CLIENT, {
          method: 'POST',
          body: JSON.stringify({
            case_id: caseId ?? share?.case_id,
            document_identifier: documentIdentifier ?? share?.document_identifier,
          }),
        });
        setPeople(current => current.map(candidate => candidate.id === person.id ? account : candidate));
        setAccess(account.id, 'view');
      } catch (cause) {
        setError((cause as Error).message);
        return;
      } finally {
        setSettingUpClient(false);
      }
    } else {
      setAccess(person.id, 'view');
    }
    setSearch('');
    setShowPicker(false);
  }

  function reload() {
    setError('');
    setSaved(false);
    setLoadFailed(false);
    setLoading(true);
    setRetry(attempt => attempt + 1);
  }

  async function submit() {
    if (share && !hasChanges) { onClose(); return; }
    if (!share && (!source || !Object.keys(selected).length)) return;
    setSaving(true);
    setError('');
    try {
      const recipients = Object.entries(selected).map(([user_id, access]) => ({ user_id, access }));
      let updated: ShareDetail;
      if (share) {
        let current = share;
        if (dirty) {
          current = await getShareData<ShareDetail>(API.DOCUMENTS.ANNOTATION_SHARES.RECIPIENTS(share.id), {
            method: 'PUT', body: JSON.stringify({ recipients, revision: current.revision }),
          });
        }
        if (source?.workspaceSnapshot) {
          current = await getShareData<ShareDetail>(API.DOCUMENTS.ANNOTATION_SHARES.WORKSPACE(share.id), {
            method: 'PUT',
            body: JSON.stringify({
              revision: current.revision,
              workspace_snapshot: source.workspaceSnapshot,
              annotations: source.annotations,
            }),
          });
        }
        updated = current;
      } else {
        updated = await getShareData<ShareDetail>(API.DOCUMENTS.ANNOTATION_SHARES.CREATE, {
          method: 'POST', body: JSON.stringify({
            case_id: caseId,
            document_identifier: source!.documentId,
            source_digest: source!.sourceDigest,
            annotations: source!.annotations,
            workspace_snapshot: source!.workspaceSnapshot ?? {},
            recipients,
          }),
        });
      }
      setShare(updated);
      setSelected(Object.fromEntries(updated.recipients?.map(person => [person.id, person.access]) ?? []));
      setShowPicker(false);
      setSaved(true);
      try {
        const ch = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(`antlegal:shared-draft:${updated.id}`) : null;
        ch?.postMessage({ type: 'changed', reviewId: updated.id });
        ch?.close();
      } catch {}
      onShareUpdated?.(updated);
    } catch (cause) {
      setError((cause as Error).message);
      if (cause instanceof ShareRequestError && cause.status === 409) setLoadFailed(true);
    } finally {
      setSaving(false);
    }
  }

  async function copyLink() {
    if (!share) return;
    try {
      await navigator.clipboard.writeText(new URL(sharedReviewLink(share.id), location.origin).href);
      setCopied(true);
    } catch {
      setError('Could not copy the link. Open the shared draft to copy its address.');
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="share-draft-title"
      className="m-auto max-h-[94dvh] w-[calc(100%-2rem)] max-w-xl overflow-hidden rounded-xl border border-gray-200 bg-white p-0 shadow-xl backdrop:bg-gray-950/45"
      onCancel={event => { event.preventDefault(); if (!saving && !settingUpClient) onClose(); }}>
      <div className="flex max-h-[94dvh] flex-col">
        <header className="flex items-start justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <div className="min-w-0">
            <h2 id="share-draft-title" className="flex items-center gap-2 text-lg font-semibold"><Share2 className="size-4 text-advocate-brand" /> Share Case & Drafts</h2>
            <p className="mt-1 break-words text-sm text-gray-700">{source?.title ?? share?.document_title}</p>
          </div>
          <button className={button} type="button" onClick={onClose} disabled={saving || settingUpClient} aria-label="Close sharing dialog"><X className="size-4" /></button>
        </header>
        <div className="min-h-0 space-y-4 overflow-y-auto px-5 py-4">
          {error && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">
            <p role="alert">{error}</p>
            {loadFailed && <button type="button" className={button} onClick={reload}>Reload access</button>}
          </div>}
          {loading ? <p role="status" className="py-4 text-sm text-gray-700">Loading access…</p> : !loadFailed && (
            <>
              <div className="space-y-2">
                <label className="relative block">
                  <Search className="absolute left-3 top-2.5 size-4 text-gray-500" aria-hidden="true" />
                  <input className={`${input} w-full pl-9`} aria-label="Add firm or case people by email or name" placeholder="Add firm or case people by email or name"
                    value={search} onFocus={() => setShowPicker(true)}
                    onKeyDown={event => {
                      if (event.key === 'Enter' && query) {
                        const exact = choices.find(p => p.email.toLowerCase() === query
                          || p.contact_email?.toLowerCase() === query || p.name.toLowerCase() === query)
                          ?? (choices.length === 1 ? choices[0] : undefined);
                        if (exact) {
                          event.preventDefault();
                          if (!exact.needs_account) void selectPerson(exact);
                        }
                      }
                    }}
                    onChange={event => { setSearch(event.target.value); setShowPicker(true); }} />
                </label>
                {showPicker && (
                  <div className="overflow-hidden rounded-lg border border-gray-200">
                    <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50 px-2 py-1.5">
                      <select aria-label="People filter" value={scope} onChange={event => setScope(event.target.value)} className={input}>
                        <option value="all">Firm &amp; case</option>
                        <option value="firm">Law firm team</option>
                        <option value="case">Case people</option>
                      </select>
                      <button type="button" className={button} onClick={() => setShowPicker(false)}>Close list</button>
                    </div>
                    <ul className="max-h-44 divide-y divide-gray-100 overflow-y-auto">
                      {!choices.length && <li className="p-2.5 text-sm text-gray-700">{query ? 'No matching member found in this firm or case.' : 'No more eligible people to add.'}</li>}
                      {choices.map(person => <li key={person.id}>
                        <button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-50 disabled:opacity-60"
                          disabled={settingUpClient || saving} onClick={() => void selectPerson(person)}>
                          <span className="min-w-0 flex-1">
                            <span className="block break-words text-sm font-semibold">{person.name}</span>
                            <span className="block break-all text-xs text-gray-700">{person.contact_email || person.email || 'No email'} · {roleLabel(person.role)}{person.is_case_person ? ' · On this case' : person.is_firm_member ? ' · Law firm' : ''}</span>
                            {person.needs_account && <span className="block text-xs text-gray-700">Portal account required</span>}
                          </span>
                          {person.needs_account
                            ? <span className="shrink-0 text-xs font-semibold text-advocate-brand">{settingUpClient ? 'Setting up…' : 'Set up account'}</span>
                            : <Plus aria-hidden="true" className="size-4 shrink-0 text-advocate-brand" />}
                        </button>
                      </li>)}
                    </ul>
                  </div>
                )}
              </div>
              <section aria-labelledby="people-with-access">
                <h3 id="people-with-access" className="mb-2 text-sm font-semibold">People with access</h3>
                <p className="mb-2 text-xs text-slate-600">Permission changes apply to this case and its drafting workspaces.</p>
                <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 px-3">
                  <li className="flex items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0"><span className="block break-words text-sm font-semibold">{share?.owner_name ?? owner.name}{owner.name !== 'You' ? ' (you)' : ''}</span>
                      <span className="block break-all text-xs text-gray-700">{share?.owner_email || owner.email}</span></span>
                    <span className="shrink-0 text-xs font-medium text-gray-700">Owner</span>
                  </li>
                  {people.filter(person => person.default_access === 'edit').map(person => (
                    <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{person.name}</span>
                        <span className="block break-all text-xs text-gray-700">{person.email}</span>
                        <span className="text-xs text-gray-500">Edit access from case assignment</span>
                      </span>
                      <span className="shrink-0 text-xs font-medium text-gray-700">Can edit (default)</span>
                      {selected[person.id] && <button type="button" className={button} onClick={() => setAccess(person.id, '')}>Use assignment access</button>}
                    </li>
                  ))}
                  {people.filter(person => person.default_access === 'view' && !selected[person.id]).map(person => (
                    <li key={person.id} className="flex items-center justify-between gap-2 py-2.5">
                      <span className="min-w-0"><span className="block text-sm font-semibold">{person.name}</span><span className="text-xs text-gray-500">View access from firm hierarchy</span></span>
                      <select className={input} aria-label={`Access for ${person.name}`} value="" onChange={event => setAccess(person.id, event.target.value as Access)}>
                        <option value="">View (default)</option>
                        <option value="comment">Can comment</option>
                        <option value="edit">Can edit</option>
                      </select>
                    </li>
                  ))}
                  {Object.entries(selected).map(([id, access]) => {
                    const person = lookup.get(id);
                    if (!person || ('default_access' in person && person.default_access === 'edit')) return null;
                    const eligible = people.some(candidate => candidate.id === id);
                    return <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-semibold">{person.name}</span>
                        <span className="block break-all text-xs text-gray-700">{person.email || roleLabel(person.role)}{!eligible ? ' · Access unavailable' : ''}</span>
                      </span>
                      <select className={input} aria-label={`Access for ${person.name}`} value={access} onChange={event => setAccess(id, event.target.value as Access | '')}>
                        <option value="view" disabled={!eligible}>{accessLabel.view}</option>
                        <option value="comment" disabled={!eligible}>{accessLabel.comment}</option>
                        <option value="edit" disabled={!eligible}>{accessLabel.edit}</option>
                        <option value="">{"default_access" in person && person.default_access ? "Restore default access" : "Remove access"}</option>
                      </select>
                    </li>;
                  })}
                </ul>
              </section>
              <section className="rounded-lg bg-gray-50 p-3" aria-label="General access">
                <p className="flex items-center gap-2 text-sm font-semibold"><LockKeyhole className="size-4" aria-hidden="true" /> Restricted</p>
                <p className="mt-1 text-xs text-gray-700">People you add can access this case and its shared drafts according to the permissions above.</p>
              </section>
              {!!older.length && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium">Other shared copies</summary>
                  <ul className="mt-2 space-y-1">
                    {older.map(review => <li key={review.id}><Link className="text-advocate-brand hover:underline" href={openSharedDraftLink(review)}>
                      Shared copy · {new Date(review.updated_at).toLocaleString()}
                    </Link></li>)}
                  </ul>
                </details>
              )}
              {saved && <p className="flex items-center gap-2 text-sm text-green-800" role="status"><Check className="size-4" /> Access saved</p>}
            </>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200 px-5 py-3">
          <div className="flex flex-wrap gap-2">
            {share && (
              <>
                <button type="button" className={button} onClick={() => void copyLink()}><Copy className="size-4" /> {copied ? 'Link copied' : 'Copy link'}</button>
                {!manageId && <Link href={openSharedDraftLink(share)} className={button}><ArrowUpRight className="size-4" /> Open shared draft</Link>}
              </>
            )}
          </div>
          <button type="button" className={primary} disabled={loading || saving || settingUpClient || loadFailed || (!share && !dirty)} onClick={() => void submit()}>
            {saving ? 'Saving…' : share ? hasChanges ? 'Save changes' : 'Done' : 'Share'}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
