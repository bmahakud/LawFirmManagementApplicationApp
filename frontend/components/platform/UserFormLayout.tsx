'use client';

import { useRef, type ReactNode } from 'react';
import { UserRound, ShieldCheck, Building2, MapPin, FileText } from 'lucide-react';

export const userRoleLabel = (role?: string) => ({ super_admin: 'Firm Owner', partner_manager: 'Partner Manager', admin: 'Firm Admin', advocate: 'Advocate', paralegal: 'Paralegal', client: 'Client', platform_owner: 'Platform Owner' }[role || ''] || role?.replaceAll('_', ' ') || 'Team member');

export function UserFormHeader({ title, description, actions, eyebrow }: { title: string; description?: string; actions?: ReactNode; eyebrow?: string }) {
  return <header className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
    <div className="flex items-center gap-4"><span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[#0e2340] text-white"><UserRound size={22} /></span><div><p className="text-[10px] font-semibold uppercase tracking-[.16em] text-slate-400">{eyebrow || 'Account details'}</p><h1 className="mt-1 text-xl font-bold tracking-tight text-slate-900">{title}</h1>{description && <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">{description}</p>}</div></div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </header>;
}

export function UserFormColumns({ left, right, user = {} }: { left: ReactNode; right: ReactNode; user?: any }) {
  const root = useRef<HTMLDivElement>(null);
  const name = `${user.first_name || ''} ${user.last_name || ''}`.trim();
  const sections = [{ label: 'Account', match: /contact|account|profile information/i, icon: UserRound }, { label: 'Identity', match: /identity|personal/i, icon: ShieldCheck }, { label: 'Address & firm', match: /address|location/i, icon: MapPin }, { label: 'Professional', match: /professional/i, icon: FileText }];
  function navigate(match: RegExp) {
    const heading = [...(root.current?.querySelectorAll('h3, h4') || [])].find(h => match.test(h.textContent || ''));
    heading?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return <div ref={root} className="user-form-layout">
    <nav aria-label="Form sections" className="mb-4 flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2">
      {sections.map(({ label, match, icon: Icon }, i) => <button key={label} type="button" onClick={() => navigate(match)} className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900"><span className="grid size-5 place-items-center rounded-full bg-slate-100 text-[10px] font-semibold">{i + 1}</span><Icon size={13} /><span>{label}</span></button>)}
    </nav>
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
      <div className="user-form-main min-w-0">{left}</div>
      <aside className="user-form-sidebar min-w-0 space-y-4 xl:sticky xl:top-4">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="border-b border-slate-100 px-5 py-4"><p className="text-xs font-semibold text-slate-800">Account preview</p><p className="mt-1 text-xs text-slate-400">Updates as you enter details</p></div><div className="p-5"><div className="mb-4 flex items-center gap-3"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#0e2340] text-sm font-semibold text-white">{`${user.first_name?.[0] || ''}${user.last_name?.[0] || ''}`.toUpperCase() || <UserRound size={20} />}</span><div className="min-w-0"><p className="break-words text-sm font-semibold text-slate-800">{name || 'New team member'}</p><span className="mt-1 inline-block rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">{userRoleLabel(user.user_type)}</span></div></div><dl className="space-y-3 text-xs"><div><dt className="text-slate-400">Email</dt><dd className="mt-1 break-all font-medium text-slate-700">{user.email || 'Not entered yet'}</dd></div><div><dt className="text-slate-400">Phone</dt><dd className="mt-1 font-medium text-slate-700">{user.phone_number || 'Not entered yet'}</dd></div>{user.firm_name && <div><dt className="flex items-center gap-1 text-slate-400"><Building2 size={12} />Law firm</dt><dd className="mt-1 font-medium text-slate-700">{user.firm_name}</dd></div>}</dl></div></section>
        {right}
      </aside>
    </div>
  </div>;
}
