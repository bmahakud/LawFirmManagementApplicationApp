'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowUpRight, ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';
import InvoiceViewModal from '@/components/InvoiceViewModal';
import { API } from '@/lib/api';
import { customFetch } from '@/lib/fetch';
import type { TimeEntry } from '@/hooks/useTimeEntries';

type Invoice = {
  id: string;
  invoice_number: string;
  invoice_date: string;
  total_amount: string;
  paid_amount: string;
  balance_due: string;
  status: string;
};

type RecordsPage = { results: (Invoice | TimeEntry)[]; next: string | null };

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });

export default function CaseBillingPanel({ caseId, billingHref, summary }: {
  caseId: string;
  billingHref: string;
  summary: { label: string; value: string }[];
}) {
  const [section, setSection] = useState<'invoices' | 'time'>('invoices');
  const [page, setPage] = useState(1);
  const [records, setRecords] = useState<RecordsPage | null>(null);
  const [error, setError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [invoiceDetail, setInvoiceDetail] = useState(null);
  const [invoiceError, setInvoiceError] = useState(false);
  const isInvoices = section === 'invoices';

  useEffect(() => {
    const controller = new AbortController();
    setRecords(null);
    setError(false);
    const endpoint = isInvoices ? API.BILLING.INVOICES.LIST : API.BILLING.TIME_ENTRIES.LIST;
    const query = new URLSearchParams({ case: caseId, page: String(page), ordering: isInvoices ? '-invoice_date' : '-date' });

    async function load() {
      try {
        const res = await customFetch(`${endpoint}?${query}`, { signal: controller.signal });
        if (!res.ok) throw new Error('Billing records unavailable');
        const data = await res.json();
        if (!controller.signal.aborted) {
          setRecords(Array.isArray(data) ? { results: data, next: null } : data);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }

    void load();
    return () => controller.abort();
  }, [caseId, isInvoices, page, refresh]);

  useEffect(() => {
    if (!invoice) return;
    const controller = new AbortController();
    setInvoiceDetail(null);
    setInvoiceError(false);
    async function loadInvoice(id: string) {
      try {
        const res = await customFetch(API.BILLING.INVOICES.DETAIL(id), { signal: controller.signal });
        if (!res.ok) throw new Error('Invoice unavailable');
        const data = await res.json();
        if (!controller.signal.aborted) setInvoiceDetail(data);
      } catch {
        if (!controller.signal.aborted) setInvoiceError(true);
      }
    }

    void loadInvoice(invoice.id);
    return () => controller.abort();
  }, [invoice]);

  return (
    <div className="workspace-stack">
      <section className="workspace-panel">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-slate-900">Case Billing</h2>
          <Link href={billingHref} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-advocate-brand-ink hover:bg-slate-50">
            Time &amp; Billing <ArrowUpRight className="size-4" />
          </Link>
        </div>
        <dl className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {summary.map(({ label, value }) => (
            <div key={label} className="min-w-0 rounded-lg border border-gray-100 bg-slate-50 p-3">
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="mt-1 break-words text-sm font-semibold text-slate-900">{value}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="overflow-hidden workspace-card">
        <nav aria-label="Case billing records" className="flex gap-1 border-b border-gray-100 p-2">
          {(['invoices', 'time'] as const).map(item => (
            <button
              key={item}
              type="button"
              aria-pressed={item === section}
              onClick={() => {
                if (item === section) return;
                setRecords(null);
                setError(false);
                setSection(item);
                setPage(1);
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium ${item === section ? 'bg-advocate-brand-tint text-advocate-brand-ink' : 'text-slate-600 hover:bg-slate-50'}`}
            >
              {item === 'invoices' ? 'Invoices' : 'Time Entries'}
            </button>
          ))}
        </nav>
        {invoiceError && (
          <p role="alert" className="border-b border-red-100 bg-red-50 px-4 py-3 text-sm text-red-800">The invoice could not be opened.</p>
        )}
        {error ? (
          <div role="alert" className="flex items-center gap-3 p-5 text-sm text-slate-700">
            Billing records could not be loaded.
            <button type="button" onClick={() => setRefresh(value => value + 1)} className="font-semibold text-advocate-brand-ink underline">Try again</button>
          </div>
        ) : !records ? (
          <div role="status" className="flex items-center gap-2 p-5 text-sm text-slate-600"><Loader2 className="size-4 animate-spin" /> Loading billing records…</div>
        ) : !records.results.length ? (
          <p className="p-5 text-sm text-slate-600">No {isInvoices ? 'invoices' : 'time entries'} recorded for this case.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-100 bg-slate-50 text-xs text-slate-600">
                <tr>
                  {(isInvoices ? ['Invoice', 'Date', 'Amount', 'Paid', 'Due', 'Status'] : ['Activity', 'Date', 'Logged by', 'Hours', 'Amount', 'Status']).map(label =>
                    <th key={label} scope="col" className="whitespace-nowrap px-4 py-3 font-semibold">{label}</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {records.results.map(record => 'invoice_number' in record ? (
                  <tr key={record.id}>
                    <td className="px-4 py-3">
                      <button type="button" onClick={() => { setInvoiceDetail(null); setInvoiceError(false); setInvoice(record); }} className="whitespace-nowrap font-semibold text-advocate-brand-ink hover:underline">{record.invoice_number}</button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{date.format(new Date(record.invoice_date))}</td>
                    <td className="whitespace-nowrap px-4 py-3">{money.format(Number(record.total_amount))}</td>
                    <td className="whitespace-nowrap px-4 py-3">{money.format(Number(record.paid_amount))}</td>
                    <td className="whitespace-nowrap px-4 py-3">{money.format(Number(record.balance_due))}</td>
                    <td className="whitespace-nowrap px-4 py-3 capitalize">{record.status.replaceAll('_', ' ')}</td>
                  </tr>
                ) : (
                  <tr key={record.id}>
                    <td className="px-4 py-3 font-medium text-slate-900">{record.description || record.activity_type.replaceAll('_', ' ')}</td>
                    <td className="whitespace-nowrap px-4 py-3">{date.format(new Date(record.date))}</td>
                    <td className="px-4 py-3">{record.user_name || '—'}</td>
                    <td className="whitespace-nowrap px-4 py-3">{record.hours}</td>
                    <td className="whitespace-nowrap px-4 py-3">{money.format(Number(record.amount))}</td>
                    <td className="whitespace-nowrap px-4 py-3 capitalize">{record.status.replaceAll('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {records && (page > 1 || records.next) && (
          <div className="flex items-center justify-end gap-2 border-t border-gray-100 px-4 py-2 text-sm text-slate-600">
            <button type="button" onClick={() => setPage(current => current - 1)} disabled={page === 1} aria-label="Previous billing page" className="rounded p-1 hover:bg-slate-100 disabled:opacity-40"><ChevronLeft className="size-4" /></button>
            <span>Page {page}</span>
            <button type="button" onClick={() => setPage(current => current + 1)} disabled={!records.next} aria-label="Next billing page" className="rounded p-1 hover:bg-slate-100 disabled:opacity-40"><ChevronRight className="size-4" /></button>
          </div>
        )}
      </section>
      {invoice && !invoiceError && (
        <InvoiceViewModal invoice={invoiceDetail || invoice} loading={!invoiceDetail} type="client" onClose={() => { setInvoice(null); setInvoiceDetail(null); }} />
      )}
    </div>
  );
}
