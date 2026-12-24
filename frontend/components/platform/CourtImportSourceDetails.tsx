'use client';

import { courtDate, type CourtPreview } from '@/lib/ecourts-import';

export type CourtSourceDetails = { source_mode: string; captured_at: string; imported_at: string; original_court_fields: CourtPreview; latest_court_fields?: CourtPreview | null; refreshed_at?: string | null; refresh_metadata?: { calendar_note?: string; mapping_issues?: string[] } };

export default function CourtImportSourceDetails({ source }: { source: CourtSourceDetails }) {
  const record = source.latest_court_fields || source.original_court_fields;
  return <details className="workspace-card mt-4 p-5" open>
    <summary className="cursor-pointer text-sm font-semibold text-slate-800">Imported court record · source details</summary>
    {source.refreshed_at && <p className="mt-2 text-xs text-slate-500">Last reviewed refresh: {new Date(source.refreshed_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST. The original import snapshot is retained.</p>}
    <p className="mt-2 text-xs text-slate-500">Original import: {source.source_mode === 'pasted_plain_text' ? 'User-pasted court record' : 'Connected court-data provider'} · Captured {new Date(source.captured_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST. Review against the official court record.</p>
    {!!source.refresh_metadata?.mapping_issues?.length && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><p className="font-semibold">Court mapping needs review</p><ul className="mt-2 list-disc space-y-1 pl-4">{source.refresh_metadata.mapping_issues.map(issue => <li key={issue}>{issue}</li>)}</ul></div>}
    <dl className="mt-4 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
      {[
        ['Petitioners (complete)', record.parties.petitioners], ['Respondents (complete)', record.parties.respondents],
        ['Petitioner advocates', record.parties.petitioner_advocates], ['Respondent advocates', record.parties.respondent_advocates],
        ['Bench', record.court.bench], ['Judges', record.court.judges], ['Source case status', record.status.case_status],
        ['Source stage', record.status.stage], ['Filed document metadata', record.filed_documents], ['Interlocutory applications', record.interlocutory_applications], ['Filing number', record.identifiers.filing_number],
        ['Registration number', record.identifiers.registration_number], ['Registration date', courtDate(record.identifiers.registration_date)],
        ['Previous hearing (date only)', courtDate(record.hearing_dates.previous_hearing_date)],
        ['Next hearing (date only)', courtDate(record.hearing_dates.next_hearing_date)],
        ['Listing date (separate)', courtDate(record.hearing_dates.listing_date)], ['Acts', record.provisions.acts], ['Sections', record.provisions.sections],
      ].map(([label, value], index) => <div key={index}><dt className="mb-1 text-xs text-slate-500">{label}</dt><dd className="break-words font-medium text-slate-800">{Array.isArray(value) ? <ul>{value.map((name, i) => <li key={i}>{name}</li>)}</ul> : value || 'Not provided'}</dd></div>)}
    </dl>
    <div className="mt-4 grid gap-4 sm:grid-cols-2">{[['Available hearing history', record.hearing_history], ['Available order metadata', record.orders]].map(([label, entries], i) => <section key={i}><h3 className="text-sm font-semibold">{label}</h3>{Array.isArray(entries) ? <ul className="mt-2 text-sm">{entries.map((entry, j) => <li key={j}>{entry}</li>)}</ul> : <p className="mt-2 text-xs text-slate-500">Not provided</p>}</section>)}</div>
    <p className="mt-4 text-xs text-slate-500">{source.refresh_metadata?.calendar_note || 'Court hearing dates are stored without invented times. Refresh to review updates and synchronize the next date.'}</p>
  </details>;
}
