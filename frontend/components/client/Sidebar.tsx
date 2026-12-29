'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Scale, LayoutDashboard, Briefcase, FileText, FilePenLine,
  Calendar, MessageSquare, LogOut, CreditCard, Users, X, Copy, Settings, PanelLeftClose, PanelLeftOpen,
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTopbar } from '@/components/platform/TopbarContext';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { toast } from 'react-hot-toast';

const navItems = [
  { label: 'Overview', path: '/client/dashboard', icon: LayoutDashboard },
  { label: 'My Cases', path: '/client/cases', icon: Briefcase },
  { label: 'Shared Drafts', path: '/shared-annotations', icon: FilePenLine },
  { label: 'Documents', path: '/client/documents', icon: FileText },
  { label: 'Calendar', path: '/client/calendar', icon: Calendar },
  { label: 'Invoices', path: '/client/invoices', icon: CreditCard },
  { label: 'Messages', path: '/client/messaging', icon: MessageSquare },
];

const accountItems = [
  { label: 'Profile', path: '/client/profile', icon: Users },
  { label: 'Settings', path: '/client/settings', icon: Settings },
];

export default function ClientSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarOpen, closeSidebar, isCollapsed, toggleCollapse } = useTopbar();
  const isActive = (path: string) => pathname === path || pathname.startsWith(path + '/');
  const [showJoinLinkModal, setShowJoinLinkModal] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [joinLink, setJoinLink] = useState<any>(null);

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

  const handleCreateJoinLink = async () => {
    try {
      setCreatingLink(true);
      const payload = {
        user_type: 'client',
        max_uses: 0,
        expires_at: null
      };

      const response = await customFetch(API.JOIN_LINKS.CREATE, {
        method: 'POST',
        body: JSON.stringify(payload)
      });

      if (response.ok) {
        const data = await response.json();
        setJoinLink(data);
        setShowJoinLinkModal(true);
      } else {
        const errorData = await response.json();
        toast.error(errorData.error || 'Failed to create link');
      }
    } catch (err: any) {
      console.error('Error creating link:', err);
      toast.error('Failed to create join link');
    } finally {
      setCreatingLink(false);
    }
  };

  const copyLinkToClipboard = () => {
    if (!joinLink) return;
    const fullUrl = `${window.location.origin}/join/${joinLink.id}`;
    navigator.clipboard.writeText(fullUrl);
    toast.success('Link copied to clipboard!');
  };

  const renderSidebar = (collapsed: boolean, mobile = false) => {
    const rowClass = `advocate-sidebar-control flex min-h-[44px] w-full items-center gap-3 rounded-lg text-left text-sm font-medium transition-colors lg:min-h-10 ${collapsed ? 'justify-center' : 'px-2.5'}`;
    const labelClass = collapsed ? 'sr-only' : '';
    const toggleLabel = mobile ? 'Close navigation' : collapsed ? 'Expand Sidebar' : 'Collapse Sidebar';

    const renderLink = ({ label, path, icon: Icon }: (typeof navItems)[number]) => (
      <Link
        key={path}
        href={path}
        onClick={closeSidebar}
        aria-current={isActive(path) ? 'page' : undefined}
        title={collapsed ? label : undefined}
        className={rowClass}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 opacity-90" />
        <span className={labelClass}>{label}</span>
      </Link>
    );

    return (
      <aside className="client-sidebar flex h-full w-full min-h-0 flex-col overflow-hidden bg-advocate-sidebar text-advocate-sidebar-text lg:rounded-xl">
        <div className={`flex min-h-(--workspace-topbar-height) shrink-0 items-center gap-2 px-3 ${collapsed ? 'justify-center' : 'justify-between'}`}>
          {!collapsed && (
            <div className="flex min-w-0 items-center gap-2">
              <Scale aria-hidden="true" className="size-[18px] shrink-0 text-advocate-sidebar-muted" />
              <span className="truncate text-base font-bold tracking-tight">ClientPortal</span>
            </div>
          )}
          <button
            type="button"
            onClick={mobile ? closeSidebar : toggleCollapse}
            aria-label={toggleLabel}
            title={toggleLabel}
            className="advocate-sidebar-control shrink-0 rounded-lg p-1.5 transition-colors"
          >
            {mobile ? <X className="size-4" /> : collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>

        <nav aria-label="Client navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 pb-3 pt-2">
          {navItems.map(renderLink)}
          {accountItems.some(item => isActive(item.path)) && (
            <div className="mt-3 space-y-1 border-t border-advocate-sidebar-line pt-3">
              {accountItems.map(renderLink)}
            </div>
          )}
        </nav>

        <div className="mx-3 border-t border-advocate-sidebar-line py-2">
          <button type="button" onClick={handleLogout} title={collapsed ? 'Sign Out' : undefined} className={rowClass}>
            <LogOut aria-hidden="true" className="size-4 shrink-0" />
            <span className={labelClass}>Sign Out</span>
          </button>
        </div>
      </aside>
    );
  };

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
              {renderSidebar(false, true)}
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Join Link Modal */}
      {showJoinLinkModal && joinLink && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-xl font-bold text-gray-900">Join Link Created!</h2>
              <button onClick={() => setShowJoinLinkModal(false)} className="text-gray-400 hover:text-gray-600">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-4">
              <div className="bg-[#0f172a]/5 rounded-xl p-4 border border-[#0f172a]/10">
                <p className="text-sm font-semibold text-[#0f172a] mb-2">Share this link:</p>
                <div className="bg-white rounded-lg p-3 border border-gray-200 mb-3">
                  <p className="text-sm text-gray-600 break-all font-mono">{`${window.location.origin}/join/${joinLink.id}`}</p>
                </div>
                <button onClick={copyLinkToClipboard} className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-[#0f172a] text-white rounded-lg hover:bg-[#020617] transition-colors font-semibold">
                  <Copy className="w-4 h-4" />
                  Copy Link
                </button>
              </div>
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <h4 className="text-sm font-bold text-blue-900 mb-2">How to use:</h4>
                <ol className="text-sm text-blue-800 space-y-1 list-decimal list-inside">
                  <li>Copy the link above</li>
                  <li>Share it via email, WhatsApp, or SMS</li>
                  <li>New clients can register using this link</li>
                  <li>They will be automatically added to your firm</li>
                </ol>
              </div>
              <button onClick={() => setShowJoinLinkModal(false)} className="w-full px-4 py-2 border border-gray-200 text-gray-700 rounded-lg hover:bg-gray-50 transition-colors font-semibold">
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
