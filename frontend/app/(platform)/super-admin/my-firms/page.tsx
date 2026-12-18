'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Building2, Plus, Loader2, ChevronRight } from 'lucide-react';
import { API } from '@/lib/api';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { DirectoryControls } from '@/components/platform/DirectoryControls';
import { useTopbarTitle } from '@/components/platform/TopbarContext';

type Admin = { id: string; first_name: string; last_name: string; email: string };
type Branch = { id: string; branch_name: string; branch_code: string; city: string; state: string; email: string; phone_number: string; is_active: boolean; created_at: string; associated_admins?: Admin[]; admin_details?: Admin | null };
const adminsFor = (branch: Branch) => branch.associated_admins || (branch.admin_details ? [branch.admin_details] : []);

export default function MyFirmsPage() {
  useTopbarTitle('My Firm – Branches', 'Manage and configure your firm branches.');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => {
    fetchAllPages<Branch>(API.FIRMS.BRANCHES.LIST).then(setBranches).catch(error => setError(error.message || 'Could not load branches.')).finally(() => setLoading(false));
  }, []);
  const filtered = branches.filter(branch => [branch.branch_name, branch.branch_code, branch.city, branch.state, branch.email, branch.phone_number, ...adminsFor(branch).map(admin => `${admin.first_name} ${admin.last_name} ${admin.email}`)].join(' ').toLowerCase().includes(query.toLowerCase()) && (status === 'all' || branch.is_active === (status === 'active')))
    .sort((a, b) => sort === 'name' ? a.branch_name.localeCompare(b.branch_name) : (new Date(a.created_at).getTime() - new Date(b.created_at).getTime()) * (sort === 'oldest' ? 1 : -1));
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const rows = filtered.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  return <div className="workspace-stack">
    {error && <p role="alert" className="rounded-lg border border-red-100 bg-red-50 p-4 text-sm text-red-600">{error}</p>}
    <section aria-label="Branch directory" className="workspace-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3">
        <div className="flex flex-wrap rounded-lg bg-slate-50 p-1">{['all', 'active', 'inactive'].map(value => <button key={value} onClick={() => { setStatus(value); setPage(1); }} className={`rounded-md px-3 py-2 text-xs font-semibold ${status === value ? 'bg-[#5c2d12] text-white' : 'text-slate-600 hover:bg-white'}`}>{value === 'all' ? 'All' : value === 'active' ? 'Active' : 'Inactive'} {branches.filter(branch => value === 'all' || branch.is_active === (value === 'active')).length}</button>)}</div>
        <label className="text-xs font-semibold text-slate-600">Sort: <select aria-label="Sort branches" value={sort} onChange={event => { setSort(event.target.value); setPage(1); }} className="rounded-lg border border-slate-200 bg-white p-2"><option value="newest">Date: Newest First</option><option value="oldest">Date: Oldest First</option><option value="name">Name: A–Z</option></select></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-6 py-5">
        <div><h1 className="text-sm font-semibold text-slate-900">Branches</h1><p className="mt-1 text-xs text-slate-500">{branches.length} total · {branches.filter(branch => branch.is_active).length} active</p></div>
        <Link href="/super-admin/my-firms/new" className="inline-flex items-center gap-2 rounded-lg bg-[#5c2d12] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#46210e]"><Plus size={15} />Add New Branch</Link>
      </div>
      <DirectoryControls query={query} onQueryChange={value => { setQuery(value); setPage(1); }} page={currentPage} pageCount={pageCount} total={filtered.length} pageSize={pageSize} onPageSizeChange={value => { setPageSize(value); setPage(1); }} onPageChange={setPage} />
      <div className="overflow-x-auto"><table className="w-full text-left"><thead><tr>{['#', 'Branch', 'Code', 'Location', 'Contact', 'Associated Admin', 'Status', 'Action'].map(label => <th key={label} className="px-5 py-3 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{label}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{loading ? <tr><td colSpan={8} className="p-10 text-center text-sm text-slate-500"><Loader2 className="mx-auto mb-2 size-5 animate-spin" />Loading branches…</td></tr> : !rows.length ? <tr><td colSpan={8} className="p-12 text-center text-sm text-slate-500">{error ? 'Branches are unavailable.' : 'No branches found.'}</td></tr> : rows.map((branch, index) => <tr key={branch.id} className="hover:bg-slate-50/70">
          <td className="px-5 py-4 text-sm">{(currentPage - 1) * pageSize + index + 1}</td>
          <td className="px-5 py-4"><Link href={`/super-admin/my-firms/${branch.id}/overview`} className="flex items-center gap-3 text-sm font-semibold text-slate-900"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#f8f2ee] text-[#5c2d12]"><Building2 size={16} /></span>{branch.branch_name}</Link></td>
          <td className="px-5 py-4"><span className="rounded-md border border-[#e4d2c6] bg-[#f8f2ee] px-2 py-1 font-mono text-xs text-[#5c2d12]">{branch.branch_code || '—'}</span></td>
          <td className="px-5 py-4 text-sm text-slate-600">{[branch.city, branch.state].filter(Boolean).join(', ') || 'Not provided'}</td>
          <td className="px-5 py-4 text-xs text-slate-600"><p>{branch.email || 'Not provided'}</p><p className="mt-1 text-slate-500">{branch.phone_number || 'Not provided'}</p></td>
          <td className="px-5 py-4"><div className="space-y-2">{adminsFor(branch).length ? adminsFor(branch).map(admin => <Link key={admin.id} href={`/super-admin/users/admin/${admin.id}`} className="block text-xs font-semibold text-[#5c2d12] hover:underline">{[admin.first_name, admin.last_name].filter(Boolean).join(' ') || admin.email}<span className="mt-1 block font-normal text-slate-500">{admin.email}</span></Link>) : <span className="text-xs text-slate-500">No Admin associated</span>}</div></td>
          <td className="px-5 py-4"><span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-medium ${branch.is_active ? 'border-emerald-100 bg-emerald-50 text-emerald-700' : 'border-red-100 bg-red-50 text-red-700'}`}>{branch.is_active ? 'Active' : 'Inactive'}</span></td>
          <td className="px-5 py-4"><Link href={`/super-admin/my-firms/${branch.id}/overview`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#5c2d12] hover:bg-[#f8f2ee]">View<ChevronRight size={12} /></Link></td>
        </tr>)}</tbody>
      </table></div>
    </section>
  </div>;
}
