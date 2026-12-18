'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type FormEvent, type SetStateAction } from 'react';
import { useRouter } from 'next/navigation';
import ECourtsImportAssignments from './ECourtsImportAssignments';
import { AlertCircle, ArrowRight, Building2, Check, ExternalLink, FileText, Gavel, Loader2, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react';
import { buildCourtSearch, conflictMessage, courtDate, courtImports, CourtImportApiError, OFFICIAL_ECOURTS_URL, ORISSA_HIGH_COURT, previewWarnings,
  type CourtImportSession, type CourtPreview, type SearchMethod, type SearchSource, type CourtAssignment, type CourtConfirm, type CourtRefreshConfirm, type CourtRefreshTarget } from '@/lib/ecourts-import';
import './ecourts-import.css';

function Value({ value }: { value: string | string[] | null | undefined }) {
  if (!value || (Array.isArray(value) && !value.length)) return <span className="eci-missing">Not provided</span>;
  return Array.isArray(value) ? <ul className="eci-names">{value.map((item, i) => <li key={i}>{item}</li>)}</ul> : <span>{value}</span>;
}
function PreviewSection({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return <section className="eci-card"><h3>{icon}{title}</h3><dl className="eci-details">{children}</dl></section>;
}
function Detail({ label, value }: { label: string; value: string | string[] | null | undefined }) {
  return <div><dt>{label}</dt><dd><Value value={value} /></dd></div>;
}
function Preview({ preview, previous }: { preview: CourtPreview; previous: boolean }) {
  const ids = preview.identifiers;
  return <section aria-label={previous ? 'Previous accepted preview' : 'Accepted case preview'} className="eci-preview">
    <div className="eci-preview-heading"><div><p className="eci-eyebrow">{previous ? 'Previous accepted preview · not replaced' : 'Court record preview'}</p>
      <h2>{[ids.case_type, ids.case_number, ids.case_year].filter(Boolean).join(' / ') || 'Case details'}</h2>
      <p className="eci-cnr">CNR <strong>{ids.cnr_number || 'Not provided'}</strong></p></div>
      <span className="eci-pill"><ShieldCheck size={14} />Unverified record</span></div>
    <div className="eci-preview-grid">
      <PreviewSection title="Parties & counsel" icon={<Users size={17} />}>
        <Detail label="Petitioner(s)" value={preview.parties.petitioners} /><Detail label="Respondent(s)" value={preview.parties.respondents} />
        <Detail label="Petitioner advocate(s)" value={preview.parties.petitioner_advocates} /><Detail label="Respondent advocate(s)" value={preview.parties.respondent_advocates} />
      </PreviewSection>
      <PreviewSection title="Court & progress" icon={<Gavel size={17} />}>
        <Detail label="Court" value={preview.court.court_name} /><Detail label="Bench" value={preview.court.bench} />
        <Detail label="Judge(s)" value={preview.court.judges} /><Detail label="Case status" value={preview.status.case_status} /><Detail label="Stage" value={preview.status.stage} />
      </PreviewSection>
      <PreviewSection title="Registration & dates" icon={<FileText size={17} />}>
        <Detail label="Registration number" value={ids.registration_number} /><Detail label="Registration date" value={courtDate(ids.registration_date)} />
        <Detail label="Previous hearing" value={courtDate(preview.hearing_dates.previous_hearing_date)} /><Detail label="Next hearing" value={courtDate(preview.hearing_dates.next_hearing_date)} />
        <Detail label="Listing date (separate)" value={courtDate(preview.hearing_dates.listing_date)} />
      </PreviewSection>
    </div>
    <details className="eci-card eci-additional"><summary>Additional information <span>{preview.missing_fields.length} fields not provided</span></summary>
      <dl className="eci-details eci-additional-grid">
        <Detail label="Filing number" value={ids.filing_number} /><Detail label="Filing date" value={courtDate(ids.filing_date)} />
        <Detail label="Diary number" value={ids.diary_number} /><Detail label="Acts" value={preview.provisions.acts} /><Detail label="Sections" value={preview.provisions.sections} />
        <Detail label="Available hearing history" value={preview.hearing_history} /><Detail label="Available order metadata" value={preview.orders} />
        <Detail label="Source" value={preview.source_mode === 'pasted_plain_text' ? 'Pasted court record' : 'Connected provider'} />
      </dl>
      {preview.missing_fields.length > 0 && <p className="eci-muted">Missing: {preview.missing_fields.map(field => field.split('.').pop()?.replace(/_/g, ' ')).join(', ')}.</p>}
    </details>
    {preview.warnings.length > 0 && <div className="eci-notice"><ShieldCheck size={17} /><div><strong>Review against the official record</strong><ul>{previewWarnings(preview).map((warning, i) => <li key={i}>{warning}</li>)}</ul></div></div>}
  </section>;
}

export default function ECourtsImportWizard({ accent, viewBase, refreshTarget, onClose }: { accent: string; viewBase: string; refreshTarget?: CourtRefreshTarget; onClose: () => void }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const [method, setMethod] = useState<SearchMethod>('cnr');
  const [source, setSource] = useState<SearchSource>('provider');
  const [fields, setFields] = useState({ cnr: refreshTarget?.cnr || '', bench: '', caseType: '', caseNumber: '', year: '' });
  const [session, setSession] = useState<CourtImportSession | null>(null);
  const [text, setText] = useState('');
  const [consent, setConsent] = useState(false);
  const [candidate, setCandidate] = useState('');
  const [manual, setManual] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [rejected, setRejected] = useState<CourtPreview | null>(null);
  const [expired, setExpired] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [assignment, setAssignment] = useState<CourtAssignment>({ client_id: '', representing: '', assigned_advocate_id: '', assigned_paralegal_id: '', branch_id: '', internal_reference: '' });
  const [reviewed, setReviewed] = useState(false);
  const [choicesReady, setChoicesReady] = useState(false);
  const [frozenConfirmation, setFrozenConfirmation] = useState<CourtConfirm | CourtRefreshConfirm | null>(null);
  const changeAssignment = useCallback((update: SetStateAction<CourtAssignment>) => { setAssignment(update); setReviewed(false); }, []);

  useEffect(() => {
    dialog.current?.showModal();
    return () => { requestRef.current?.abort(); };
  }, []);
  useEffect(() => {
    if (!session) return;
    const deadline = Date.parse(session.expires_at);
    const update = () => { if (Number.isFinite(deadline) && Date.now() >= deadline) setExpired(true); };
    update(); const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [session]);

  async function perform(label: string, task: (signal: AbortSignal) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(label); setError(''); setNotice('');
    const controller = new AbortController(); requestRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try { await task(controller.signal); }
    catch (failure) {
      if (!controller.signal.aborted) {
        if (failure instanceof CourtImportApiError) {
          if (failure.status === 422) setRejected(failure.preview || null);
          if ([404, 410].includes(failure.status)) setExpired(true);
          if ([401, 403].includes(failure.status)) { setForbidden(true); setSession(null); }
          setError(failure.message);
        } else setError(failure instanceof Error ? failure.message : 'Unable to complete the request. Try again.');
      } else if (dialog.current?.open) setError('The request timed out. Its result may be unknown; retry or close this preview.');
    } finally { window.clearTimeout(timeout); busyRef.current = false; setBusy(''); }
  }

  async function close(reset = false) {
    await perform('Cancelling preview…', async signal => {
      if (session) {
        try { await courtImports.cancel(session.id, signal); }
        catch (failure) {
          if (failure instanceof CourtImportApiError && [401, 403].includes(failure.status)) throw failure;
          if (!(failure instanceof CourtImportApiError) || (!([404, 410].includes(failure.status)) && failure.code !== 'import_already_confirmed'))
            throw new Error('The preview could not be cancelled. Try again; the session remains open.');
        }
      }
      if (reset) {
        setSession(null); setRejected(null); setExpired(false); setText(''); setConsent(false); setCandidate(''); setNotice('Previous preview cancelled. Start a new search.');
      } else { dialog.current?.close(); onClose(); }
    });
  }

  function search(event: FormEvent, useManual = false) {
    event.preventDefault();
    void perform('Searching court records…', async signal => {
      const criteria = buildCourtSearch(method, useManual ? 'pasted_plain_text' : source, fields);
      const result = await courtImports.search({ ...criteria, ...(refreshTarget ? { refresh_case_id: refreshTarget.id } : {}) }, signal);
      setSession(result); setManual(result.search?.mode !== 'candidates' || !result.search.candidates.length);
      setCandidate(''); setRejected(null); setExpired(false); setNotice('');
    });
  }

  function capture(event: FormEvent) {
    event.preventDefault(); if (!session) return;
    void perform('Preparing case preview…', async signal => {
      const result = await courtImports.capture(session.id, manual ? { text, permitted_use_confirmed: consent }
        : { candidate_id: candidate, permitted_use_confirmed: consent }, signal);
      setSession({ ...result, search: session.search }); setRejected(null); setReviewed(false); setNotice('Court record captured. Review the details below.');
    });
  }

  const preview = session?.preview;
  const stage = !session ? 0 : preview ? 2 : 1;
  const canCapture = !busy && !expired && !forbidden && consent && (manual ? text.trim().length > 0 && text.length <= 100000 : !!candidate);
  const canConfirm = !busy && !forbidden && (!!frozenConfirmation || (!!preview?.accepted && !expired && !rejected && session?.persistence_enabled && !!session.preview_version && !session.duplicate_cnr && !session.confirmation_blockers?.length && reviewed && (refreshTarget ? !!session.refresh && !session.refresh.case_changed : choicesReady && !!assignment.client_id && !!assignment.representing)));
  const update = (key: keyof typeof fields, value: string) => setFields(previous => ({ ...previous, [key]: value }));

  function confirmImport() {
    if (!session || !canConfirm) return;
    const payload = frozenConfirmation || (refreshTarget ? { preview_version: session.preview_version!, reviewed: true } : { preview_version: session.preview_version!, reviewed: true,
      ...assignment, assigned_advocate_id: assignment.assigned_advocate_id || null,
      assigned_paralegal_id: assignment.assigned_paralegal_id || null, branch_id: assignment.branch_id || null });
    setFrozenConfirmation(payload);
    void perform(refreshTarget ? 'Applying court changes…' : 'Importing case…', async signal => {
      try {
        const result = refreshTarget ? await courtImports.applyRefresh(session.id, payload, signal) : await courtImports.confirm(session.id, payload as CourtConfirm, signal);
        if (!/^[0-9a-f-]{36}$/i.test(result.case_id)) throw new Error('The import result could not be opened. Retry to recover the saved case.');
        dialog.current?.close(); onClose(); if (refreshTarget) refreshTarget.onUpdated(); else router.push(`${viewBase}/${result.case_id}`);
      } catch (failure) {
        if (failure instanceof CourtImportApiError && [400, 401, 403, 404, 409, 410, 422].includes(failure.status)) {
          setFrozenConfirmation(null); setReviewed(false);
          if (failure.code === 'duplicate_cnr') setSession(previous => previous ? { ...previous, duplicate_cnr: true } : previous);
          if (failure.code === 'case_changed') setSession(previous => previous?.refresh ? { ...previous, refresh: { ...previous.refresh, case_changed: true } } : previous);
        }
        throw failure;
      }
    });
  }

  return <dialog ref={dialog} className="eci-dialog" aria-labelledby="eci-title" style={{ '--eci-accent': accent } as CSSProperties}
    onCancel={event => { event.preventDefault(); if (!busyRef.current) void close(); }}>
    <div className="eci-shell">
      <header className="eci-header"><div className="eci-header-icon"><Gavel size={23} /></div><div><p className="eci-eyebrow">Court case import</p><h1 id="eci-title">{refreshTarget ? 'Refresh from eCourts' : 'Import from eCourts'}</h1><p>{ORISSA_HIGH_COURT} · Preview before importing</p></div>
        <button type="button" className="eci-icon-button" aria-label="Close import wizard" disabled={!!busy} onClick={() => void close()}><X size={20} /></button></header>
      <div className="eci-steps" aria-label="Import progress">{['Find a case', 'Capture record', 'Review details'].map((label, index) => <div key={label} aria-current={stage === index ? 'step' : undefined} className={stage >= index ? 'eci-step eci-step-active' : 'eci-step'}><span>{stage > index ? <Check size={15} /> : index + 1}</span>{label}</div>)}</div>
      <main className="eci-body" aria-busy={!!busy}>
        {busy && <p role="status" className="eci-loading"><Loader2 size={17} className="eci-spin" />{busy}</p>}
        {notice && <p role="status" className="eci-success">{notice}</p>}
        {error && <div role="alert" className="eci-error"><AlertCircle size={18} /><div><p>{error}</p>{rejected && session?.preview && <strong className="eci-block">Your previous accepted preview remains unchanged.</strong>}</div></div>}
        {expired && <div className="eci-notice"><AlertCircle size={18} /><div><strong>Session no longer active</strong><p>Start a new search to capture or refresh this record.</p></div></div>}
        {!session && !forbidden && <form onSubmit={event => search(event)} className="eci-search-form">
          <div className="eci-intro"><h2>Find your court record</h2><p>Choose an identifier from the official record. Search results depend on the available court-data connection.</p></div>
          {!refreshTarget && <div className="eci-methods" role="group" aria-label="Search method">
            <button type="button" aria-pressed={method === 'cnr'} onClick={() => setMethod('cnr')} disabled={!!busy}><Search size={17} />CNR number</button>
            <button type="button" aria-pressed={method === 'case_number'} onClick={() => setMethod('case_number')} disabled={!!busy}><Building2 size={17} />Case number</button>
          </div>}
          <div className="eci-form-grid">
            {method === 'cnr' ? <label className="eci-wide">CNR number<input readOnly={!!refreshTarget} aria-label="CNR number" aria-describedby="eci-cnr-help" autoFocus value={fields.cnr} maxLength={100} onChange={e => update('cnr', e.target.value)} placeholder="Enter the 16-character CNR" required disabled={!!busy} autoComplete="off" /><small id="eci-cnr-help">Spaces and hyphens are accepted. We will normalize the CNR for you.</small></label> : <>
              <label className="eci-wide">High Court<select value={ORISSA_HIGH_COURT} disabled><option>{ORISSA_HIGH_COURT}</option></select></label>
              <label>Bench<input aria-label="Bench" aria-describedby="eci-bench-help" value={fields.bench} onChange={e => update('bench', e.target.value)} maxLength={255} placeholder="Exact label on the official record" required disabled={!!busy} /><small id="eci-bench-help">Copy the bench label; do not enter a firm branch.</small></label>
              <label>Case type<input aria-label="Case type" aria-describedby="eci-type-help" value={fields.caseType} onChange={e => update('caseType', e.target.value)} maxLength={50} placeholder="Type shown on the court record" required disabled={!!busy} /><small id="eci-type-help">Use the official display label, not an internal code.</small></label>
              <label>Case number<input aria-label="Case number" aria-describedby="eci-number-help" value={fields.caseNumber} onChange={e => update('caseNumber', e.target.value)} maxLength={50} inputMode="numeric" required disabled={!!busy} /><small id="eci-number-help">Keep any leading zeros.</small></label>
              <label>Year<input value={fields.year} onChange={e => update('year', e.target.value)} maxLength={4} inputMode="numeric" placeholder="YYYY" required disabled={!!busy} /></label>
            </>}
            <label className="eci-wide">Record source<select aria-label="Record source" value={source} onChange={e => setSource(e.target.value as SearchSource)} disabled={!!busy}><option value="provider">Search connected provider</option><option value="pasted_plain_text">Use a pasted court record</option></select><small>Pasted capture does not require a paid court-data API.</small></label>
          </div>
          <div className="eci-actions"><button type="submit" className="eci-primary" disabled={!!busy}>Find case<ArrowRight size={16} /></button>
            {error && source === 'provider' && <button type="button" className="eci-secondary" disabled={!!busy} onClick={event => search(event, true)}>Continue with pasted record</button>}</div>
        </form>}
        {session && !forbidden && <>
          <div className="eci-search-summary"><div><span className="eci-eyebrow">Selected search</span><strong>{session.criteria.cnr_number || [session.criteria.case_type, session.criteria.case_number, session.criteria.year].join(' / ')}</strong></div><button type="button" className="eci-text-button" disabled={!!busy} onClick={() => void close(true)}>{expired ? 'Start new search' : 'Change search'}</button></div>
          {session.duplicate_cnr === true && <div role="alert" className="eci-notice"><AlertCircle size={18} /><div><strong>This CNR already exists in your firm or solo case register.</strong><p>Review your existing cases before importing. No case has been created.</p></div></div>}
          {!session.duplicate_check_complete && <p className="eci-muted">Duplicate checking will be available when the record provides a CNR.</p>}
          {!expired && !frozenConfirmation && <form onSubmit={capture} className="eci-capture eci-card">
            <div className="eci-section-heading"><div><h2>{preview ? 'Replace captured record' : 'Capture the selected record'}</h2><p>{manual ? 'Open the official site, complete any required CAPTCHA yourself, then paste one selected record.' : 'Select one returned case to prepare its preview.'}</p></div>
              <a href={OFFICIAL_ECOURTS_URL} target="_blank" rel="noopener noreferrer" className="eci-text-button">Official eCourts site<ExternalLink size={14} /></a></div>
            {session.search?.mode === 'candidates' && <div className="eci-methods"><button type="button" aria-pressed={!manual} onClick={() => { setManual(false); setConsent(false); }} disabled={!!busy}>Provider candidates</button><button type="button" aria-pressed={manual} onClick={() => { setManual(true); setConsent(false); }} disabled={!!busy}>Paste record instead</button></div>}
            {manual ? <label>Court record text<textarea aria-label="Court record text" aria-describedby="eci-text-help" value={text} onChange={e => setText(e.target.value)} maxLength={100000} rows={6} placeholder="Paste clearly labelled case details from one official court record" required disabled={!!busy} /><small id="eci-text-help">{text.length.toLocaleString('en-IN')} / 100,000 characters · Plain text only. Unknown values stay blank in the preview.</small></label> :
              <fieldset className="eci-candidates"><legend>Matching cases</legend>{session.search?.candidates.map(item => <label key={item.id}><input type="radio" name="court-candidate" value={item.id} checked={candidate === item.id} onChange={() => setCandidate(item.id)} disabled={!!busy} /><span><strong>{item.label}</strong>{item.cnr_number && <small>{item.cnr_number}</small>}</span></label>)}{!session.search?.candidates.length && <p>No matching candidates returned. Use pasted capture instead.</p>}</fieldset>}
            <label className="eci-consent"><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} disabled={!!busy} /><span>I have permission to use this court record and will verify the captured details.</span></label>
            <button type="submit" className="eci-primary" disabled={!canCapture}>{preview ? 'Replace preview' : 'Prepare preview'}<ArrowRight size={16} /></button>
          </form>}
          {rejected && <section role="alert" className="eci-rejected"><h3>Rejected capture · not applied</h3><p>{preview ? 'The details below relate to the rejected input. Your previous accepted preview is shown separately underneath.' : 'This record was not accepted. Correct the source text or select the matching case.'}</p><ul>{rejected.conflicts.map((conflict, i) => <li key={i}>{conflictMessage(conflict)}</li>)}</ul></section>}
          {preview && <><div className="eci-review-bar"><span>{rejected ? 'Previous accepted record' : 'Review captured details'}</span><button type="button" className="eci-text-button" disabled={!!busy || expired || !!frozenConfirmation} onClick={() => void perform('Refreshing preview…', async signal => { const result = await courtImports.preview(session.id, signal); if (result.preview_version !== session.preview_version) setReviewed(false); setSession({ ...result, search: session.search }); setNotice('Accepted preview refreshed.'); })}><RefreshCw size={14} />Refresh preview</button></div><Preview preview={preview} previous={!!rejected} /></>}
          {preview && session.persistence_enabled && !expired && <>
            {!!session.confirmation_blockers?.length && <div className="eci-notice" role="alert">{session.confirmation_blockers.join(' ')}</div>}
            {!refreshTarget && <ECourtsImportAssignments value={assignment} onChange={changeAssignment} onReady={setChoicesReady} disabled={!!busy || !!frozenConfirmation} />}
            {refreshTarget && session.refresh && <section className="eci-card" aria-label="Court changes"><h2>Review changes before applying</h2><p className="eci-muted">Manual fields, documents and assignments are preserved. Missing court values do not erase existing values.</p>{session.refresh.case_changed && <p role="alert">This case changed since the refresh started. Start a new search and review again.</p>}<table className="w-full text-sm"><thead><tr><th>Field</th><th>Current</th><th>Court record</th><th>Action</th></tr></thead><tbody>{session.refresh.changes.map(change => <tr key={change.field}><td>{change.field.replace(/^court_/, '').replace(/_/g, ' ')}</td><td>{change.before || 'Not provided'}</td><td>{change.after || 'Not provided'}</td><td>{change.apply ? 'Update' : change.reason === 'manual_value_preserved' ? 'Keep manual value' : 'Keep current value'}</td></tr>)}</tbody></table><p className="eci-muted">{session.refresh.calendar_note}</p></section>}
            <label className="eci-consent"><input type="checkbox" aria-label="I reviewed this case preview and its assignments" checked={reviewed} onChange={event => setReviewed(event.target.checked)} disabled={!!busy || !!rejected || !!frozenConfirmation} /><span>{refreshTarget ? 'I reviewed these court changes. Apply the eligible changes to this existing case.' : 'I reviewed this case preview, its source warnings, client and team assignments. Import this record into my case register.'}</span></label>
          </>}
          {frozenConfirmation && <div role="status" className="eci-notice">Confirmation is in progress or its outcome is not yet known. Retry the same {refreshTarget ? 'refresh' : 'import'} request to recover its result; do not change the reviewed details.</div>}
        </>}
      </main>
      <footer className="eci-footer"><p><ShieldCheck size={16} />{refreshTarget ? 'Apply reviewed court fields and synchronize the date-only hearing in the calendar.' : 'Import after reviewing the record and selecting a client. Hearing dates are preserved without calendar events.'}</p><div><button type="button" className="eci-secondary" disabled={!!busy || !!frozenConfirmation} onClick={() => void close()}>{session ? 'Cancel import' : 'Close'}</button><button type="button" className="eci-primary" disabled={!canConfirm} onClick={confirmImport}><Check size={14} />{frozenConfirmation ? (refreshTarget ? 'Retry refresh' : 'Retry import') : (refreshTarget ? 'Apply changes' : 'Import case')}</button></div></footer>
    </div>
  </dialog>;
}
