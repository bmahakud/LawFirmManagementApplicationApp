'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Activity, Briefcase, Calendar, ChevronDown, CreditCard, Crown, FilePenLine, FileText, Landmark, LayoutDashboard,
  LogOut, PanelLeftClose, PanelLeftOpen, PieChart, Scale, Settings, Store, UserCheck, Users, Wallet, X,
  Target, type LucideIcon,
} from 'lucide-react';
import { useTopbar } from '@/components/platform/TopbarContext';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';

type NavItem = { label: string; path: string; icon: LucideIcon };

const mainLinks = [
  { label: 'Dashboard', path: '/super-admin/dashboard', icon: LayoutDashboard },
  { label: 'Calendar', path: '/super-admin/calendar', icon: Calendar },
  { label: 'Cases', path: '/super-admin/cases', icon: Briefcase },
  { label: 'CRM & Leads', path: '/super-admin/crm', icon: Target },
  { label: 'Court Portals', path: '/super-admin/court-portals', icon: Landmark },
  { label: 'Shared Drafts', path: '/shared-annotations', icon: FilePenLine },
  { label: 'Activity Log', path: '/super-admin/audit', icon: Activity },
  { label: 'My Firms', path: '/super-admin/my-firms', icon: Store },
];

const navGroups = [
  {
    key: 'users',
    label: 'User Management',
    icon: Users,
    base: '/super-admin/users',
    items: [
      { label: 'Admin', path: '/super-admin/users/admin', icon: UserCheck },
      { label: 'Advocate', path: '/super-admin/users/advocate', icon: Briefcase },
      { label: 'Paralegal', path: '/super-admin/users/paralegal', icon: FileText },
      { label: 'Client', path: '/super-admin/users/client', icon: Users },
    ],
  },
  {
    key: 'finance',
    label: 'Finance',
    icon: PieChart,
    base: '/super-admin/finance',
    items: [
      { label: 'Overview', path: '/super-admin/finance', icon: Activity },
      { label: 'Client Invoices', path: '/super-admin/finance/client-invoices', icon: FileText },
      { label: 'My Bills', path: '/super-admin/finance/my-bills', icon: FileText },
      { label: 'Payouts', path: '/super-admin/finance/payouts', icon: CreditCard },
      { label: 'Expenses', path: '/super-admin/finance/expenses', icon: Wallet },
      { label: 'Reports', path: '/super-admin/finance/reports', icon: PieChart },
      { label: 'Subscriptions', path: '/super-admin/finance/subscriptions', icon: Crown },
    ],
  },
] as const;

const accountLinks = [
  { label: 'Profile', path: '/super-admin/profile', icon: UserCheck },
  { label: 'Settings', path: '/super-admin/settings', icon: Settings },
];

const matchesPath = (pathname: string, path: string) => pathname === path || pathname.startsWith(path + '/');

