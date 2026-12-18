'use client';

import { use, useEffect, useState, useRef } from 'react';
import Link from 'next/link';
import {
  UserPlus, Shield, MapPin, Phone, Mail, Hash,
  Loader2, X, Search, Check, Building2, ChevronDown,
  CheckCircle2, AlertCircle, AlertTriangle, Pencil, ChevronRight
} from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { toast } from 'react-hot-toast';
import { fetchAllPages } from '@/lib/fetch-all-pages';

// --- Types ---
interface AdminUser {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone_number?: string;
  user_type: string;
  available_firms?: { branch: string | null; branch_name?: string }[];
  branch?: string | null;
  branch_name?: string | null;
}

// --- Helpers ---
function getAdminBranch(admin: AdminUser): string | null {
  if (admin.available_firms && admin.available_firms.length > 0) {
    const assigned = admin.available_firms.find(f => f.branch !== null);
    if (assigned) return assigned.branch_name || assigned.branch || null;
  }
  if (admin.branch) return admin.branch_name || admin.branch;
  return null;
}

// --- Smart Admin Dropdown ---
function AdminPickerDropdown({
  value,
  onChange,
  admins,
  loading,
  currentBranchId,
}: {
  value: string;
  onChange: (id: string) => void;
  admins: AdminUser[];
  loading: boolean;
  currentBranchId: string;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const filtered = admins.filter(a => {
    const name = `${a.first_name} ${a.last_name}`.toLowerCase();
    const email = a.email.toLowerCase();
    const q = search.toLowerCase();
    return name.includes(q) || email.includes(q);
  });

  const selected = admins.find(a => a.id === value);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between px-4 py-3 border border-gray-200 rounded-xl bg-white text-sm font-semibold text-gray-700 hover:border-[#5c2d12] transition-all focus:outline-none focus:ring-2 focus:ring-[#f1e6df]"
      >
        {selected ? (
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-full bg-[#f1e6df] text-[#5c2d12] flex items-center justify-center text-xs font-bold shrink-0">
              {selected.first_name[0]}{selected.last_name[0]}
            </div>
            <span className="text-gray-900 font-semibold">{selected.first_name} {selected.last_name}</span>
            <span className="text-xs text-gray-400 truncate hidden sm:block">{selected.email}</span>
          </div>
        ) : (
          <span className="text-gray-400 font-medium">Search and select an admin...</span>
        )}
        <ChevronDown className={`w-4 h-4 text-gray-400 ml-2 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-50 w-full mt-2 bg-white rounded-xl border border-gray-200 shadow-2xl overflow-hidden">
          {/* Search */}
          <div className="p-3 border-b border-gray-100 sticky top-0 bg-white">
            <div className="flex items-center gap-2 px-3 py-2 bg-gray-50 rounded-lg border border-gray-200">
              <Search className="w-4 h-4 text-gray-400 shrink-0" />
              <input
                autoFocus
                type="text"
                placeholder="Search by name or email..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="flex-1 text-sm bg-transparent outline-none text-gray-700 placeholder:text-gray-400"
              />
              {search && (
                <button type="button" onClick={() => setSearch('')}>
                  <X className="w-3.5 h-3.5 text-gray-400 hover:text-gray-600" />
                </button>
              )}
            </div>
          </div>

          {/* Clear option */}
          {value && (
            <button
              type="button"
              onClick={() => { onChange(''); setOpen(false); }}
              className="w-full flex items-center gap-2 px-4 py-2.5 text-sm text-gray-500 hover:bg-gray-50 border-b border-gray-100"
            >
              <X className="w-4 h-4" /> Clear selection
            </button>
          )}

          {/* List */}
          <div className="max-h-64 overflow-y-auto">
            {loading ? (
              <div className="flex items-center justify-center py-8 gap-2 text-gray-400">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span className="text-sm">Loading admins...</span>
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-8 text-center text-sm text-gray-400">
                {search ? `No admins found for "${search}"` : 'No admin users available'}
              </div>
            ) : (
              filtered.map(admin => {
                const branchAssigned = getAdminBranch(admin);
                // Check if admin is already assigned to THIS branch
                const isAssignedToThisBranch = admin.available_firms?.some(f => f.branch === currentBranchId)
                  || admin.branch === currentBranchId;
                const isAssignedElsewhere = !isAssignedToThisBranch && !!branchAssigned;
                const isDisabled = isAssignedElsewhere;
                const isSelected = admin.id === value;

                return (
                  <button
                    key={admin.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      if (!isDisabled) { onChange(admin.id); setOpen(false); }
                    }}
                    title={isAssignedElsewhere ? `Already assigned to: ${branchAssigned}` : undefined}
                    className={`w-full flex items-center gap-3 px-4 py-3 text-left transition-all ${
                      isDisabled
                        ? 'opacity-50 cursor-not-allowed bg-gray-50/50'
                        : isSelected
                        ? 'bg-[#f8f2ee]'
                        : 'hover:bg-gray-50 cursor-pointer'
                    }`}
                  >
                    {/* Avatar */}
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      isAssignedToThisBranch ? 'bg-[#f1e6df] text-[#5c2d12]'
                      : isSelected ? 'bg-[#f8f2ee] text-[#5c2d12]'
                      : 'bg-gray-100 text-gray-600'
                    }`}>
                      {admin.first_name[0]}{admin.last_name[0]}
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-sm font-semibold text-gray-900">
                          {admin.first_name} {admin.last_name}
                        </span>
                        {isAssignedToThisBranch && (
                          <span className="text-[10px] font-bold text-[#5c2d12] bg-[#f8f2ee] border border-[#e4d2c6] px-1.5 py-0.5 rounded-full">
                            Current Branch
                          </span>
                        )}
                        {isSelected && !isAssignedToThisBranch && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#5c2d12]" />
                        )}
                      </div>
                      <span className="text-xs text-gray-400 truncate block">{admin.email}</span>
                    </div>

                    {/* Branch Status Badge */}
                    <div className="shrink-0">
                      {isAssignedToThisBranch ? (
                        <div className="flex items-center gap-1 px-2 py-1 bg-[#f8f2ee] border border-[#e4d2c6] rounded-full">
                          <CheckCircle2 className="w-3 h-3 text-[#5c2d12]" />
                          <span className="text-[10px] font-bold text-[#5c2d12]">Assigned</span>
                        </div>
                      ) : isAssignedElsewhere ? (
                        <div className="flex items-center gap-1 px-2 py-1 bg-amber-50 border border-amber-200 rounded-full" title={`In: ${branchAssigned}`}>
                          <Building2 className="w-3 h-3 text-amber-600" />
                          <span className="text-[10px] font-bold text-amber-700 max-w-[70px] truncate">
                            {typeof branchAssigned === 'string' && branchAssigned.length > 7
                              ? `${branchAssigned.slice(0, 7)}...`
                              : branchAssigned}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1 px-2 py-1 bg-emerald-50 border border-emerald-200 rounded-full">
                          <span className="text-[10px] font-bold text-emerald-700">Free</span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Legend */}
          <div className="px-4 py-2.5 bg-gray-50 border-t border-gray-100 flex flex-wrap items-center gap-3 text-[10px] text-gray-500 font-medium">
            <span className="flex items-center gap-1"><CheckCircle2 className="w-3 h-3 text-[#984c1f]" /> Assigned here</span>
            <span className="flex items-center gap-1"><Building2 className="w-3 h-3 text-amber-500" /> Another branch (cannot assign)</span>
            <span className="flex items-center gap-1 text-emerald-600">Free — available</span>
          </div>
        </div>
      )}
    </div>
  );
}


