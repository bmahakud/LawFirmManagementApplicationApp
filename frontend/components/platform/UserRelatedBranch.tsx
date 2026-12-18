'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Building2, ChevronRight, Loader2 } from 'lucide-react';
import { API } from '@/lib/api';
import { customFetch } from '@/lib/fetch';

export default function UserRelatedBranch({ branchId }: { branchId: string | null }) {
  const [branch, setBranch] = useState<any>(null);
  const [loading, setLoading] = useState(Boolean(branchId));
  const [error, setError] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    setBranch(null);
    setError('');
    setLoading(Boolean(branchId));
    if (branchId) customFetch(API.FIRMS.BRANCHES.DETAIL(branchId), { signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error('Could not load the associated branch.');
        const data = await response.json();
        if (!controller.signal.aborted) setBranch(data);
      })
      .catch(error => { if (!controller.signal.aborted) setError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [branchId]);
  return <section aria-label="Associated branch" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
      <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-[#f8f2ee] text-[#5c2d12]"><Building2 size={18} /></span><div><h2 className="text-sm font-semibold text-slate-900">Associated branch</h2><p className="mt-0.5 text-xs text-slate-500">Branch assigned to this user</p></div></div>
      {branch && <Link href={`/super-admin/my-firms/${branch.id}/overview`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#5c2d12] hover:bg-[#f8f2ee]">View branch<ChevronRight size={14} /></Link>}
    </div>
    {!branchId ? <p className="p-5 text-sm text-slate-500">No branch associated. You can assign one later.</p> : loading ? <p role="status" className="flex items-center gap-2 p-5 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />Loading branch details…</p> : error ? <p role="alert" className="p-5 text-sm text-red-600">{error}</p> : branch && <div className="p-5">
      <div className="mb-5 flex flex-wrap items-center gap-3"><h3 className="text-base font-semibold text-slate-900">{branch.branch_name}</h3><span className={`rounded-full px-2.5 py-1 text-[11px] font-medium ${branch.is_active ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>{branch.is_active ? 'Active branch' : 'Inactive branch'}</span></div>
      <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-4">{[
        ['Branch code', branch.branch_code], ['Email', branch.email], ['Phone', branch.phone_number],
        ['Location', [branch.city, branch.state].filter(Boolean).join(', ')], ['Address', branch.address],
      ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="mb-1.5 text-xs text-slate-500">{label}</dt><dd className="break-words text-sm font-medium leading-6 text-slate-800">{value || <span className="font-normal text-slate-400">Not provided</span>}</dd></div>)}</dl>
    </div>}
  </section>;
}
