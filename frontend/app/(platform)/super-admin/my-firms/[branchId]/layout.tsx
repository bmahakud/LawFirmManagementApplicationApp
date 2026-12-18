'use client';

import { use, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { useTopbarTitle } from '@/components/platform/TopbarContext';
import { ArrowLeft, Building2 } from 'lucide-react';

export default function BranchDetailLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ branchId: string }>;
}) {
  const pathname = usePathname();
  const { branchId } = use(params);
  const basePath = `/super-admin/my-firms/${branchId}`;

  const [branchName, setBranchName] = useState('');
  const [branch, setBranch] = useState<any>(null);

  // Fetch branch name so we can push it to the topbar
  useEffect(() => {
    if (!branchId) return;
    customFetch(API.FIRMS.BRANCHES.DETAIL(branchId))
      .then((r) => r.json())
      .then((data) => {
        if (data?.branch_name) { setBranchName(data.branch_name); setBranch(data); }
      })
      .catch(() => {});
  }, [branchId]);

  // Push branch name into the shared topbar
  useTopbarTitle(branchName, 'Branch details and settings');

  const navItems = [
    { name: 'Overview', path: `${basePath}/overview` },
    { name: 'Advocates', path: `${basePath}/advocates` },
    { name: 'Paralegal', path: `${basePath}/paralegal` },
    { name: 'Clients', path: `${basePath}/clients` },
    { name: 'Settings', path: `${basePath}/settings` },
  ];

  return (
    <div className="workspace-stack">
      <header className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-start gap-4 p-5 sm:p-6">
          <Link href="/super-admin/my-firms" aria-label="Back to branches" className="mt-1 rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50"><ArrowLeft size={16} /></Link>
          <span className="hidden size-12 shrink-0 place-items-center rounded-xl bg-[#5c2d12] text-white sm:grid"><Building2 size={23} /></span>
          <div className="min-w-0 flex-1"><p className="text-[10px] font-semibold uppercase tracking-widest text-slate-500">Branch overview</p><h1 className="mt-1 break-words text-xl font-bold tracking-tight text-slate-900">{branchName || 'Branch details'}</h1><p className="mt-2 text-xs text-slate-500">{[branch?.branch_code, [branch?.city, branch?.state].filter(Boolean).join(', ')].filter(Boolean).join(' · ')}</p></div>
          {branch && <span className={`rounded-full border px-2.5 py-1 text-xs font-medium ${branch.is_active ? 'border-emerald-100 bg-emerald-50 text-emerald-700' : 'border-red-100 bg-red-50 text-red-700'}`}>{branch.is_active ? 'Active branch' : 'Inactive branch'}</span>}
        </div>
        <nav aria-label="Branch sections" className="flex gap-1 overflow-x-auto border-t border-slate-100 p-3">
          {navItems.map((item) => {
            const isActive = pathname.startsWith(item.path);
            return (
              <Link
                key={item.name}
                href={item.path}
                aria-current={isActive ? 'page' : undefined}
                className={`whitespace-nowrap rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors ${
                  isActive
                    ? 'bg-[#5c2d12] text-white'
                    : 'text-slate-600 hover:bg-[#f8f2ee] hover:text-[#5c2d12]'
                }`}
              >
                {item.name}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Tab Content */}
      <div>
        {children}
      </div>
    </div>
  );
}

