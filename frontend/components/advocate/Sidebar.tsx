'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Scale, LayoutDashboard, Briefcase, Calendar, MessageSquare, LogOut, Users, Plus, Landmark,
  UserCheck, Settings, X, IndianRupee, UserCog, ChevronsUpDown,
  Check, RefreshCw, PanelLeftClose, PanelLeftOpen, Target, FilePenLine,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTopbar } from '@/components/platform/TopbarContext';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';

const navItems = [
  { label: 'Dashboard', path: '/advocate/dashboard', icon: LayoutDashboard },
  { label: 'My Clients', path: '/advocate/clients', icon: Users },
  { label: 'CRM & Leads', path: '/advocate/crm', icon: Target },
  { label: 'Cases', path: '/advocate/cases', icon: Briefcase },
  { label: 'Court Portals', path: '/advocate/court-portals', icon: Landmark },
  { label: 'Shared Drafts', path: '/shared-annotations', icon: FilePenLine },
  { label: 'My Paralegals', path: '/advocate/paralegals', icon: UserCog },
  { label: 'Calendar', path: '/advocate/calendar', icon: Calendar },
  { label: 'Time & Billing', path: '/advocate/billing', icon: IndianRupee },
  { label: 'Client Chat', path: '/advocate/chat', icon: MessageSquare },
];

const accountItems = [
  { label: 'Profile', path: '/advocate/profile', icon: UserCheck },
  { label: 'Settings', path: '/advocate/settings', icon: Settings },
];

