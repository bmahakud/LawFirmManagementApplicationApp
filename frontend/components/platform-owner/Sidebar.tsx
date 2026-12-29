'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import { useState, useEffect } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import Link from 'next/link';

import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';

import {
  Scale, LayoutDashboard, Building2, BarChart3,
  Settings, ChevronRight, LogOut, Users,
  TrendingUp, ChevronDown, UserCheck, CreditCard,
  ShieldCheck, X, IndianRupee, FileText, Receipt, Calendar, PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTopbar } from '@/components/platform/TopbarContext';

const userSubItems = [
  { label: 'Firm Owner', path: '/platform-owner/users/super-admin', icon: ShieldCheck },
  { label: 'Advocates', path: '/platform-owner/users/advocates', icon: UserCheck },
  { label: 'Clients', path: '/platform-owner/users/clients', icon: Users },
  { label: 'Partner Managers', path: '/platform-owner/partners', icon: UserCheck },
  { label: 'Sales Persons', path: '/platform-owner/sales', icon: TrendingUp },
];

const navItems = [
  { label: 'Dashboard', path: '/platform-owner', icon: LayoutDashboard },
  { label: 'Calendar', path: '/platform-owner/calendar', icon: Calendar },
];

const financeSubItems = [
  { label: 'Overview', path: '/platform-owner/finance', icon: IndianRupee },
  { label: 'Platform Invoices', path: '/platform-owner/finance/platform-invoices', icon: Receipt },
  { label: 'Client Invoices', path: '/platform-owner/finance/invoices', icon: FileText },
  { label: 'Subscriptions', path: '/platform-owner/finance/subscriptions', icon: CreditCard },
  { label: 'Reports', path: '/platform-owner/finance/reports', icon: BarChart3 },
];

