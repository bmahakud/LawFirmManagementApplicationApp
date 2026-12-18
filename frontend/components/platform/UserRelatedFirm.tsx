'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Building2, ArrowUpRight, Loader2 } from 'lucide-react';
import { API } from '@/lib/api';
import { customFetch } from '@/lib/fetch';

export default function UserRelatedFirm({ firmId, name }: { firmId?: string; name?: string }) {
  const [firm, setFirm] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!firmId) return;
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setFirm(null);
    customFetch(API.FIRMS.DETAIL(firmId), { signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error('Could not load the associated law firm.');
      const data = await response.json();
      if (!controller.signal.aborted) setFirm(data);
    }).catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [firmId]);

  return <section aria-label="Associated law firm" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-slate-50 text-slate-600"><Building2 size={18} /></span><div><h2 className="text-sm font-semibold text-slate-900">Associated law firm</h2><p className="mt-0.5 text-xs text-slate-500">Law firm managed by this Firm Owner</p></div></div>
      {firmId && <Link href={`/platform-owner/firms/${firmId}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#0e2340] hover:bg-slate-50">View law firm<ArrowUpRight size={14} /></Link>}
    </div>
    {!firmId ? <p className="p-5 text-sm text-slate-500">No law firm assigned to this account.</p> : loading ? <p role="status" className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />Loading firm details…</p> : error ? <p role="alert" className="p-5 text-sm text-red-600">{error}</p> : firm && <div className="p-5">
      <div className="mb-5 flex flex-wrap items-center gap-3"><h3 className="text-base font-semibold text-slate-900">{firm.firm_name || name}</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${firm.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{firm.is_active ? 'Active firm' : 'Inactive firm'}</span></div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">{[
        ['Firm code', firm.firm_code], ['Email', firm.email], ['Phone', firm.phone_number],
        ['Location', [firm.city, firm.state, firm.country].filter(Boolean).join(', ')],
        ['Subscription plan', firm.subscription_type], ['Subscription status', typeof firm.subscription_status === 'object' ? firm.subscription_status?.status : firm.subscription_status],
        ['Branches', firm.current_branch_count ?? firm.branches?.length ?? 0],
        ['Address', [firm.address, firm.postal_code].filter(Boolean).join(', ')],
      ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="mb-1.5 text-xs text-slate-500">{label}</dt><dd className="break-words text-sm font-medium leading-6 text-slate-800">{value === 0 ? '0' : value || <span className="font-normal text-slate-400">Not provided</span>}</dd></div>)}</dl>
    </div>}
  </section>;
}