export default function AdvocateSidebar() {
  const router = useRouter();
  const { isSidebarOpen, closeSidebar, isCollapsed, toggleCollapse } = useTopbar();
  const pathname = usePathname();
  const isActive = (path: string) => {
    if (path === '/advocate/dashboard' && pathname === '/advocate') return true;
    if (path === '/advocate/cases') {
      return pathname.startsWith('/advocate/cases') || pathname.startsWith('/advocate/documents');
    }
    return pathname.startsWith(path);
  };

  // Firm switcher state
  const [showFirmSwitcher, setShowFirmSwitcher] = useState(false);
  const [availableFirms, setAvailableFirms] = useState<any[]>([]);
  const [activeFirm, setActiveFirm] = useState<any>(null);
  const [switching, setSwitching] = useState<string | null>(null);

  // Load user details from localStorage + fetch fresh data
  useEffect(() => {
    const stored = localStorage.getItem('user_details');
    if (stored) {
      try {
        const user = JSON.parse(stored);
        setActiveFirm({ firm: user.firm, firm_name: user.firm_name });
        if (user.available_firms) setAvailableFirms(user.available_firms);
      } catch { }
    }
    // Fetch fresh user data to get available_firms
    customFetch(API.USERS.ME)
      .then(r => r.json())
      .then(me => {
        if (me.available_firms) {
          setAvailableFirms(me.available_firms);
          const active = me.available_firms.find((f: any) => f.is_last_active);
          if (active) setActiveFirm(active);
        }
      })
      .catch(() => { });
  }, []);

  const handleSwitchFirm = async (membership: any) => {
    if (membership.is_last_active) {
      setShowFirmSwitcher(false);
      return;
    }
    setSwitching(membership.id);
    try {
      const res = await customFetch(API.USERS.SWITCH_FIRM, {
        method: 'POST',
        body: JSON.stringify({ firm_id: membership.firm }),
      });
      const data = await res.json();
      if (res.ok) {
        setAvailableFirms(prev =>
          prev.map(f => ({ ...f, is_last_active: f.id === membership.id }))
        );
        setActiveFirm(membership);

        if (data.user) {
          localStorage.setItem('user_details', JSON.stringify(data.user));
        }

        setShowFirmSwitcher(false);
        window.location.href = '/advocate/dashboard';
      }
    } catch (e) {
      console.error('Switch failed', e);
    } finally {
      setSwitching(null);
    }
  };

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (e) {
      console.error('Logout failed on backend:', e);
    } finally {
      clearDocumentSessionCache();
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_details');
      router.push('/login');
    }
  };

  const firmInitials = (name: string) =>
    name?.split(' ').map(w => w[0]).join('').toUpperCase().slice(0, 2) || 'F';

  const renderSidebar = (collapsed: boolean, mobile = false) => {
    const renderNavItem = ({ label, path, icon: Icon }: (typeof navItems)[number]) => (
      <Link
        key={path}
        href={path}
        onClick={closeSidebar}
        aria-current={isActive(path) ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={`advocate-sidebar-control flex min-h-[44px] items-center gap-3 rounded-lg text-sm font-medium transition-colors lg:min-h-10 ${collapsed ? 'justify-center' : 'px-2.5'}`}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
        <span className={collapsed ? 'sr-only' : ''}>{label}</span>
      </Link>
    );

    const firmName = activeFirm?.firm_name || 'My Firm';

    return (
      <aside className="flex h-full w-full min-h-0 flex-col overflow-hidden bg-advocate-sidebar text-advocate-sidebar-text lg:rounded-xl">
        <div className={`flex min-h-(--workspace-topbar-height) shrink-0 items-center gap-2 px-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2">
              <Scale aria-hidden="true" className="size-[18px] shrink-0 text-advocate-sidebar-muted" />
              <span className="truncate text-base font-bold tracking-tight">AdvocatePortal</span>
            </div>
          )}
          <button
            type="button"
            onClick={mobile ? closeSidebar : toggleCollapse}
            aria-label={mobile ? 'Close navigation' : collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            title={mobile ? 'Close navigation' : collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
            className="advocate-sidebar-control shrink-0 rounded-lg p-1.5 transition-colors"
          >
            {mobile ? <X className="size-4" /> : collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3 pt-2">
          {availableFirms.length > 0 && (
            <button
              type="button"
              onClick={() => setShowFirmSwitcher(true)}
              aria-label={`Switch firm. Active firm is ${firmName}`}
              title={collapsed ? firmName : undefined}
              className={`advocate-sidebar-control flex w-full items-center gap-2.5 rounded-lg bg-advocate-sidebar-card py-2.5 transition-colors hover:bg-advocate-sidebar-active ${collapsed ? 'justify-center' : 'px-2'}`}
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-advocate-sidebar-badge text-xs font-semibold text-advocate-sidebar-text">
                {firmInitials(firmName)}
              </span>
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block text-[11px] leading-tight">Active firm</span>
                    <span className="mt-1 line-clamp-2 break-words text-sm font-medium leading-tight text-advocate-sidebar-text">
                      {firmName}
                    </span>
                  </span>
                  {availableFirms.length > 1 && <ChevronsUpDown aria-hidden="true" className="size-3.5 shrink-0" />}
                </>
              )}
            </button>
          )}

          <nav aria-label="Advocate navigation" className="mt-3 space-y-1">
            {navItems.map(renderNavItem)}
          </nav>

          <Link
            href="/advocate/cases/new"
            onClick={closeSidebar}
            title={collapsed ? 'Create Case' : undefined}
            className="mt-3 flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-advocate-brand-tint px-1 text-sm font-semibold text-advocate-brand-ink transition-colors hover:bg-advocate-brand-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-advocate-brand-border lg:min-h-10"
          >
            <Plus aria-hidden="true" className="size-4 shrink-0" />
            <span className={collapsed ? 'sr-only' : ''}>Create Case</span>
          </Link>

          {(isActive('/advocate/profile') || isActive('/advocate/settings')) && (
            <nav aria-label="Account Context" className="mt-3 space-y-1 border-t border-advocate-sidebar-line pt-3">
              {!collapsed && <p className="px-2.5 text-xs font-medium">Account Context</p>}
              {accountItems.map(renderNavItem)}
            </nav>
          )}
        </div>

        <div className="mx-3 shrink-0 border-t border-advocate-sidebar-line py-2">
          <button
            type="button"
            onClick={handleLogout}
            title={collapsed ? 'Sign Out' : undefined}
            className={`advocate-sidebar-control flex min-h-[44px] w-full items-center gap-2 rounded-lg text-sm transition-colors lg:min-h-9 ${collapsed ? 'justify-center' : 'px-2.5'}`}
          >
            <LogOut aria-hidden="true" className="size-4 shrink-0" />
            <span className={collapsed ? 'sr-only' : ''}>Sign Out</span>
          </button>
        </div>
      </aside>
    );
  };

  return (
    <>
      <div className={`hidden lg:flex ${isCollapsed ? 'w-20' : 'w-64'} h-full shrink-0 workspace-sidebar-frame transition-[width] duration-300`}>
        {renderSidebar(isCollapsed)}
      </div>

      <AnimatePresence>
        {isSidebarOpen && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={closeSidebar}
              className="absolute inset-0 bg-black/40 backdrop-blur-sm"
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', damping: 25, stiffness: 200 }}
              className="absolute inset-y-0 left-0 w-64 max-w-[85vw] shadow-2xl"
            >
              {renderSidebar(false, true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── FIRM SWITCHER MODAL ── */}
      <AnimatePresence>
        {showFirmSwitcher && (
          <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowFirmSwitcher(false)}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, y: 40, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 40, scale: 0.96 }}
              transition={{ type: 'spring', damping: 28, stiffness: 300 }}
              className="relative w-full max-w-sm bg-white rounded-2xl shadow-2xl overflow-hidden"
            >
              <div className="px-6 pt-6 pb-4 border-b border-gray-100">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="text-base font-bold text-gray-900">Switch Firm</h2>
                    <p className="text-xs font-semibold text-gray-400 mt-0.5">Select your active law firm workspace</p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close firm switcher"
                    onClick={() => setShowFirmSwitcher(false)}
                    className="p-2 rounded-xl hover:bg-gray-100 text-gray-400 hover:text-gray-700 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-3 space-y-1.5 max-h-80 overflow-y-auto">
                {availableFirms.map((membership) => {
                  const isCurrentFirm = membership.is_last_active;
                  const isLoading = switching === membership.id;
                  return (
                    <button
                      key={membership.id}
                      onClick={() => handleSwitchFirm(membership)}
                      disabled={isLoading}
                      className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-xl transition-all text-left group ${isCurrentFirm
                        ? 'bg-advocate-brand-ink/8 border border-advocate-brand-ink/20'
                        : 'hover:bg-gray-50 border border-transparent hover:border-gray-200'
                        }`}
                    >
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-sm font-bold shadow-sm shrink-0 ${isCurrentFirm ? 'bg-advocate-brand-ink text-white' : 'bg-gray-100 text-gray-600 group-hover:bg-advocate-brand-ink/10 group-hover:text-advocate-brand-ink'
                        }`}>
                        {firmInitials(membership.firm_name)}
                      </div>

                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-bold truncate ${isCurrentFirm ? 'text-advocate-brand-ink' : 'text-gray-800'}`}>
                          {membership.firm_name}
                        </p>
                        <p className="text-[11px] font-semibold text-gray-400 capitalize mt-0.5">
                          {membership.user_type}
                          {membership.branch_name && ` · ${membership.branch_name}`}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isLoading ? (
                          <RefreshCw className="w-4 h-4 text-advocate-brand-ink animate-spin" />
                        ) : isCurrentFirm ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-bold text-advocate-brand-ink uppercase tracking-wide">Active</span>
                            <div className="w-5 h-5 bg-advocate-brand-ink rounded-full flex items-center justify-center">
                              <Check className="w-3 h-3 text-white" />
                            </div>
                          </div>
                        ) : (
                          <div className="w-5 h-5 rounded-full border-2 border-gray-200 group-hover:border-advocate-brand-ink/40 transition-colors" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              <div className="px-6 py-4 border-t border-gray-100 bg-gray-50/50">
                <p className="text-[11px] font-semibold text-gray-400 text-center">
                  Switching firms reloads your entire workspace — cases, clients, and documents.
                </p>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
