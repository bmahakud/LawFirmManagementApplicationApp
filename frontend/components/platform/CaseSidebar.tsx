'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Calendar, CalendarDays, CreditCard, FilePenLine, FileText, LayoutDashboard,
  PanelLeftClose, PanelLeftOpen, PenTool, X,
} from 'lucide-react';
import { useTopbar } from '@/components/platform/TopbarContext';
import { useCaseNavigation } from '@/components/platform/CaseNavigationGuard';
import {
  CASE_SECTIONS, caseRegisterHref, caseWorkspaceHref, withCaseDirectory,
  type CaseDirectory, type CaseSection, type CaseWorkspacePortal, type DocumentSection,
} from '@/lib/caseWorkspace';

const icons = {
  Overview: LayoutDashboard,
  Hearings: CalendarDays,
  Documents: FileText,
  Drafting: PenTool,
  Billing: CreditCard,
};

export default function CaseSidebar({ portal, caseId, section, documents, directory }: {
  portal: CaseWorkspacePortal;
  caseId: string;
  section: CaseSection;
  documents: DocumentSection;
  directory: CaseDirectory | null;
}) {
  const { isSidebarOpen, closeSidebar } = useTopbar();
  const { confirmNavigation } = useCaseNavigation();
  const [collapsed, setCollapsed] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const casesUrl = `/${portal}/cases`;
  const caseUrl = `${casesUrl}/${encodeURIComponent(caseId)}`;
  const portalLinks = [
    { label: 'Shared Drafts', href: '/shared-annotations', icon: FilePenLine },
    { label: 'Calendar', href: `/${portal}/calendar`, icon: Calendar },
    { label: 'Portal Home', href: `/${portal}/dashboard`, icon: LayoutDashboard },
  ];

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const update = () => {
      if (desktop.matches && isSidebarOpen) closeSidebar();
      else if (isSidebarOpen && !dialog.open) dialog.showModal();
      else if (!isSidebarOpen && dialog.open) dialog.close();
    };
    update();
    desktop.addEventListener('change', update);
    return () => desktop.removeEventListener('change', update);
  }, [isSidebarOpen, closeSidebar]);

  const onNavigate = (event: { preventDefault: () => void }) => {
    if (!confirmNavigation()) event.preventDefault();
    else closeSidebar();
  };

  const sidebar = (compact: boolean, mobile = false) => (
    <aside className="flex h-full w-full min-h-0 flex-col overflow-y-auto bg-advocate-sidebar text-advocate-sidebar-text lg:rounded-xl">
      <div className={`flex shrink-0 px-3 pb-1 pt-2 ${compact ? 'flex-col items-center gap-1' : 'min-h-12 items-center justify-between gap-1'}`}>
        <Link
          href={caseRegisterHref(casesUrl, directory)}
          onNavigate={onNavigate}
          title="Back to Cases"
          className="advocate-sidebar-control flex min-h-8 items-center gap-2 rounded-lg px-2 text-sm font-semibold transition-colors"
        >
          <ArrowLeft className="size-4 shrink-0" />
          <span className={compact ? 'sr-only' : ''}>Back to Cases</span>
        </Link>
        <button
          type="button"
          onClick={mobile ? closeSidebar : () => setCollapsed(value => !value)}
          aria-label={mobile ? 'Close case menu' : compact ? 'Expand case sidebar' : 'Collapse case sidebar'}
          title={mobile ? 'Close case menu' : compact ? 'Expand case sidebar' : 'Collapse case sidebar'}
          className="advocate-sidebar-control shrink-0 rounded-lg p-1.5 transition-colors"
        >
          {mobile ? <X className="size-4" /> : compact ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>

      <nav aria-label="Case workspace" className="space-y-1 px-3 pb-3 pt-2">
        {CASE_SECTIONS.map(name => {
          const Icon = icons[name];
          const active = section === name;
          return (
            <Link
              key={name}
              href={withCaseDirectory(caseWorkspaceHref(caseUrl, name, documents), directory)}
              scroll={false}
              onNavigate={onNavigate}
              aria-current={active ? 'page' : undefined}
              title={compact ? name : undefined}
              className={`advocate-sidebar-control flex min-h-[44px] items-center gap-3 rounded-lg text-sm font-medium transition-colors lg:min-h-10 ${compact ? 'justify-center' : 'px-2.5'}`}
            >
              <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
              <span className={compact ? 'sr-only' : ''}>{name}</span>
            </Link>
          );
        })}
      </nav>

      <nav aria-label="Portal shortcuts" className="mx-3 space-y-1 border-t border-advocate-sidebar-line py-3">
        {portalLinks.map(({ label, href, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            onNavigate={onNavigate}
            title={compact ? label : undefined}
            className={`advocate-sidebar-control flex min-h-[44px] items-center gap-3 rounded-lg text-sm font-medium transition-colors lg:min-h-10 ${compact ? 'justify-center' : 'px-2.5'}`}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
            <span className={compact ? 'sr-only' : ''}>{label}</span>
          </Link>
        ))}
      </nav>
    </aside>
  );

  return (
    <>
      <div className={`hidden h-full shrink-0 workspace-sidebar-frame transition-[width] duration-200 lg:block ${collapsed ? 'w-20' : 'w-64'}`}>
        {sidebar(collapsed)}
      </div>
      <dialog
        ref={dialogRef}
        aria-label="Case menu"
        onClose={closeSidebar}
        onClick={event => { if (event.target === event.currentTarget) closeSidebar(); }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-64 max-w-[85vw] bg-advocate-sidebar p-0 shadow-xl backdrop:bg-slate-950/40 lg:hidden"
      >
        {sidebar(false, true)}
      </dialog>
    </>
  );
}