export default function SuperAdminSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const { isSidebarOpen, closeSidebar, isCollapsed, toggleCollapse } = useTopbar();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const groupId = useId();
  const activeGroup = navGroups.find(group => matchesPath(pathname, group.base))?.key;
  const [openGroups, setOpenGroups] = useState(() => ({
    users: activeGroup === 'users',
    finance: activeGroup === 'finance',
  }));

  useEffect(() => {
    if (activeGroup) setOpenGroups(current => ({ ...current, [activeGroup]: true }));
  }, [activeGroup, pathname]);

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
  }, [closeSidebar, isSidebarOpen]);

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (e) {
      console.error('Logout failed on backend:', e);
    } finally {
      clearDocumentSessionCache();
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_details');
      closeSidebar();
      router.push('/login');
    }
  };

  const renderSidebar = (collapsed: boolean, mobile = false) => {
    const rowClass = `advocate-sidebar-control flex min-h-[44px] w-full items-center gap-3 rounded-lg text-left text-sm font-medium transition-colors lg:min-h-10 ${collapsed ? 'justify-center' : 'px-2.5'}`;
    const labelClass = collapsed ? 'sr-only' : '';
    const showAccount = accountLinks.some(item => matchesPath(pathname, item.path));

    const renderLink = ({ label, path, icon: Icon }: NavItem, active = matchesPath(pathname, path)) => (
      <Link
        key={path}
        href={path}
        onNavigate={closeSidebar}
        aria-current={active ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={rowClass}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
        <span className={labelClass}>{label}</span>
      </Link>
    );

    return (
      <aside className="super-admin-sidebar flex h-full w-full min-h-0 flex-col overflow-hidden bg-advocate-sidebar text-advocate-sidebar-text lg:rounded-xl">
        <div className={`flex min-h-(--workspace-topbar-height) shrink-0 items-center gap-2 px-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2">
              <Scale aria-hidden="true" className="size-[18px] shrink-0 text-advocate-sidebar-muted" />
              <span className="truncate text-base font-bold tracking-tight">FirmManage</span>
            </div>
          )}
          <button
            type="button"
            onClick={mobile ? closeSidebar : toggleCollapse}
            title={mobile ? 'Close navigation' : collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            aria-label={mobile ? 'Close navigation' : collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className="advocate-sidebar-control shrink-0 rounded-lg p-1.5 transition-colors"
          >
            {mobile ? <X className="size-4" /> : collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        <nav aria-label="Super Admin navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3 pt-2">
          {mainLinks.map(item => renderLink(item, matchesPath(pathname, item.path) ||
            (item.path === '/super-admin/cases' && matchesPath(pathname, '/super-admin/documents'))))}
          {navGroups.map(({ key, label, icon: Icon, base, items }) => {
            const open = openGroups[key];
            const id = `${groupId}-${key}-${mobile ? 'mobile' : 'desktop'}`;
            return (
              <div key={key}>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={id}
                  title={collapsed ? label : undefined}
                  onClick={() => setOpenGroups(current => ({ ...current, [key]: !current[key] }))}
                  className={`${rowClass} ${activeGroup === key && !open ? 'bg-advocate-sidebar-active' : ''}`}
                >
                  <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
                  <span className={labelClass}>{label}</span>
                  {!collapsed && <ChevronDown aria-hidden="true" className={`ml-auto size-3.5 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />}
                </button>
                <div
                  id={id}
                  hidden={!open}
                  className={`mt-1 space-y-1 ${collapsed ? '' : 'ml-4 border-l border-advocate-sidebar-line pl-2'}`}
                >
                  {items.map(item => renderLink(item, item.path === base ? pathname === base : matchesPath(pathname, item.path)))}
                </div>
              </div>
            );
          })}
          {showAccount && (
            <div className="mt-3 space-y-1 border-t border-advocate-sidebar-line pt-3">
              {accountLinks.map(item => renderLink(item))}
            </div>
          )}
        </nav>

        <div className="mx-3 border-t border-advocate-sidebar-line py-2">
          <button type="button" onClick={handleLogout} title={collapsed ? 'Log Out' : undefined} className={rowClass}>
            <LogOut aria-hidden="true" className="size-4 shrink-0" />
            <span className={labelClass}>Log Out</span>
          </button>
        </div>
      </aside>
    );
  };

  return (
    <>
      <div className={`workspace-sidebar-frame hidden h-full shrink-0 transition-[width] duration-300 lg:flex ${isCollapsed ? 'w-20' : 'w-64'}`}>
        {renderSidebar(isCollapsed)}
      </div>
      <dialog
        ref={dialogRef}
        aria-label="Super Admin menu"
        onClose={closeSidebar}
        onClick={event => { if (event.target === event.currentTarget) closeSidebar(); }}
        className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-none w-64 max-w-[85vw] bg-transparent p-0 shadow-xl backdrop:bg-slate-950/40 lg:hidden"
      >
        {renderSidebar(false, true)}
      </dialog>
    </>
  );
}
