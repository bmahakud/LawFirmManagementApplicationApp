'use client';

import Link from 'next/link';
import { useState } from 'react';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { toast } from 'react-hot-toast';
import { fetchAllPages } from '@/lib/fetch-all-pages';

export function UserDirectoryActions({ createHref, label, joinRole }: { createHref?: string; label: string; joinRole?: string }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState('');
  const [open, setOpen] = useState(false);
  const [branches, setBranches] = useState<{ id: string; branch_name: string }[]>([]);
  const [branch, setBranch] = useState('');
  const [loadingBranches, setLoadingBranches] = useState(false);
  const [branchError, setBranchError] = useState('');
  const [canChooseBranch, setCanChooseBranch] = useState(false);
  const [linkBranchName, setLinkBranchName] = useState<string | null>(null);
  async function openInvitation() {
    setOpen(true);
    setLink('');
    setBranch('');
    setLinkBranchName(null);
    setBranchError('');
    setBranches([]);
    setLoadingBranches(true);
    try {
      const session = JSON.parse(localStorage.getItem('user_details') || '{}');
      const chooseBranch = session.user_type === 'super_admin';
      setCanChooseBranch(chooseBranch);
      if (!chooseBranch) {
        setLoadingBranches(false);
        await createLink(false);
        return;
      }
      const firmId = typeof session.firm === 'object' ? session.firm?.id : session.firm;
      const records = await fetchAllPages(API.FIRMS.BRANCHES.LIST);
      setBranches(records.filter(item => item.is_active !== false && firmId && String(typeof item.firm === 'object' ? item.firm?.id : item.firm) === String(firmId)));
    } catch { setBranchError('Could not load branches. Please retry before generating a link.'); }
    finally { setLoadingBranches(false); }
  }
  async function createLink(chooseBranch = canChooseBranch) {
    setBusy(true);
    try {
      const response = await customFetch(API.JOIN_LINKS.CREATE, { method: 'POST', body: JSON.stringify({ user_type: joinRole, ...(chooseBranch ? { branch: branch || null } : {}), max_uses: 0, expires_at: null }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || data.detail || data.branch?.[0] || 'Failed to create join link');
      setLink(`${window.location.origin}/join/${data.id}`);
      setLinkBranchName(data.branch_name || null);
    } catch (error: any) { toast.error(error.message); } finally { setBusy(false); }
  }
  return <div className="flex flex-wrap items-center gap-2">
    {createHref && <Link href={createHref} className="rounded-lg bg-[#0e2340] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#15345d]">Add {label} →</Link>}
    {joinRole && <button type="button" disabled={busy} onClick={openInvitation} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 disabled:opacity-50">Join with Link</button>}
    {open && <div role="dialog" aria-modal="true" aria-label="Share join link" className="fixed inset-0 z-50 grid place-items-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md space-y-5 rounded-xl bg-white p-6 shadow-xl">
        <div><p className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">Team invitation</p><h2 className="text-lg font-semibold text-slate-900">{link ? 'Share join link' : `Invite ${label}`}</h2><p className="mt-2 text-sm leading-6 text-slate-500">{link ? `Share this link to invite a ${label.toLowerCase()}.` : canChooseBranch ? 'Choose a branch for new members, or leave it unassigned to assign later.' : 'New members will automatically join your associated branch. If you have no branch, they will join without one.'}</p></div>
        {link ? <>
          <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700"><span className="font-semibold">Branch: </span>{linkBranchName || branches.find(item => item.id === branch)?.branch_name || 'Unassigned · assign later'}</div>
          <input aria-label="Join link" readOnly value={link} onFocus={e => e.target.select()} className="w-full rounded-lg border border-slate-200 p-3 text-sm text-slate-700" />
        </> : canChooseBranch ? <div>
          <label htmlFor="invitation-branch" className="mb-2 block text-sm font-semibold text-slate-700">Assign branch <span className="font-normal text-slate-400">(optional)</span></label>
          <select id="invitation-branch" value={branch} onChange={e => setBranch(e.target.value)} disabled={loadingBranches || busy} className="w-full rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-900"><option value="">{loadingBranches ? 'Loading branches…' : 'No branch — assign later'}</option>{branches.map(item => <option key={item.id} value={item.id}>{item.branch_name}</option>)}</select>
          {branchError && <p role="alert" className="mt-2 text-xs text-red-600">{branchError} <button onClick={openInvitation} className="underline">Retry</button></p>}
          {!loadingBranches && !branchError && !branches.length && <p className="mt-2 text-xs text-slate-500">No active branches yet. Members can join your firm without a branch.</p>}
        </div> : busy ? <p role="status" className="text-sm text-slate-500">Generating your invitation…</p> : null}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-600">{link ? 'Close' : 'Cancel'}</button>
          {link ? <button type="button" onClick={async () => { try { await navigator.clipboard.writeText(link); toast.success('Link copied'); } catch { toast.error('Select and copy the link above.'); } }} className="rounded-lg bg-[#0e2340] px-3 py-2 text-sm text-white">Copy link</button> : <button type="button" onClick={() => createLink()} disabled={busy || loadingBranches || !!branchError} className="rounded-lg bg-[#0e2340] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Generating…' : 'Generate link'}</button>}
        </div>
      </div>
    </div>}
  </div>;
}
