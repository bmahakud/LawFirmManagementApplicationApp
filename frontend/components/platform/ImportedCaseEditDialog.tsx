'use client';

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X, Loader2 } from 'lucide-react';
import { API } from '@/lib/api';
import { customFetch } from '@/lib/fetch';

type Choice = { id: string; label: string };
type Party = { side: 'petitioner' | 'respondent'; index: number; name: string; clients: Choice[] };
type Options = {
  source_version: string; parties: Party[]; opposing: Record<string, string[] | null>;
  advocates: Choice[]; branches: Choice[]; paralegals: Choice[]; advocate_locked: boolean;
  advocate_id: string | null; branch_id: string | null; mapping_issues: string[];
  representation: { side: string; index: number } | null;
};
type Editable = { id: string; case_title: string; assigned_advocate?: string | null; assigned_paralegal?: string | null;
  branch?: string | null; client?: string | null; advocate_ref_no?: string | null; priority?: string; description?: string | null };

function errorMessage(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(errorMessage).filter(Boolean).join(' ');
  if (value && typeof value === 'object') return Object.values(value).map(errorMessage).filter(Boolean).join(' ');
  return '';
}

export default function ImportedCaseEditDialog<T extends Editable>({ caseData, onClose, onSaved }: {
  caseData: T; onClose: () => void; onSaved: (updated: T) => void;
}) {
  const titleId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [options, setOptions] = useState<Options | null>(null);
  const [advocate, setAdvocate] = useState(caseData.assigned_advocate || '');
  const [branch, setBranch] = useState(caseData.branch || '');
  const [team, setTeam] = useState(caseData.assigned_paralegal || '');
  const [partyKey, setPartyKey] = useState('');
  const [client, setClient] = useState('');
  const [reference, setReference] = useState(caseData.advocate_ref_no || '');
  const [priority, setPriority] = useState(caseData.priority || '');
  const [notes, setNotes] = useState(caseData.description || '');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const initialized = useRef(false);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const query = new URLSearchParams();
    if (advocate) query.set('advocate', advocate);
    if (branch) query.set('branch', branch);
    void customFetch(API.CASES.IMPORT_EDIT_OPTIONS(caseData.id) + '?' + query, { signal: controller.signal, cache: 'no-store' })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(errorMessage(data) || 'Unable to load authorized choices.');
        if (controller.signal.aborted) return;
        const choices = data as Options;
        setOptions(choices); setError('');
        setAdvocate(choices.advocate_id || ''); setBranch(choices.branch_id || '');
        setTeam(current => choices.paralegals.some(row => row.id === current) ? current : '');
        if (!initialized.current) {
          initialized.current = true;
          if (choices.representation) {
            setPartyKey(choices.representation.side + ':' + choices.representation.index);
            const current = choices.parties.find(row => row.side === choices.representation?.side && row.index === choices.representation?.index);
            if (current?.clients.some(row => row.id === caseData.client)) setClient(caseData.client || '');
          }
        }
      }).catch(reason => { if (!controller.signal.aborted) { setOptions(null); setError(reason instanceof Error ? reason.message : 'Unable to load choices.'); } })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [caseData.id, caseData.client, advocate, branch, retry]);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const element = root.current;
    element?.querySelector<HTMLButtonElement>('button')?.focus();
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    function trap(event: KeyboardEvent) {
      if (event.key === 'Escape' && !saving) onClose();
      if (event.key !== 'Tab') return;
      const fields = Array.from(element?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled)') || []);
      const first = fields[0], last = fields[fields.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    }
    element?.addEventListener('keydown', trap);
    return () => { element?.removeEventListener('keydown', trap); document.body.style.overflow = originalOverflow; previous?.focus(); };
  }, [onClose, saving, confirming]);
  const party = options?.parties.find(row => row.side + ':' + row.index === partyKey);
  const matches = party?.clients || [];
  const opposition = options?.opposing[party?.side === 'petitioner' ? 'respondents' : 'petitioners'] || [];
  const counsel = options?.opposing[party?.side === 'petitioner' ? 'respondent_advocates' : 'petitioner_advocates'] || [];
  const inputClass = 'mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 disabled:bg-slate-50 disabled:text-slate-500 focus:outline-2 focus:outline-blue-500';
  const section = (number: string, title: string, content: ReactNode) => <section className="rounded-xl border border-slate-200 overflow-hidden">
    <h3 className="bg-slate-50 px-5 py-3 text-sm font-semibold text-slate-900"><span className="mr-3 text-slate-400">{number}</span>{title}</h3>
    <div className="grid gap-4 p-5 sm:grid-cols-2">{content}</div>
  </section>;
  const select = (label: string, value: string, change: (next: string) => void, rows: Choice[], empty: string, locked = false) =>
    <label className="text-xs font-medium text-slate-600">{label}<select aria-label={label} className={inputClass} value={value} disabled={saving || loading || locked} onChange={event => change(event.target.value)}>
      <option value="">{empty}</option>{rows.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
    </select></label>;
  function save(event: React.FormEvent) {
    event.preventDefault();
    if (options && party && !loading && !saving) setConfirming(true);
  }
  async function persist() {
    if (!options || !party || loading || saving) return;
    setSaving(true); setError('');
    try {
      const response = await customFetch(API.CASES.DETAIL(caseData.id), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        represented_party: { side: party.side, index: party.index, source_version: options.source_version },
        ...(client ? { client } : {}), assigned_advocate: advocate || null, branch: branch || null,
        assigned_paralegal: team || null, advocate_ref_no: reference.trim() || null,
        ...(priority ? { priority } : {}), description: notes,
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(errorMessage(data) || 'Could not save this case. Your changes have not been applied.');
      onSaved(data as T);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not save the case. Try again.'); }
    finally { setSaving(false); }
  }
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-3 sm:p-6">
    <div ref={root} role="dialog" aria-modal="true" aria-labelledby={titleId} className="flex max-h-[92dvh] w-full max-w-3xl flex-col rounded-2xl bg-white shadow-2xl">
      <header className="flex items-start justify-between border-b border-slate-100 px-6 py-5"><div><h2 id={titleId} className="text-lg font-bold text-slate-900">{confirming ? 'Confirm case settings' : 'Edit imported case'}</h2><p className="mt-1 text-xs text-slate-500">{caseData.case_title} · Original court information stays preserved.</p></div><button aria-label="Close edit case" disabled={saving} onClick={onClose} className="rounded-lg border border-slate-200 p-2"><X size={16} /></button></header>
      {confirming ? <div className="space-y-4 overflow-y-auto p-6">
        <p className="text-sm text-slate-600">Use these selections for this case? The client will be created or linked only after you confirm.</p>
        <dl className="grid gap-4 rounded-xl border border-slate-200 p-4 text-sm sm:grid-cols-2">
          {[
            ['Representing party', party ? `${party.name} · ${party.side}` : 'Not selected'],
            ['Client', matches.length ? 'Link the matching existing client' : 'Create a minimal client profile'],
            ['Assigned advocate', options?.advocates.find(row => row.id === advocate)?.label || 'Unassigned'],
            ['Branch', options?.branches.find(row => row.id === branch)?.label || 'No branch assigned'],
            ['Paralegal', options?.paralegals.find(row => row.id === team)?.label || 'Unassigned'],
            ['Advocate reference', reference.trim() || 'Not provided'],
            ['Priority', priority || 'Keep current priority'],
            ['Internal notes', notes.trim() || 'Not provided'],
          ].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-1 break-words font-medium text-slate-900">{value}</dd></div>)}
        </dl>
        <p className="text-xs text-slate-500">Original eCourts information stays preserved. Once saved, Edit Case opens the full case editor.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      </div> : <>
      <form id="imported-case-edit" onSubmit={save} className="space-y-4 overflow-y-auto p-4 sm:p-6">
        {error && <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error} <button type="button" disabled={saving} className="underline" onClick={() => { setAdvocate(''); setBranch(''); setTeam(''); setClient(''); setRetry(n => n + 1); }}>Reload choices</button></div>}
        {loading && <p role="status" className="text-sm text-slate-500">Loading authorized choices…</p>}
        {!!options?.mapping_issues.length && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">Court mapping needs review</p><ul className="mt-2 list-disc space-y-1 pl-4">{options.mapping_issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
        {section('01', 'Client & Representation', <>
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Representing party<select aria-label="Representing party" required className={inputClass} value={partyKey} disabled={saving || loading} onChange={event => { setPartyKey(event.target.value); setClient(''); }}><option value="">Select the party you represent</option>{options?.parties.map(row => <option key={row.side + ':' + row.index} value={row.side + ':' + row.index}>{row.name} · {row.side === 'petitioner' ? 'Petitioner' : 'Respondent'}</option>)}</select></label>
          {party && <div className="sm:col-span-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600"><p className="font-semibold text-slate-900">Client: {party.name}</p><p className="mt-1">{matches.length === 1 ? 'The matching existing client will be linked when you save.' : matches.length > 1 ? 'Choose the correct matching client below.' : 'A minimal client profile will be created when you save. Complete contact details later in Client Management.'}</p></div>}
          {matches.length > 1 && select('Matching existing client', client, setClient, matches, 'Select a matching client')}
          {party && <><div className="text-xs text-slate-500">Opposing parties<p className="mt-1 font-medium text-slate-800 whitespace-pre-wrap">{opposition.join('; ') || 'Not provided'}</p></div><div className="text-xs text-slate-500">Opposing counsel<p className="mt-1 font-medium text-slate-800">{counsel.join('; ') || 'Not provided'}</p></div></>}
          {!loading && options && !options.parties.length && <p className="sm:col-span-2 text-xs text-amber-800">No individually labelled parties are available. Review the source record before assigning representation.</p>}
        </>)}
        {section('02', 'Advocate, Branch & Team Assignment', <>
          {select('Assigned advocate', advocate, next => { setAdvocate(next); setBranch(''); setTeam(''); setClient(''); }, options?.advocates || [], 'Unassigned', options?.advocate_locked)}
          {select('Branch', branch, next => { setBranch(next); setTeam(''); setClient(''); }, options?.branches || [], 'No branch assigned', options?.branches.length === 1)}
          {select('Assigned paralegal (optional)', team, setTeam, options?.paralegals || [], 'No paralegal assigned')}
          <p className="self-center text-xs text-slate-500">Available members follow your firm, branch and role permissions.</p>
        </>)}
        {section('03', 'Additional Case Information', <>
          <label className="text-xs font-medium text-slate-600">Advocate reference (optional)<input aria-label="Advocate reference" className={inputClass} maxLength={100} value={reference} disabled={saving} onChange={event => setReference(event.target.value)} /></label>
          {select('Priority (optional)', priority, setPriority, [{id:'low',label:'Low'}, {id:'medium',label:'Medium'}, {id:'high',label:'High'}], 'Keep current priority')}
          <label className="text-xs font-medium text-slate-600 sm:col-span-2">Internal notes (optional)<textarea aria-label="Internal notes" className={inputClass} rows={3} value={notes} disabled={saving} onChange={event => setNotes(event.target.value)} /></label>
        </>)}
      </form></>}
      <footer className="flex justify-end gap-2 border-t border-slate-100 px-6 py-4">{confirming ? <><button type="button" disabled={saving} onClick={() => setConfirming(false)} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Back to settings</button><button type="button" disabled={saving || loading} onClick={() => void persist()} className="flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">{saving && <Loader2 size={15} className="animate-spin" />}Confirm and save</button></> : <><button type="button" disabled={saving} onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-sm">Cancel</button><button type="submit" form="imported-case-edit" disabled={saving || loading || !options || !party || (matches.length > 1 && !client)} className="flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2 text-sm font-semibold text-white disabled:opacity-40">{saving && <Loader2 size={15} className="animate-spin" />}Save changes</button></>}</footer>
    </div>
  </div>;
}
