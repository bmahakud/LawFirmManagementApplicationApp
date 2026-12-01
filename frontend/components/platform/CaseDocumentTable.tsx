'use client';

import { useState, type ReactNode } from 'react';
import {
  CheckCircle, ChevronLeft, ChevronRight, Clock, Download, Eye, FileText,
  Loader2, Search, Trash2,
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { customFetch } from '@/lib/fetch';

type CaseDocument = {
  id: string;
  title: string;
  type: string;
  createdAt: string;
  createdBy?: string;
  description?: ReactNode;
  annexure?: ReactNode;
  status: 'draft' | 'finalized' | 'signed';
  onOpen: () => void;
  onFinalize?: () => void;
  onDelete?: () => void;
  isFinalizing?: boolean;
  downloadEndpoint: string;
};

type Props = {
  label: string;
  rows: CaseDocument[];
  total: number;
  search: string;
  onSearch: (value: string) => void;
  page: number;
  pages: number;
  pageSize: number;
  onPage: (value: number) => void;
  onPageSize: (value: number) => void;
  emptyMessage: string;
};

const buttonStyle = 'inline-flex h-8 w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

function RowActions({ row }: { row: CaseDocument }) {
  const [downloading, setDownloading] = useState(false);

  async function download() {
    setDownloading(true);
    try {
      const response = await customFetch(row.downloadEndpoint);
      if (!response.ok) throw new Error('PDF download failed');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a');
      link.href = url;
      link.download = `${row.title.replace(/[\\/:*?"<>|]/g, '_') || 'Document'}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      toast.error('Could not download the PDF');
    } finally {
      setDownloading(false);
    }
  }

  const finalize = row.status === 'draft' ? row.onFinalize : undefined;

  return (
    <div className={`grid items-center justify-end gap-1.5 ${finalize
      ? 'grid-cols-[4rem_6.5rem_6.5rem_5.5rem]'
      : 'grid-cols-[4rem_6.5rem_5.5rem]'}`}>
      <button type="button" onClick={row.onOpen} className={`${buttonStyle} border-purple-200 bg-purple-50 text-purple-800 hover:bg-purple-100 advocate:advocate-action-secondary`}>
        <Eye className="size-3.5" /> Open
      </button>
      {finalize && (
        <button
          type="button"
          onClick={finalize}
          disabled={row.isFinalizing}
          className={`${buttonStyle} border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800 advocate:border-advocate-success advocate:bg-advocate-success advocate:hover:border-advocate-success-hover advocate:hover:bg-advocate-success-hover`}
        >
          {row.isFinalizing ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle className="size-3.5" />}
          Finalize
        </button>
      )}
      <button
        type="button"
        onClick={download}
        disabled={downloading || row.isFinalizing}
        className={`${buttonStyle} border-gray-200 text-slate-700 hover:bg-gray-50 advocate:advocate-action-secondary`}
      >
        {downloading ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />} Download
      </button>
      <div>
        {row.onDelete && (
          <button
            type="button"
            onClick={row.onDelete}
            disabled={row.isFinalizing}
            className={`${buttonStyle} border-red-200 bg-red-50/50 text-red-700 hover:bg-red-100 advocate:border-advocate-danger-border advocate:bg-advocate-danger-surface advocate:text-advocate-danger-ink advocate:hover:bg-advocate-danger-tint`}
          >
            <Trash2 className="size-3.5" /> Delete
          </button>
        )}
      </div>
    </div>
  );
}

const headers = ['SL. NO', 'Document Title', 'Document Type', 'Annexure', 'Uploaded By', 'Status', 'Actions'];

const statusBadge = {
  draft: { icon: Clock, label: 'Draft', style: 'border-amber-200 bg-amber-50 text-amber-800' },
  finalized: { icon: CheckCircle, label: 'Finalized', style: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  signed: { icon: CheckCircle, label: 'Signed', style: 'border-blue-200 bg-blue-50 text-blue-800 advocate:border-advocate-success-border advocate:bg-advocate-success-surface advocate:text-advocate-success-ink' },
} as const;

export default function CaseDocumentTable({
  label, rows, total, search, onSearch, page, pages, pageSize, onPage, onPageSize, emptyMessage,
}: Props) {
  return (
    <div className="overflow-hidden workspace-card">
      <div className="flex flex-col justify-between gap-3 border-b border-gray-100 px-4 py-3 sm:flex-row sm:items-center">
        <div className="relative w-full max-w-xs">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            aria-label={`Search ${label.toLowerCase()}`}
            placeholder="Search records..."
            value={search}
            onChange={event => onSearch(event.target.value)}
            className="w-full rounded-xl border border-gray-200 bg-gray-50 py-2 pl-10 pr-4 text-xs font-semibold text-gray-900 placeholder:text-gray-400 focus:border-purple-300 focus:bg-white focus:outline-none focus:ring-4 focus:ring-purple-500/5"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-medium text-gray-500">
          <label className="flex items-center gap-1.5">
            <span className="text-gray-400">Show</span>
            <select
              value={pageSize}
              onChange={event => onPageSize(Number(event.target.value))}
              className="rounded-lg border border-gray-200 bg-gray-50 px-2 py-1 text-xs font-bold text-gray-700"
            >
              {[5, 10, 20, 50].map(size => <option key={size} value={size}>{size} / page</option>)}
            </select>
          </label>
          <button type="button" aria-label="Previous page" onClick={() => onPage(page - 1)} disabled={page <= 1} className="rounded-lg border border-gray-200 p-1.5 hover:bg-gray-50 disabled:opacity-30">
            <ChevronLeft className="size-4" />
          </button>
          <span>Page {page} of {pages}</span>
          <button type="button" aria-label="Next page" onClick={() => onPage(page + 1)} disabled={page >= pages} className="rounded-lg border border-gray-200 p-1.5 hover:bg-gray-50 disabled:opacity-30">
            <ChevronRight className="size-4" />
          </button>
          <span className="text-gray-400">({total} total)</span>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table aria-label={label} className="w-full min-w-[76rem] table-fixed border-collapse text-left">
          <colgroup>
            <col className="w-24" />
            <col />
            <col className="w-[12%]" />
            <col className="w-[8%]" />
            <col className="w-[10%]" />
            <col className="w-[8%]" />
            <col className="w-[27rem]" />
          </colgroup>
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/70 text-[10px] font-bold uppercase tracking-wider text-gray-500">
              {headers.map(header => <th key={header} scope="col" className="px-4 py-3.5 first:px-6 last:px-6 last:text-right">{header}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-sm">
            {rows.length === 0 && (
              <tr><td colSpan={headers.length} className="py-8 text-center text-xs text-gray-500">{emptyMessage}</td></tr>
            )}
            {rows.map((row, index) => {
              const date = row.createdAt ? new Date(row.createdAt).toLocaleDateString() : '';
              const { icon: StatusIcon, label: status, style } = statusBadge[row.status];
              return (
                <tr key={row.id} className="bg-white transition-colors hover:bg-slate-50/80">
                  <td className="px-6 py-4 text-xs font-semibold text-gray-500">{(page - 1) * pageSize + index + 1}</td>
                  <td className="px-4 py-4">
                    <button type="button" onClick={row.onOpen} title={row.title} className="flex max-w-full items-center gap-2 text-left font-bold text-gray-900 hover:text-purple-700">
                      <FileText className="size-4 shrink-0 text-purple-600" />
                      <span className="truncate">{row.title}</span>
                    </button>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-gray-500">
                      {date && <span className="shrink-0">Created {date}</span>}
                      {row.description && <span className="truncate">{row.description}</span>}
                    </div>
                  </td>
                  <td className="px-4 py-4">
                    <span title={row.type} className="inline-block max-w-full truncate rounded-md bg-purple-100/60 px-2 py-0.5 align-middle text-xs font-bold text-purple-800">{row.type}</span>
                  </td>
                  <td className="px-4 py-4 text-xs font-semibold">{row.annexure ?? <span className="text-gray-400">—</span>}</td>
                  <td className="px-4 py-4 text-xs">
                    <span className="block truncate font-bold text-gray-900" title={row.createdBy}>{row.createdBy || 'Advocate'}</span>
                    <span className="mt-0.5 block text-gray-500">{date || '—'}</span>
                  </td>
                  <td className="px-4 py-4">
                    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-0.5 text-xs font-semibold ${style}`}>
                      <StatusIcon className="size-3.5" /> {status}
                    </span>
                  </td>
                  <td className="px-6 py-4"><RowActions row={row} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