export default function Sidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarOpen, closeSidebar, isCollapsed, toggleCollapse } = useTopbar();

  const [userMenuOpen, setUserMenuOpen] = useState(
    () => pathname.startsWith('/platform-owner/users/super-admin') ||
      pathname.startsWith('/platform-owner/users/advocates') ||
      pathname.startsWith('/platform-owner/users/clients') ||
      pathname.startsWith('/platform-owner/partners') ||
      pathname.startsWith('/platform-owner/sales')
  );

  const [financeMenuOpen, setFinanceMenuOpen] = useState(
    () => pathname.startsWith('/platform-owner/finance') || pathname.startsWith('/platform-owner/billing')
  );

  useEffect(() => {
    if (pathname.startsWith('/platform-owner/users/super-admin') ||
      pathname.startsWith('/platform-owner/users/advocates') ||
      pathname.startsWith('/platform-owner/users/clients') ||
      pathname.startsWith('/platform-owner/partners') ||
      pathname.startsWith('/platform-owner/sales')) {
      setUserMenuOpen(true);
    }
    if (pathname.startsWith('/platform-owner/finance') || pathname.startsWith('/platform-owner/billing')) {
      setFinanceMenuOpen(true);
    }
  }, [pathname]);

  const isActive = (path: string) =>
    path === '/platform-owner' ? pathname === '/platform-owner' : pathname.startsWith(path);

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      clearDocumentSessionCache();
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_details');
      router.push('/login');
    }
  };

  const navRow = (active: boolean) =>
    `group relative flex items-center ${isCollapsed ? 'justify-center px-0' : 'justify-between px-3'} py-2.5 rounded-xl transition-all duration-200 cursor-pointer ${active ? 'bg-[#071526]/8 text-[#071526]' : 'text-gray-900 hover:bg-gray-50 hover:text-black'
    }`;
  const iconBox = (active: boolean) =>
    `w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${active ? 'bg-[#071526]/10' : 'bg-gray-100 group-hover:bg-gray-200'
    }`;
  const iconColor = (active: boolean) =>
    `w-4 h-4 ${active ? 'text-[#071526]' : 'text-gray-700 group-hover:text-gray-900'}`;

  const renderSidebar = (collapsed: boolean) => (
    <aside className="h-full w-full bg-white lg:rounded-xl lg:border lg:border-gray-200 flex flex-col overflow-hidden transition-all duration-300">
      {/* Logo */}
      <div className={`px-4 py-5 border-b border-gray-100 flex items-center ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#071526] rounded-lg flex items-center justify-center shadow-md shrink-0">
              <Scale className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-lg text-gray-950 tracking-tight truncate">
              Ant<span className="text-[#071526]">Legal</span>
            </span>
          </div>
        )}

        <button
          onClick={toggleCollapse}
          title={collapsed ? "Expand Sidebar" : "Collapse Sidebar"}
          className="hidden lg:flex p-2 rounded-xl text-gray-700 hover:text-gray-950 hover:bg-gray-100 transition-colors"
        >
          {collapsed ? <PanelLeftOpen className="w-5 h-5" /> : <PanelLeftClose className="w-5 h-5" />}
        </button>

        <button type="button" aria-label="Close navigation" onClick={closeSidebar} className="lg:hidden p-2 text-gray-700 hover:text-gray-950">
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Nav */}
      <nav className="flex-1 px-3 py-5 space-y-0.5 overflow-y-auto">
        {!collapsed && (
          <div className="px-3 mb-3 lg:hidden">
            <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-gray-800">
              Platform Owner
            </span>
          </div>
        )}

        {/* Main Nav Items */}
        {navItems.map(({ label, path, icon: Icon }) => {
          const active = isActive(path);
          return (
            <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
              <div className={navRow(active)}>
                {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#071526]" />}
                <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                  <div className={iconBox(active)}><Icon className={iconColor(active)} /></div>
                  {!collapsed && <span className="text-sm font-semibold">{label}</span>}
                </div>
                {active && !collapsed && <ChevronRight className="w-3.5 h-3.5 text-[#071526]/40" />}
              </div>
            </Link>
          );
        })}

        {/* Firms */}
        {(() => {
          const active = pathname.startsWith('/platform-owner/firms');
          return (
            <Link href="/platform-owner/firms" onClick={closeSidebar} title={collapsed ? "Firms" : undefined}>
              <div className={navRow(active)}>
                {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#071526]" />}
                <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                  <div className={iconBox(active)}><Building2 className={iconColor(active)} /></div>
                  {!collapsed && <span className="text-sm font-semibold">Firms</span>}
                </div>
                {active && !collapsed && <ChevronRight className="w-3.5 h-3.5 text-[#071526]/40" />}
              </div>
            </Link>
          );
        })()}

        {/* User Management — collapsible */}
        {(() => {
          const userSectionActive =
            pathname.startsWith('/platform-owner/users/super-admin') ||
            pathname.startsWith('/platform-owner/partners') ||
            pathname.startsWith('/platform-owner/sales');
          return (
            <div>
              <button
                type="button"
                title={collapsed ? "User Management" : undefined}
                onClick={(e) => { e.preventDefault(); setUserMenuOpen((o) => !o); }}
                className={navRow(userSectionActive) + ' w-full'}
              >
                {userSectionActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#071526]" />
                )}
                <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                  <div className={iconBox(userSectionActive)}>
                    <Users className={iconColor(userSectionActive)} />
                  </div>
                  {!collapsed && <span className="text-sm font-semibold">User Management</span>}
                </div>
                {!collapsed && (
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${userMenuOpen ? 'rotate-180 text-[#071526]' : 'text-gray-500'}`} />
                )}
              </button>

              <div className={`overflow-hidden transition-all duration-300 ease-in-out ${userMenuOpen ? 'max-h-48 opacity-100' : 'max-h-0 opacity-0'}`}>
                <div className={`${collapsed ? 'pl-0 border-none' : 'ml-[22px] border-l-2 border-[#071526]/15 pl-3.5'} mt-1 mb-1 space-y-0.5`}>
                  {userSubItems.map(({ label, path, icon: Icon }) => {
                    const active = pathname.startsWith(path);
                    return (
                      <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
                        <div className={`group flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'} py-2 rounded-lg transition-all duration-150 cursor-pointer ${active ? 'bg-[#071526]/8 text-[#071526]' : 'text-gray-700 hover:bg-gray-50 hover:text-gray-950'
                          }`}>
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#071526]' : 'text-gray-600 group-hover:text-gray-900'}`} />
                          {!collapsed && <span className={`text-[13px] font-semibold ${active ? 'text-[#071526]' : ''}`}>{label}</span>}
                          {active && !collapsed && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#071526]" />}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {/* Finance — collapsible */}
        {(() => {
          const financeSectionActive = pathname.startsWith('/platform-owner/finance') || pathname.startsWith('/platform-owner/billing');
          return (
            <div>
              <button
                type="button"
                title={collapsed ? "Finance" : undefined}
                onClick={(e) => { e.preventDefault(); setFinanceMenuOpen((o) => !o); }}
                className={navRow(financeSectionActive) + ' w-full'}
              >
                {financeSectionActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#071526]" />
                )}
                <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                  <div className={iconBox(financeSectionActive)}>
                    <IndianRupee className={iconColor(financeSectionActive)} />
                  </div>
                  {!collapsed && <span className="text-sm font-semibold">Finance</span>}
                </div>
                {!collapsed && (
                  <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-300 ${financeMenuOpen ? 'rotate-180 text-[#071526]' : 'text-gray-500'}`} />
                )}
              </button>
              <div className={`overflow-hidden transition-all duration-300 ease-in-out ${financeMenuOpen ? 'max-h-72 opacity-100' : 'max-h-0 opacity-0'}`}>
                <div className={`${collapsed ? 'pl-0 border-none' : 'ml-[22px] border-l-2 border-[#071526]/15 pl-3.5'} mt-1 mb-1 space-y-0.5`}>
                  {financeSubItems.map(({ label, path, icon: Icon }) => {
                    const active = path === '/platform-owner/finance'
                      ? pathname === '/platform-owner/finance'
                      : pathname.startsWith(path);
                    return (
                      <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
                        <div className={`group flex items-center ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-3'} py-2 rounded-lg transition-all duration-150 cursor-pointer ${active ? 'bg-[#071526]/8 text-[#071526]' : 'text-gray-700 hover:bg-gray-50 hover:text-gray-950'}`}>
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#071526]' : 'text-gray-600 group-hover:text-gray-900'}`} />
                          {!collapsed && <span className={`text-[13px] font-semibold ${active ? 'text-[#071526]' : ''}`}>{label}</span>}
                          {active && !collapsed && <span className="ml-auto w-1.5 h-1.5 rounded-full bg-[#071526]" />}
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            </div>
          );
        })()}

        {(isActive('/platform-owner/profile') || isActive('/platform-owner/settings')) && (
          <>
            <div className="my-3 border-t border-gray-100" />
            {!collapsed && (
              <div className="px-3 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-gray-800">Account Context</span>
              </div>
            )}
            {[
              { label: 'Profile', path: '/platform-owner/profile', icon: UserCheck },
              { label: 'Settings', path: '/platform-owner/settings', icon: Settings }
            ].map(({ label, path, icon: Icon }) => {
              const active = isActive(path);
              return (
                <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
                  <div className={navRow(active)}>
                    {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#071526]" />}
                    <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                      <div className={iconBox(active)}><Icon className={iconColor(active)} /></div>
                      {!collapsed && <span className="text-sm font-semibold">{label}</span>}
                    </div>
                    {active && !collapsed && <ChevronRight className="w-3.5 h-3.5 text-[#071526]/40" />}
                  </div>
                </Link>
              );
            })}
          </>
        )}
      </nav>

      {/* Bottom user card */}
      <div className="border-t border-gray-100 px-3 py-3 flex justify-center">
        <button onClick={handleLogout} title={collapsed ? "Log Out" : undefined} className={`flex items-center ${collapsed ? 'justify-center w-full' : 'gap-2 px-2'} text-[#071526] hover:opacity-75 transition-opacity`}>
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="text-[15px] font-semibold">Log Out</span>}
        </button>
      </div>
    </aside>
  );

  return (
    <>
      <div className={`hidden lg:flex ${isCollapsed ? 'w-20' : 'w-64'} workspace-sidebar-frame h-full shrink-0 transition-[width] duration-300`}>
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
              {renderSidebar(false)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
