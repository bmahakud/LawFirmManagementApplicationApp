'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { customFetch } from '@/lib/fetch';
import { CheckCircle2, XCircle, Loader2, UserX } from 'lucide-react';
import { API, API_BASE_URL } from '@/lib/api';
import { fetchAllPages } from '@/lib/fetch-all-pages';
import { DirectoryControls } from '@/components/platform/DirectoryControls';
import { UserDirectoryActions } from '@/components/platform/UserDirectoryActions';
import AssignParalegalModal from '@/components/platform/AssignParalegalModal';
import { userRoleLabel } from '@/components/platform/UserFormLayout';

interface User {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number: string;
  user_type: string;
  is_active: boolean;
  firm_name: string | null;
  firm?: string | null;
  associated_firms?: { id: string; name: string }[];
  available_firms?: { firm: string | null; firm_name: string; is_active: boolean; user_type?: string; branch?: string | null; branch_name?: string }[];
  profile_image: string | null;
  created_at: string;
}

interface Props {
  userType: 'advocate' | 'client' | 'super_admin' | 'partner_manager' | 'admin' | 'paralegal' | 'all';
  soloOnly?: boolean;
  viewBase?: string;
  createHref?: string;
  joinLinks?: boolean;
  assignParalegals?: boolean;
  branchId?: string;
  associatedFirmId?: string;
}

