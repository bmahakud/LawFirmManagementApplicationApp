'use client';

import { Building2, Calendar, CheckCircle2, FileText, Mail, MapPin, PenTool, Phone, ShieldCheck, UserRound } from 'lucide-react';
import type { ReactNode } from 'react';
import { API_BASE_URL } from '@/lib/api';
import UserRelatedFirm from './UserRelatedFirm';
import UserRelatedBranch from './UserRelatedBranch';

const roleNames: Record<string, string> = { super_admin: 'Firm Owner', firm_owner: 'Firm Owner', platform_owner: 'Platform Owner', partner_manager: 'Partner Manager', admin: 'Firm Admin', advocate: 'Advocate', paralegal: 'Paralegal', client: 'Client' };

function Field({ label, value }: { label: string; value?: ReactNode }) {
  return <div className="min-w-0"><dt className="mb-1.5 text-xs font-medium text-slate-500">{label}</dt><dd className="break-words text-sm font-semibold leading-6 text-slate-800">{value || <span className="font-normal text-slate-400">Not provided</span>}</dd></div>;
}

function Card({ title, description, icon, children }: { title: string; description: string; icon: ReactNode; children: ReactNode }) {
  return <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
    <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4"><span className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-50 text-slate-600">{icon}</span><div><h2 className="text-sm font-semibold text-slate-900">{title}</h2><p className="mt-0.5 text-xs text-slate-500">{description}</p></div></div>
    <div className="p-5">{children}</div>
  </section>;
}

export default function UserProfileOverview({ user, onEdit, showFirmDetails = false, associatedBranch }: { user: any; onEdit?: () => void; showFirmDetails?: boolean; associatedBranch?: { id: string | null } }) {
  const name = `${user.first_name || ''} ${user.last_name || ''}`.trim() || user.username || 'User';
  const initials = `${user.first_name?.[0] || user.username?.[0] || 'U'}${user.last_name?.[0] || ''}`.toUpperCase();
  const role = roleNames[user.user_type] || String(user.user_type || 'User').replaceAll('_', ' ');
  const photo = user.profile_image ? (user.profile_image.startsWith('http') ? user.profile_image : `${API_BASE_URL}${user.profile_image}`) : null;
  const date = (value?: string) => value ? new Date(value.length === 10 ? `${value}T00:00:00` : value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined;
  const checks = [{ label: 'Email address', detail: user.email || 'No email provided', verified: user.is_email_verified, icon: <Mail size={16} /> }, { label: 'Phone number', detail: user.phone_number || 'No phone provided', verified: user.is_phone_verified, icon: <Phone size={16} /> }, { label: 'Identity documents', detail: 'Document verification', verified: user.is_document_verified, icon: <FileText size={16} /> }];
  return <div className="space-y-4 pb-6">
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 p-5">
        <div className="flex min-w-0 items-center gap-4">
          <div className="grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-[#0e2340] text-lg font-semibold text-white">{photo ? <img src={photo} alt={name} className="size-full object-cover" /> : initials}</div>
          <div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">User overview</p><h1 className="mt-0.5 break-words text-2xl font-bold tracking-tight text-slate-900">{name}</h1><p className="mt-1 text-sm text-slate-500">{role}</p></div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold ${user.is_active ? 'border-emerald-100 bg-emerald-50 text-emerald-700' : 'border-red-100 bg-red-50 text-red-700'}`}><span className={`size-1.5 rounded-full ${user.is_active ? 'bg-emerald-500' : 'bg-red-500'}`} />{user.is_active ? 'Active account' : 'Inactive account'}</span>
          {onEdit && <button onClick={onEdit} className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"><PenTool size={14} />Edit profile</button>}
        </div>
      </div>
      <div className="grid divide-y divide-slate-100 lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        <section className="min-w-0 p-5"><h2 className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Building2 size={15} />Firm association</h2><p className="break-words text-base font-semibold text-slate-900">{user.firm_name || 'No firm assigned'}</p><p className="mt-1 text-xs text-slate-500">{user.available_firms?.[0]?.branch_name || 'No branch assigned'}</p><p className="mt-4 text-xs text-slate-500">Member since <span className="font-medium text-slate-700">{date(user.created_at) || '—'}</span></p></section>
        <section className="min-w-0 p-5"><h2 className="mb-4 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Phone size={15} />Contact details</h2><dl className="space-y-3"><Field label="Email address" value={user.email} /><Field label="Phone number" value={user.phone_number} /></dl></section>
        <section className="min-w-0 p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><ShieldCheck size={15} />Verification</h2><span className="text-xs font-medium text-slate-400">{checks.filter(c => c.verified).length} / 3 verified</span></div>
          <div className="space-y-2">{checks.map(check => <div key={check.label} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50/80 px-3 py-2"><span className="text-xs font-medium text-slate-600">{check.label}</span><span className={`inline-flex shrink-0 items-center gap-1 text-xs font-semibold ${check.verified ? 'text-emerald-700' : 'text-amber-700'}`}>{check.verified ? <CheckCircle2 size={13} /> : <span className="size-1.5 rounded-full bg-amber-400" />}{check.verified ? 'Verified' : 'Pending'}</span></div>)}</div>
        </section>
      </div>
    </section>
    {showFirmDetails && <UserRelatedFirm firmId={(typeof user.firm === 'object' ? user.firm?.id : user.firm) || user.associated_firms?.[0]?.id} name={user.firm_name} />}
    {associatedBranch && <UserRelatedBranch branchId={associatedBranch.id} />}
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Personal details" description="Additional identity information" icon={<UserRound size={18} />}><dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2"><Field label="Username" value={user.username} /><Field label="Account role" value={role} /><Field label="Gender" value={{ M: 'Male', F: 'Female', O: 'Other' }[user.gender as string]} /><Field label="Date of birth" value={date(user.date_of_birth)} /></dl></Card>
      <Card title="Account details" description="Dates and security configuration" icon={<Calendar size={18} />}><dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2"><Field label="Account created" value={date(user.created_at)} /><Field label="Last updated" value={date(user.updated_at)} /><Field label="Password configured" value={user.password_set ? 'Yes' : 'No'} /></dl></Card>
    </div>
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="Address" description="Residential or office location" icon={<MapPin size={18} />}><dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2"><Field label="Address line 1" value={user.address_line_1} /><Field label="Address line 2" value={user.address_line_2} /><Field label="City" value={user.city} /><Field label="State" value={user.state} /><Field label="Country" value={user.country} /><Field label="Postal code" value={user.postal_code} /></dl></Card>
      <Card title="Identification & professional records" description="Aadhaar, PAN and Bar Council registration" icon={<FileText size={18} />}><dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2"><Field label="Aadhaar number" value={user.aadhar_number} /><Field label="PAN number" value={user.pan_number} /><Field label="Bar Council registration" value={user.bar_council_registration} /><Field label="Bar Council state" value={user.bar_council_state} /></dl></Card>
    </div>
  </div>;
}
