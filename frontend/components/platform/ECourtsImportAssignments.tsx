'use client';

import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import { courtImports, type CourtAssignment, type CourtSelections } from '@/lib/ecourts-import';

export default function ECourtsImportAssignments({ value, onChange, disabled, onReady, assignmentOnly = false }: {
  value: CourtAssignment; onChange: Dispatch<SetStateAction<CourtAssignment>>; disabled: boolean; onReady: (ready: boolean) => void; assignmentOnly?: boolean;
}) {
  const [options, setOptions] = useState<CourtSelections | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    onReady(false);
    void courtImports.selections(value.branch_id, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setOptions(data); setError(''); onReady(true);
      if (!assignmentOnly) onChange(previous => ({ ...previous,
        branch_id: data.branch_locked ? data.branch_id || '' : previous.branch_id,
        client_id: data.clients.some(row => row.id === previous.client_id) ? previous.client_id : '',
        assigned_advocate_id: data.advocate_locked ? data.default_advocate_id || ''
          : data.advocates.some(row => row.id === previous.assigned_advocate_id) ? previous.assigned_advocate_id : '',
        assigned_paralegal_id: data.paralegals.some(row => row.id === previous.assigned_paralegal_id) ? previous.assigned_paralegal_id : '',
      }));
    }).catch(() => { if (!controller.signal.aborted) { setError('Unable to load authorized client and team choices. Retry before importing.'); onReady(false); } });
    return () => controller.abort();
  }, [value.branch_id, onChange, onReady, retry, assignmentOnly]);
  const update = (field: keyof CourtAssignment, entry: string) => onChange(previous => ({ ...previous, [field]: entry }));
  const select = (label: string, field: keyof CourtAssignment, rows: { id: string; label: string }[], empty: string, locked = false) =>
    <label>{label}<select aria-label={label} value={value[field]} disabled={disabled || locked} onChange={event => update(field, event.target.value)}>
      <option value="">{empty}</option>{value[field] && !rows.some(row => row.id === value[field]) && <option value={value[field]}>Current assignment</option>}{rows.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
    </select></label>;
  return <section className="eci-card eci-capture" aria-label="Import client and assignments">
    <div className="eci-section-heading"><div><h2>Client & team assignment</h2><p>Add or change the client and team for this imported case. These details can be assigned later.</p></div></div>
    {error ? <div role="alert" className="eci-error">{error}<button type="button" className="eci-text-button" onClick={() => setRetry(n => n + 1)}>Retry choices</button></div> : !options ? <p role="status">Loading authorized choices…</p> : <div className="eci-form-grid">
      <label>Firm branch<select aria-label="Firm branch" value={value.branch_id} disabled={disabled || options.branch_locked} onChange={event => onChange(previous => ({ ...previous, branch_id: event.target.value, client_id: '', assigned_advocate_id: '', assigned_paralegal_id: '' }))}>
        <option value="">No branch assigned</option>{value.branch_id && !options.branches.some(row => row.id === value.branch_id) && <option value={value.branch_id}>Current branch</option>}{options.branches.map(row => <option key={row.id} value={row.id}>{row.label}</option>)}
      </select><small>{options.branch_locked ? 'Your active branch context is enforced by the server.' : 'Choose a branch to narrow eligible clients and team members.'}</small></label>
      {select('Existing client', 'client_id', options.clients, 'Select an existing client')}
      {!assignmentOnly && <label>Representing party<select aria-label="Representing party" value={value.representing} disabled={disabled} onChange={event => update('representing', event.target.value)}>
        <option value="">Select representing party</option><option value="petitioner">Petitioner / complainant</option><option value="respondent">Respondent / accused</option>
      </select></label>}
      {select('Assigned advocate', 'assigned_advocate_id', options.advocates, 'Unassigned', options.advocate_locked)}
      {select('Assigned paralegal (optional)', 'assigned_paralegal_id', options.paralegals, 'No paralegal assigned')}
      {!assignmentOnly && <label>Internal advocate reference (optional)<input aria-label="Internal advocate reference" value={value.internal_reference} maxLength={100} disabled={disabled} onChange={event => update('internal_reference', event.target.value)} /><small>Separate from the official court case number.</small></label>}
      {!options.clients.length && <p className="eci-muted eci-wide">No eligible clients are available. You can keep this case unassigned and add a client through client management later.</p>}
    </div>}
  </section>;
}