export default function UsersTable({ userType, soloOnly = false, viewBase, createHref, joinLinks = false, assignParalegals = false, branchId, associatedFirmId }: Props) {
  const pathname = usePathname();
  const isOwner = pathname.startsWith('/super-admin');
  const isFirmDirectory = Boolean(associatedFirmId) || isOwner || pathname.startsWith('/firm-admin');
  const [firmId, setFirmId] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState('all');
  const [branches, setBranches] = useState<{ id: string; branch_name: string }[]>([]);
  const [assignmentOpen, setAssignmentOpen] = useState(false);
  const [assignmentUser, setAssignmentUser] = useState<User | null>(null);
  const [unassignedUsers, setUnassignedUsers] = useState<User[]>([]);
  const [targetBranch, setTargetBranch] = useState(branchId || '');
  const [assignmentError, setAssignmentError] = useState('');
  const [assignmentBusy, setAssignmentBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [affiliation, setAffiliation] = useState<'all' | 'solo' | 'firm'>(soloOnly ? 'solo' : 'all');
  const [sort, setSort] = useState('newest');
  const [selectedParalegal, setSelectedParalegal] = useState<User | null>(null);
  const [status, setStatus] = useState<'all' | 'active' | 'inactive'>('all');
  const hasAffiliationFilter = !isFirmDirectory && (userType === 'advocate' || userType === 'client');
  const membershipFor = (user: User) => user.available_firms?.find(item => item.is_active && item.firm === (associatedFirmId ?? firmId));
  useEffect(() => {
    const session = JSON.parse(localStorage.getItem('user_details') || '{}');
    const id = typeof session.firm === 'object' ? session.firm?.id : session.firm;
    setFirmId(id || null);
    if (isOwner) fetchAllPages(API.FIRMS.BRANCHES.LIST).then(records => setBranches(records.filter(item => item.is_active !== false && item.firm === id))).catch(() => setAssignmentError('Could not load branches. Please reload the page.'));
  }, [isOwner]);
  async function openAssignment(user?: User) {
    setAssignmentUser(user || null);
    setTargetBranch(branchId || (user ? membershipFor(user)?.branch || '' : ''));
    setAssignmentOpen(true);
    setAssignmentError('');
    if (!user) {
      setAssignmentBusy(true);
      try { setUnassignedUsers(await fetchAllPages<User>(API.USERS.DIRECTORY(userType, 'unassigned'))); }
      catch { setAssignmentError('Could not load unassigned users.'); }
      finally { setAssignmentBusy(false); }
    }
  }
  async function saveAssignment() {
    if (!assignmentUser) return;
    setAssignmentBusy(true);
    setAssignmentError('');
    try {
      const response = await customFetch(API.USERS.DETAIL(assignmentUser.id), { method: 'PATCH', body: JSON.stringify({ branch: targetBranch || null }) });
      if (!response.ok) { const data = await response.json(); throw new Error(data.error || data.detail || 'Could not assign branch.'); }
      setAssignmentOpen(false);
      setRevision(value => value + 1);
    } catch (error: any) { setAssignmentError(error.message); }
    finally { setAssignmentBusy(false); }
  }

  const firmNames = (user: User) => [...new Set([
    ...(user.associated_firms || []).map(f => f.name),
    ...(user.available_firms || []).filter(f => f.is_active && f.firm).map(f => f.firm_name),
    ...(user.firm && user.firm_name ? [user.firm_name] : []),
  ])];

  useEffect(() => {
    const fetch = async () => {
      try {
        setLoading(true);
        setError('');
        const endpoint = associatedFirmId ? API.USERS.BY_ASSOCIATED_FIRM(associatedFirmId) : API.USERS.DIRECTORY(userType, branchId);
        setUsers(await fetchAllPages<User>(endpoint));
      } catch (e: any) {
        setError(e.message || 'Failed to load');
      } finally {
        setLoading(false);
      }
    };
    fetch();
  }, [userType, branchId, revision, associatedFirmId]);

  const filtered = users.filter((u) => {
    const membership = membershipFor(u);
    if (isFirmDirectory && branchFilter !== 'all' && (branchFilter === 'unassigned' ? !!membership?.branch : membership?.branch !== branchFilter)) return false;
    if (status === 'active' && !u.is_active) return false;
    if (status === 'inactive' && u.is_active) return false;
    const firms = firmNames(u);
    if (affiliation === 'solo' && firms.length) return false;
    if (affiliation === 'firm' && !firms.length) return false;
    const q = query.toLowerCase();
    return (
      `${u.first_name} ${u.last_name}`.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.phone_number || '').includes(q) ||
      (!associatedFirmId && firms.join(' ').toLowerCase().includes(q)) ||
      (membership?.branch_name || 'Unassigned to branch').toLowerCase().includes(q) ||
      (userType === 'all' && userRoleLabel(membership?.user_type || u.user_type).toLowerCase().includes(q))
    );
  }).sort((a, b) => sort === 'name'
    ? `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`)
    : (sort === 'oldest' ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)));

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const showBranch = isFirmDirectory || userType === 'admin';
  const columnCount = 6 - (associatedFirmId ? 1 : 0) + (viewBase ? 1 : 0) + (showBranch ? 1 : 0) + (userType === 'all' ? 1 : 0);
  const safePage = Math.min(page, pageCount);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const formatDate = (d: string) =>
    new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

  const label = associatedFirmId ? 'User' : { advocate: 'Advocate', client: 'Client', super_admin: 'Firm Owner', partner_manager: 'Partner Manager', admin: 'Admin', paralegal: 'Paralegal', all: 'Member' }[userType];
  const accentColor = isOwner ? '#5c2d12' : '#0e2340';

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-16 flex flex-col items-center justify-center gap-3">
        <Loader2 className="w-8 h-8 animate-spin" style={{ color: accentColor }} />
        <p className="text-sm text-gray-400 font-medium">Loading {label.toLowerCase()}s…</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-red-100 shadow-sm p-16 text-center">
        <p className="text-sm text-red-500 font-medium">{error}</p>
      </div>
    );
  }

  return (
    <div className="workspace-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-3">
        {hasAffiliationFilter ? <div className="flex gap-1 rounded-lg bg-slate-50 p-1" aria-label="Filter by affiliation">
          {(['all', 'solo', 'firm'] as const).map(value => <button key={value} type="button" aria-pressed={affiliation === value} onClick={() => { setAffiliation(value); setPage(1); }} className={`rounded-md px-3 py-2 text-xs font-semibold ${affiliation === value ? 'bg-[#0e2340] text-white' : 'text-slate-700'}`}>
            {value === 'all' ? 'All' : value === 'solo' ? `Solo ${label}s` : 'Law Firm'} {users.filter(u => value === 'all' || (value === 'solo' ? !firmNames(u).length : !!firmNames(u).length)).length}
          </button>)}
        </div> : <div className="flex gap-1 rounded-lg bg-slate-50 p-1" aria-label="Filter by status">
          {(['all', 'active', 'inactive'] as const).map(value => <button key={value} type="button" aria-pressed={status === value} onClick={() => { setStatus(value); setPage(1); }} className={`rounded-md px-3 py-2 text-xs font-semibold ${status === value ? 'bg-[#0e2340] text-white' : 'text-slate-700'}`}>
            {value === 'all' ? 'All' : value === 'active' ? 'Active' : 'Inactive'} {users.filter(u => value === 'all' || (value === 'active' ? u.is_active : !u.is_active)).length}
          </button>)}
        </div>}
        <label className="text-xs font-semibold">Sort: <select aria-label="Sort users" value={sort} onChange={e => { setSort(e.target.value); setPage(1); }} className="rounded-lg border border-slate-200 bg-white p-2"><option value="newest">Date: Newest First</option><option value="oldest">Date: Oldest First</option><option value="name">Name: A–Z</option></select></label>
      </div>
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-5 border-b border-gray-100">
        <div>
          <h2 className="text-sm font-bold" style={{ color: accentColor }}>
            {label}s
          </h2>
          <p className="text-xs text-gray-400 mt-0.5">
            {users.length} total · {users.filter(u => u.is_active).length} active
          </p>
        </div>
        <div className="flex flex-wrap gap-2">{isOwner && branchId && <button onClick={() => openAssignment()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#5c2d12]">Assign existing {label}</button>}<UserDirectoryActions createHref={createHref} label={label} joinRole={joinLinks ? userType : undefined} /></div>
      </div>

      {isOwner && !branchId && <div className="border-b border-slate-100 px-5 py-3"><label className="text-xs font-semibold text-slate-600">Branch: <select aria-label="Filter by branch" value={branchFilter} onChange={event => { setBranchFilter(event.target.value); setPage(1); }} className="ml-2 rounded-lg border border-slate-200 bg-white p-2"><option value="all">All branches</option><option value="unassigned">Unassigned to branch</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.branch_name}</option>)}</select></label></div>}

      <DirectoryControls query={query} onQueryChange={value => { setQuery(value); setPage(1); }} page={safePage} pageCount={pageCount} total={filtered.length} pageSize={pageSize} onPageSizeChange={size => { setPageSize(size); setPage(1); }} onPageChange={setPage} />
      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px]">
          <thead>
            <tr className="border-b border-gray-100 bg-[#f7f8fa]">
              {['#', 'Name', 'Contact', ...(associatedFirmId ? [] : ['Firm']), ...(showBranch ? ['Branch'] : []), ...(userType === 'all' ? ['Role'] : []), 'Status', 'Joined', ...(viewBase ? ['Action'] : [])].map((h) => (
                <th key={h} className="px-5 py-3 text-left text-[10px] font-bold uppercase tracking-[0.12em] text-gray-400">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {paged.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="py-16 text-center">
                  <UserX className="w-8 h-8 text-gray-200 mx-auto mb-3" />
                  <p className="text-sm text-gray-400">No {label.toLowerCase()}s found</p>
                </td>
              </tr>
            ) : (
              paged.map((u, i) => {
                const initials = `${u.first_name?.[0] || ''}${u.last_name?.[0] || ''}`.toUpperCase();
                const avatarSrc = u.profile_image
                  ? (u.profile_image.startsWith('http') ? u.profile_image : `${API_BASE_URL}${u.profile_image}`)
                  : null;
                return (
                  <tr key={u.id} className="hover:bg-[#f7f8fa]/60 transition-colors">
                    <td className="px-5 py-4 text-sm font-semibold text-gray-500">
                      {(safePage - 1) * pageSize + i + 1}
                    </td>
                    <td className="px-5 py-4">
                      <div className="flex items-center gap-3">
                        {avatarSrc ? (
                          <img src={avatarSrc} alt={initials} className="w-9 h-9 rounded-xl object-cover border border-gray-100 shrink-0" />
                        ) : (
                          <div className="w-9 h-9 rounded-xl flex items-center justify-center text-white text-xs font-bold shrink-0" style={{ backgroundColor: accentColor }}>
                            {initials || '?'}
                          </div>
                        )}
                        <div className="min-w-0">
                          {viewBase ? <Link href={`${viewBase}/${u.id}`} className="text-sm font-bold text-gray-900 hover:underline">{u.first_name} {u.last_name}</Link> : <p className="text-sm font-bold text-gray-900 truncate">{u.first_name} {u.last_name}</p>}
                          <p className="text-[11px] text-gray-400 truncate">{u.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-4 text-sm text-gray-600">{u.phone_number || '—'}</td>
                    {!associatedFirmId && <td className="px-5 py-4">
                      {firmNames(u).length ? (
                        <span className="text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-100 px-2 py-1 rounded-lg">
                          {firmNames(u).join(', ')}
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-100 px-2 py-1 rounded-lg">
                          {hasAffiliationFilter ? `Solo ${label}` : 'No firm assigned'}
                        </span>
                      )}
                    </td>}
                    {showBranch && <td className="px-5 py-4 text-xs text-slate-600">{membershipFor(u)?.branch_name || (isFirmDirectory ? 'Unassigned to branch' : u.available_firms?.filter(f => f.is_active).map(f => f.branch_name).filter(Boolean).join(', ') || 'Unassigned to branch')}</td>}
                    {userType === 'all' && <td className="px-5 py-4 text-sm text-slate-600">{userRoleLabel(membershipFor(u)?.user_type || u.user_type)}</td>}
                    <td className="px-5 py-4">
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full ${
                        u.is_active
                          ? 'bg-emerald-50 text-emerald-600 border border-emerald-100'
                          : 'bg-red-50 text-red-500 border border-red-100'
                      }`}>
                        {u.is_active ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        {u.is_active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="px-5 py-4 text-xs text-gray-400">{formatDate(u.created_at)}</td>
                    {viewBase && <td className="px-5 py-4"><div className="flex flex-wrap gap-2">{isOwner && <button onClick={() => openAssignment(u)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-[#5c2d12]">{membershipFor(u)?.branch ? 'Change branch' : 'Assign branch'}</button>}{assignParalegals && <button type="button" onClick={() => setSelectedParalegal(u)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0e2340]">Assign to Advocate</button>}<Link href={`${viewBase}/${u.id}`} className="inline-flex rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#0e2340] hover:bg-slate-50">View →</Link></div></td>}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedParalegal && <AssignParalegalModal paralegalId={selectedParalegal.id} paralegalName={`${selectedParalegal.first_name} ${selectedParalegal.last_name}`} onClose={() => setSelectedParalegal(null)} onSuccess={() => setSelectedParalegal(null)} />}
      {assignmentOpen && <div role="dialog" aria-modal="true" aria-label="Assign branch" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4"><div className="w-full max-w-md space-y-4 rounded-xl bg-white p-6 shadow-xl"><h2 className="text-lg font-semibold">Assign branch</h2>{!assignmentUser ? <label className="block text-sm">Unassigned user<select aria-label="Unassigned user" value="" disabled={assignmentBusy} onChange={event => setAssignmentUser(unassignedUsers.find(user => user.id === event.target.value) || null)} className="mt-2 w-full rounded-lg border border-slate-200 p-3"><option value="">Choose a user</option>{unassignedUsers.map(user => <option key={user.id} value={user.id}>{user.first_name} {user.last_name} · {user.email}</option>)}</select></label> : <p className="text-sm text-slate-600">{assignmentUser.first_name} {assignmentUser.last_name} · {assignmentUser.email}</p>}<label className="block text-sm">Branch<select aria-label="Assignment branch" value={targetBranch} disabled={!!branchId || assignmentBusy} onChange={event => setTargetBranch(event.target.value)} className="mt-2 w-full rounded-lg border border-slate-200 p-3"><option value="">Unassigned to branch</option>{branches.map(branch => <option key={branch.id} value={branch.id}>{branch.branch_name}</option>)}</select></label>{assignmentError && <p role="alert" className="text-sm text-red-600">{assignmentError}</p>}<div className="flex justify-end gap-2"><button disabled={assignmentBusy} onClick={() => setAssignmentOpen(false)} className="rounded-lg border px-3 py-2 text-sm">Cancel</button><button disabled={assignmentBusy || !assignmentUser} onClick={saveAssignment} className="rounded-lg bg-[#5c2d12] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{assignmentBusy ? 'Saving…' : 'Save assignment'}</button></div></div></div>}
    </div>
  );
}
