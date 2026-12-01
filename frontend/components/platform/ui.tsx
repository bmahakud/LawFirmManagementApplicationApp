'use client';

import Link from 'next/link';
import { ReactNode, useMemo, useState } from 'react';
import { ArrowRight, Search, Clock, Eye, EyeOff, Hash, CreditCard, Lock, Smartphone, CheckCircle2, ChevronLeft, ChevronRight } from 'lucide-react';

type Tone = 'default' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const toneMap: Record<Tone, string> = {
  default: 'bg-gray-100 text-gray-600 border-gray-200',
  success: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  warning: 'bg-amber-50 text-amber-700 border-amber-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
  neutral: 'bg-gray-50 text-gray-500 border-gray-200',
};

export function classNames(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export function PageSection({
  eyebrow,
  title,
  description,
  actions,
  frameless = false,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
  frameless?: boolean;
}) {
  return (
    <div
      className={classNames(
        'flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between',
        frameless
          ? 'pt-1 advocate:workspace-text-inset'
          : 'workspace-panel'
      )}
    >
      <div className="max-w-3xl">
        {eyebrow ? (
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.18em] text-gray-400">{eyebrow}</p>
        ) : null}
        <h2 className="text-2xl font-bold text-gray-900">{title}</h2>
        {description ? <p className="mt-1 text-sm leading-relaxed text-gray-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
    </div>
  );
}

export function ActionLink({
  href,
  label,
  tone = 'dark',
}: {
  href: string;
  label: string;
  tone?: 'dark' | 'light';
}) {
  return (
    <Link
      href={href}
      className={classNames(
        'inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors',
        tone === 'dark'
          ? 'bg-[#0e2340] advocate:bg-advocate-brand text-white hover:bg-[#1a3a5c] advocate:hover:bg-advocate-brand-hover'
          : 'border border-gray-200 bg-white text-gray-700 hover:bg-gray-50'
      )}
    >
      {label}
      <ArrowRight className="h-4 w-4" />
    </Link>
  );
}

export function MetricCard({
  label,
  value,
  hint,
  accent = '#0e2340',
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: string;
}) {
  return (
    <div className="workspace-panel">
      <div className="mb-4 h-1.5 w-12 rounded-full" style={{ backgroundColor: accent }} />
      <p className="text-sm font-medium text-gray-500">{label}</p>
      <p className="mt-2 text-3xl font-bold text-gray-900">{value}</p>
      {hint ? <p className="mt-2 text-xs text-gray-400">{hint}</p> : null}
    </div>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={classNames('workspace-card overflow-hidden', className)}>
      <div className="flex flex-col gap-3 border-b border-gray-100 px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-sm font-bold text-gray-900">{title}</h3>
          {subtitle ? <p className="mt-1 text-xs text-gray-400">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      <div className="min-w-0 p-4">{children}</div>
    </section>
  );
}

const tablePageSizes = [5, 10, 20, 50];

export function TablePageSize({ value, onChange }: { value: number; onChange: (size: number) => void }) {
  return (
    <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
      Show
      <select aria-label="Rows per page" value={value} onChange={event => onChange(Number(event.target.value))}
        className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-700 focus-visible:outline-2 focus-visible:outline-advocate-brand">
        {tablePageSizes.map(size => <option key={size} value={size}>{size} / page</option>)}
      </select>
    </label>
  );
}

export function TablePagination({ page, pageCount, total, onPageChange, disabled = false }: {
  page: number;
  pageCount: number;
  total: number;
  onPageChange: (page: number) => void;
  disabled?: boolean;
}) {
  const buttonClass = 'rounded-lg border border-slate-200 bg-white p-1.5 shadow-sm transition-all hover:bg-slate-100 disabled:opacity-40';

  return (
    <nav aria-label="Table pagination" className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Previous page" disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)} className={buttonClass}>
          <ChevronLeft aria-hidden="true" className="size-4 text-slate-600" />
        </button>
        <span className="px-2 text-xs font-bold text-slate-600">Page {page} of {pageCount}</span>
        <button type="button" aria-label="Next page" disabled={disabled || page >= pageCount}
          onClick={() => onPageChange(page + 1)} className={buttonClass}>
          <ChevronRight aria-hidden="true" className="size-4 text-slate-600" />
        </button>
      </div>
      <span className="text-xs font-semibold text-slate-400">{total} total</span>
    </nav>
  );
}

export function SearchBar({ placeholder, value, onChange }: { placeholder: string; value?: string; onChange?: (val: string) => void }) {
  return (
    <div className="flex w-full items-center gap-2 rounded-xl border border-gray-100 bg-[#f7f8fa] px-3 py-2 transition-[width] duration-300 sm:w-64 sm:focus-within:w-[45vw] lg:focus-within:w-[40rem]">
      <Search className="h-3.5 w-3.5 shrink-0 text-gray-400" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange?.(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent text-sm text-black font-semibold outline-none placeholder:text-gray-400"
      />
    </div>
  );
}

export function Badge({ label, tone = 'default' }: { label: string; tone?: Tone }) {
  return (
    <span className={classNames('inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-bold', toneMap[tone])}>
      {label}
    </span>
  );
}

export function DetailList({
  items,
  columns = 2,
}: {
  items: Array<{ label: string; value: ReactNode }>;
  columns?: 1 | 2 | 3;
}) {
  const gridClass = columns === 3
    ? "grid-cols-2 lg:grid-cols-3"
    : columns === 2
      ? "grid-cols-1 md:grid-cols-2"
      : "grid-cols-1";

  return (
    <div className={classNames("grid gap-x-4 gap-y-3", gridClass)}>
      {items.map((item, idx) => (
        <div key={idx} className="min-w-0 space-y-0.5">
          <p className="text-xs font-medium leading-snug text-gray-500">{item.label}</p>
          <div className="break-words text-sm leading-snug">{item.value}</div>
        </div>
      ))}
    </div>
  );
}

export function Timeline({
  items,
}: {
  items: Array<{ title: string; subtitle: string; tone?: Tone }>;
}) {
  return (
    <div className="workspace-stack">
      {items.map((item, index) => (
        <div key={`${item.title}-${index}`} className="flex gap-4">
          <div className="flex w-6 flex-col items-center">
            <span className={classNames('h-3 w-3 rounded-full border', toneMap[item.tone ?? 'default'])} />
            {index < items.length - 1 ? <span className="mt-1 h-full w-px bg-gray-200" /> : null}
          </div>
          <div className="pb-4">
            <p className="text-sm font-semibold text-gray-800">{item.title}</p>
            <p className="mt-1 text-xs text-gray-400">{item.subtitle}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function ActivityFeed({
  items,
}: {
  items: Array<{ actor: string; action: string; time: string }>;
}) {
  return (
    <div className="space-y-3">
      {items.map((item, index) => (
        <div key={`${item.actor}-${index}`} className="rounded-xl border border-gray-100 bg-[#f7f8fa] p-4">
          <p className="text-sm font-semibold text-gray-800">
            {item.actor}
            <span className="font-normal text-gray-600"> {item.action}</span>
          </p>
          <p className="mt-1 text-xs text-gray-400">{item.time}</p>
        </div>
      ))}
    </div>
  );
}

export function DocumentHistory({
  rows,
  viewBase,
}: {
  rows: Array<{ name: string; type: string; version: string; uploadedBy: string; date: string }>;
  viewBase?: string;
}) {
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 5;

  const filteredRows = useMemo(
    () =>
      rows
        .map((row, index) => ({ ...row, rowId: index + 1 }))
        .filter((row) =>
          [row.name, row.type, row.version, row.uploadedBy, row.date].some((value) =>
            value.toLowerCase().includes(query.toLowerCase())
          )
        ),
    [query, rows]
  );

  const pageCount = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, pageCount);
  const pagedRows = filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);

  return (
    <div className="workspace-stack">
      <div className="flex w-full items-center gap-2 rounded-xl border border-gray-100 bg-[#f7f8fa] px-3 py-2 transition-[width] duration-300 sm:w-64 sm:focus-within:w-[45vw] lg:focus-within:w-[40rem]">
        <Search className="h-3.5 w-3.5 shrink-0 text-gray-400" />
        <input
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder="Search documents..."
          className="w-full bg-transparent text-sm text-black font-semibold outline-none placeholder:text-gray-400"
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left">
          <thead>
            <tr className="border-b border-gray-100 bg-[#f7f8fa]">
              {['Sl. No', 'Document', 'Type', 'Version', 'Uploaded By', 'Date', 'View'].map((head) => (
                <th key={head} className="px-4 py-3 text-[10px] font-bold uppercase tracking-[0.14em] text-gray-400">
                  {head}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {pagedRows.map((row, index) => (
              <tr key={`${row.name}-${row.version}`}>
                <td className="px-4 py-4 text-sm font-semibold text-gray-700">{(safePage - 1) * pageSize + index + 1}</td>
                <td className="px-4 py-4 text-sm font-semibold text-gray-800">{row.name}</td>
                <td className="px-4 py-4 text-sm text-gray-500">{row.type}</td>
                <td className="px-4 py-4 text-sm text-gray-500">{row.version}</td>
                <td className="px-4 py-4 text-sm text-gray-500">{row.uploadedBy}</td>
                <td className="px-4 py-4 text-sm text-gray-500">{row.date}</td>
                <td className="px-4 py-4">
                  {viewBase ? (
                    <Link href={`${viewBase}/${row.rowId}`} className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-[#0e2340] advocate:text-advocate-brand hover:bg-gray-50">
                      View
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : (
                    <button className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-[#0e2340] advocate:text-advocate-brand hover:bg-gray-50">
                      View
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-gray-100 pt-3">
        <p className="text-xs text-gray-400">Showing {pagedRows.length} of {filteredRows.length} entries</p>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
          >
            Prev
          </button>
          <span className="text-xs font-semibold text-gray-500">{safePage} / {pageCount}</span>
          <button
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            className="rounded-lg border border-gray-200 px-3 py-1.5 text-xs font-semibold text-gray-600 hover:bg-gray-50"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}

export function SimpleTabs({ tabs, onClick }: { tabs: { label: string; active?: boolean }[]; onClick?: (label: string) => void }) {
  return (
    <div className="flex gap-4 border-b border-gray-100 pb-2">
      {tabs.map((tab) => (
        <button
          key={tab.label}
          onClick={() => onClick?.(tab.label)}
          className={classNames(
            'px-1 py-2 text-sm font-semibold transition-colors',
            tab.active
              ? 'border-b-2 border-[#0e2340] advocate:border-advocate-brand text-[#0e2340] advocate:text-advocate-brand'
              : 'text-gray-400 hover:text-gray-600'
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function ComingSoonMask({ title = "Coming Soon", message = "This feature is currently under development." }: { title?: string; message?: string }) {
  return (
    <div className="relative overflow-hidden workspace-card">
      <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-white/20 backdrop-blur-[2px] p-8 text-center">
        <div className="rounded-2xl bg-white/90 p-8 shadow-2xl border border-gray-100 flex flex-col items-center gap-4 max-w-sm">
          <div className="w-16 h-16 rounded-full bg-gray-50 flex items-center justify-center">
            <Clock className="w-8 h-8 text-gray-400" />
          </div>
          <div>
            <h3 className="text-xl font-bold text-gray-900">{title}</h3>
            <p className="mt-2 text-sm text-gray-500 font-medium">
              {message}
            </p>
          </div>
          <div className="mt-4 px-4 py-1.5 rounded-full bg-[#0e2340] advocate:bg-advocate-brand text-white text-[10px] font-bold uppercase tracking-widest">
            En route
          </div>
        </div>
      </div>

      {/* Background Skeleton Content */}
      <div className="p-8 opacity-20 pointer-events-none filter grayscale">
        <div className="flex justify-between items-center mb-8">
          <div className="h-8 w-48 bg-gray-200 rounded-lg animate-pulse" />
          <div className="h-10 w-32 bg-gray-200 rounded-lg animate-pulse" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
          {[1, 2, 3, 4].map(i => <div key={i} className="h-32 bg-gray-100 rounded-2xl animate-pulse" />)}
        </div>
        <div className="space-y-4">
          {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-12 bg-gray-50 rounded-xl" />)}
        </div>
      </div>
    </div>
  );
}

export function FormGrid({
  fields,
  columns = 2,
}: {
  fields: Array<{ label: string; placeholder: string; type?: string; wide?: boolean }>;
  columns?: 2 | 3;
}) {
  return (
    <div className={classNames('grid gap-4', columns === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
      {fields.map((field) => (
        <div key={`${field.label}-${field.placeholder}`} className={field.wide ? 'md:col-span-2' : ''}>
          <label className="mb-1.5 block text-xs font-semibold uppercase tracking-[0.12em] text-gray-400">
            {field.label}
          </label>
          {field.type === 'textarea' ? (
            <textarea
              placeholder={field.placeholder}
              rows={4}
              className="w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 py-3 text-sm text-black font-semibold outline-none placeholder:text-gray-400"
            />
          ) : (
            <input
              type={field.type ?? 'text'}
              placeholder={field.placeholder}
              className="h-11 w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 text-sm text-black font-semibold outline-none placeholder:text-gray-400"
            />
          )}
        </div>
      ))}
    </div>
  );
}

export function SplitPanels({
  left,
  right,
}: {
  left: ReactNode;
  right: ReactNode;
}) {
  return <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">{left}{right}</div>;
}

export function RecoveryCard({
  title,
  body,
  href,
  label,
}: {
  title: string;
  body: string;
  href: string;
  label: string;
}) {
  return (
    <div className="mx-auto max-w-2xl p-10 text-center workspace-card">
      <p className="text-xs font-bold uppercase tracking-[0.2em] text-gray-400">Page Not Found</p>
      <h1 className="mt-3 text-3xl font-bold text-gray-900">{title}</h1>
      <p className="mt-4 text-sm leading-6 text-gray-500">{body}</p>
      <div className="mt-8">
        <ActionLink href={href} label={label} />
      </div>
    </div>
  );
}

export function PasswordInput({
  value,
  onChange,
  placeholder = '••••••••',
  required = false,
  className,
  autoComplete,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
  autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative group">
      <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-hover:text-gray-500 transition-colors" />
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        placeholder={placeholder}
        autoComplete={autoComplete}
        className={classNames(
          "h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 pl-11 pr-12 text-sm text-gray-800 font-semibold outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5 transition-all text-black",
          className
        )}
      />
      <button
        type="button"
        onClick={() => setShow(!show)}
        className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-lg hover:bg-gray-200/50 text-gray-400 hover:text-gray-600 transition-all"
      >
        {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
}

export function PhoneInput({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
}) {
  const handleFormat = (val: string) => {
    // Keep only digits and limit to 10
    const clean = val.replace(/\D/g, '').slice(0, 10);
    onChange(clean);
  };

  const isComplete = value.replace(/\D/g, '').length === 10;

  return (
    <div className="relative group">
      {/* India Flag & Prefix */}
      <div className="absolute left-4 top-1/2 -translate-y-1/2 flex items-center gap-1.5 border-r border-gray-100 pr-3 mr-3 pointer-events-none">
        <span className="text-base">🇮🇳</span>
        <span className="text-xs font-bold text-gray-400">+91</span>
      </div>

      <input
        type="text"
        value={value}
        onChange={(e) => handleFormat(e.target.value)}
        placeholder="98765 43210"
        maxLength={10}
        className={classNames(
          "h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 pl-[84px] pr-10 text-sm text-gray-800 font-semibold outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5 transition-all shadow-sm shadow-[#0e2340]/[0.02] text-black",
          isComplete ? "border-emerald-500/30 bg-emerald-50/5" : "",
          className
        )}
      />

      {/* Success/Status Indicator */}
      {isComplete ? (
        <CheckCircle2 className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-500" />
      ) : (
        <Smartphone className={classNames(
          "absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 transition-colors",
          value.length > 0 ? "text-gray-400" : "text-gray-300"
        )} />
      )}
    </div>
  );
}

export function AadharInput({
  value,
  onChange,
  className,
  disabled,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  disabled?: boolean;
}) {
  const handleFormat = (val: string) => {
    // Keep only digits
    const clean = val.replace(/\D/g, '').slice(0, 12);
    // Add spaces every 4 digits
    const formatted = clean.replace(/(\d{4})(?=\d)/g, '$1 ');
    onChange(formatted);
  };

  return (
    <div className="relative group">
      <Hash className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-hover:text-gray-500" />
      <input
        type="text"
        value={value}
        onChange={(e) => handleFormat(e.target.value)}
        placeholder="XXXX XXXX XXXX"
        disabled={disabled}
        maxLength={14} // 12 digits + 2 spaces
        className={classNames(
          "h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 pl-11 px-4 text-sm text-gray-800 font-semibold outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5 transition-all shadow-sm shadow-[#0e2340]/[0.02] text-black",
          disabled ? "opacity-70 cursor-not-allowed bg-gray-100" : "",
          className
        )}
      />
    </div>
  );
}

export function PANInput({
  value,
  onChange,
  className,
  disabled,
}: {
  value: string;
  onChange: (val: string) => void;
  className?: string;
  disabled?: boolean;
}) {
  const handleFormat = (val: string) => {
    const uppercase = val.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10);
    onChange(uppercase);
  };

  return (
    <div className="relative group">
      <CreditCard className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-hover:text-gray-500" />
      <input
        type="text"
        value={value}
        onChange={(e) => handleFormat(e.target.value)}
        placeholder="ABCDE1234F"
        disabled={disabled}
        maxLength={10}
        className={classNames(
          "h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 pl-11 px-4 text-sm text-gray-800 font-semibold outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5 transition-all shadow-sm shadow-[#0e2340]/[0.02] text-black",
          disabled ? "opacity-70 cursor-not-allowed bg-gray-100" : "",
          className
        )}
      />
    </div>
  );
}