// --- Branch Overview Page ---
export default function BranchOverviewPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = use(params);
  const [branch, setBranch] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [branchAdmins, setBranchAdmins] = useState<AdminUser[]>([]);
  const [loadingAdmins, setLoadingAdmins] = useState(true);
  const [adminLoadError, setAdminLoadError] = useState('');
  const [selectedAdminId, setSelectedAdminId] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [assignError, setAssignError] = useState('');
  const [assignSuccess, setAssignSuccess] = useState('');
  const [showAssignPanel, setShowAssignPanel] = useState(false);

  // Fetch branch details
  useEffect(() => {
    const fetchBranch = async () => {
      try {
        setLoading(true);
        const response = await customFetch(API.FIRMS.BRANCHES.DETAIL(branchId));
        if (response.ok) setBranch(await response.json());
        else setError('Failed to load branch details.');
      } catch { setError('A network error occurred.'); }
      finally { setLoading(false); }
    };
    fetchBranch();
  }, [branchId]);

  // Fetch all firm admins + current branch admins
  const refreshAdmins = async () => {
    try {
      setLoadingAdmins(true);
      setAdminLoadError('');
      const [allAdmins, branchRes] = await Promise.all([
        fetchAllPages<AdminUser>(`${API.USERS.LIST}?user_type=admin`),
        customFetch(API.FIRMS.BRANCHES.ADMINS(branchId)),
      ]);
      setAdmins(allAdmins);
      if (!branchRes.ok) throw new Error('Could not load associated Admins.');
      if (branchRes.ok) {
        const data = await branchRes.json();
        setBranchAdmins(data.admins || []);
      }
    } catch { setAdminLoadError('Could not load associated Admins.'); }
    finally { setLoadingAdmins(false); }
  };

  useEffect(() => { refreshAdmins(); }, [branchId]);

  const handleAssignAdmin = async () => {
    if (!selectedAdminId) return;
    const admin = admins.find(a => a.id === selectedAdminId);
    if (!admin) return;

    try {
      setAssigning(true);
      setAssignError('');
      setAssignSuccess('');

      // Use the dedicated branch assign_admin endpoint
      const response = await customFetch(API.FIRMS.BRANCHES.ASSIGN_ADMIN(branchId), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ admin_id: selectedAdminId }),
      });

      const data = await response.json();

      if (response.ok) {
        setAssignSuccess(`${admin.first_name} ${admin.last_name} has been assigned as branch admin.`);
        toast.success(`${admin.first_name} assigned as branch admin!`);
        // Refresh everything
        await refreshAdmins();
        const branchRes = await customFetch(API.FIRMS.BRANCHES.DETAIL(branchId));
        if (branchRes.ok) setBranch(await branchRes.json());
        setSelectedAdminId('');
        setShowAssignPanel(false);
      } else {
        setAssignError(data.error || data.detail || 'Failed to assign admin.');
      }
    } catch { setAssignError('Network error occurred.'); }
    finally { setAssigning(false); }
  };

  // branchAdmins is now driven directly from the dedicated admins API

  if (loading) return (
    <div className="flex flex-col items-center justify-center p-20 workspace-card">
      <Loader2 className="h-8 w-8 animate-spin text-[#5c2d12]" />
      <p className="mt-4 text-sm text-gray-400 font-medium tracking-wide">Loading branch details...</p>
    </div>
  );

  if (error) return (
    <div className="p-12 text-center text-red-500 bg-red-50 rounded-2xl border border-red-100 shadow-sm">
      <p className="text-sm font-medium">{error}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <section aria-label="Branch details" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4"><span className="grid size-9 place-items-center rounded-lg bg-[#f8f2ee] text-[#5c2d12]"><Building2 size={18} /></span><div><h2 className="text-sm font-semibold text-slate-900">Branch details</h2><p className="mt-1 text-xs text-slate-500">Contact information and registration details for this location</p></div></div>
        <dl className="grid gap-x-8 gap-y-6 p-5 sm:grid-cols-2 xl:grid-cols-4">{[
          ['Branch name', branch?.branch_name], ['Branch code', branch?.branch_code],
          ['Email address', branch?.email], ['Phone number', branch?.phone_number],
          ['City', branch?.city], ['State', branch?.state], ['Address', branch?.address],
          ['Account status', branch?.is_active ? 'Active' : 'Inactive'],
        ].map(([label, value]) => <div key={label} className="min-w-0"><dt className="mb-2 text-xs text-slate-500">{label}</dt><dd className="break-words text-sm font-semibold leading-6 text-slate-800">{value || <span className="font-normal text-slate-400">Not provided</span>}</dd></div>)}</dl>
      </section>

      <section aria-label="Associated Admins" className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-lg bg-[#f8f2ee] text-[#5c2d12]"><Shield size={18} /></span><div><h2 className="text-sm font-semibold text-slate-900">Associated Admins</h2><p className="mt-1 text-xs text-slate-500">Firm Admins assigned to this branch</p></div></div>
          <button onClick={() => { setShowAssignPanel(p => !p); setAssignError(''); setAssignSuccess(''); }} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#5c2d12] hover:bg-[#f8f2ee]"><Pencil size={13} />{showAssignPanel ? 'Cancel' : 'Manage Admins'}</button>
        </div>
        <div className="p-5">
          {loadingAdmins ? <p role="status" className="flex items-center gap-2 text-sm text-slate-500"><Loader2 size={15} className="animate-spin" />Loading associated Admins…</p> : adminLoadError ? <p role="alert" className="text-sm text-red-600">{adminLoadError} <button onClick={refreshAdmins} className="underline">Retry</button></p> : branchAdmins.length ? <div className="grid gap-4 lg:grid-cols-2">{branchAdmins.map(admin => <div key={admin.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-100 p-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#5c2d12] text-sm font-semibold text-white">{`${admin.first_name?.[0] || 'A'}${admin.last_name?.[0] || ''}`.toUpperCase()}</span>
            <div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold text-slate-900">{[admin.first_name, admin.last_name].filter(Boolean).join(' ') || admin.email}</h3><p className="mt-1 break-words text-xs text-slate-500">{admin.email || 'Email not provided'}</p><p className="mt-1 text-xs text-slate-500">{admin.phone_number || 'Phone not provided'}</p></div>
            <Link href={`/super-admin/users/admin/${admin.id}`} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-[#5c2d12] hover:bg-[#f8f2ee]">View profile<ChevronRight size={12} /></Link>
          </div>)}</div> : <div className="flex items-center gap-3"><Shield size={20} className="text-slate-400" /><p className="text-sm text-slate-500">No Admin associated. Assign a Firm Admin to manage this branch.</p></div>}
          {/* Assign Panel */}
            {showAssignPanel && (
              <div className="border-t border-gray-100 pt-4 space-y-3">
                <p className="text-xs font-semibold text-gray-600">
                  Select an admin to assign to this branch. Admins already in another branch cannot be selected.
                </p>

                <AdminPickerDropdown
                  value={selectedAdminId}
                  onChange={setSelectedAdminId}
                  admins={admins}
                  loading={loadingAdmins}
                  currentBranchId={branchId}
                />

                {assignError && (
                  <div className="flex items-start gap-2 p-3 bg-red-50 border border-red-100 rounded-lg text-xs text-red-600 font-semibold">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    {assignError}
                  </div>
                )}

                {assignSuccess && (
                  <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-100 rounded-lg text-xs text-emerald-700 font-semibold">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    {assignSuccess}
                  </div>
                )}

                <button
                  onClick={handleAssignAdmin}
                  disabled={!selectedAdminId || assigning}
                  className="w-full py-2.5 text-xs font-bold text-white bg-[#5c2d12] rounded-xl hover:bg-[#46210e] transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {assigning ? <><Loader2 className="w-3.5 h-3.5 animate-spin" /> Assigning...</> : <><UserPlus className="w-3.5 h-3.5" /> Assign Selected Admin</>}
                </button>
              </div>
            )}
        </div>
      </section>
    </div>
  );
}
