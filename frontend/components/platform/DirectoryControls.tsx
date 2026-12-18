'use client';

import { Search } from 'lucide-react';
import { TablePageSize, TablePagination } from './ui';

/** Common directory toolbar: search, page size, navigation and full result count. */
export function DirectoryControls({ query, onQueryChange, page, pageCount, total, pageSize, onPageSizeChange, onPageChange }: {
  query: string; onQueryChange: (value: string) => void;
  page: number; pageCount: number; total: number; pageSize: number;
  onPageSizeChange: (value: number) => void; onPageChange: (value: number) => void;
}) {
  return <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 p-4">
    <label className="relative w-full sm:w-64">
      <Search aria-hidden="true" className="absolute left-3 top-2.5 size-4 text-slate-400" />
      <input aria-label="Search records" placeholder="Search records..." value={query} onChange={e => onQueryChange(e.target.value)} className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-900 shadow-sm" />
    </label>
    <div className="flex flex-wrap items-center gap-3">
      <TablePageSize value={pageSize} onChange={onPageSizeChange} />
      <TablePagination page={page} pageCount={pageCount} total={total} onPageChange={onPageChange} />
    </div>
  </div>;
}
