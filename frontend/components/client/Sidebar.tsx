'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Scale, LayoutDashboard, Briefcase, FileText,
  Calendar, MessageSquare, LogOut, ChevronRight, CreditCard, Users, Link2, X, Copy, Loader2, Settings, PanelLeftClose, PanelLeftOpen
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTopbar } from '@/components/platform/TopbarContext';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { toast } from 'react-hot-toast';

const navItems = [
  { label: 'Overview', path: '/client/dashboard', icon: LayoutDashboard },
  { label: 'My Cases', path: '/client/cases', icon: Briefcase },
  { label: 'Documents', path: '/client/documents', icon: FileText },
  { label: 'Calendar', path: '/client/calendar', icon: Calendar },
  { label: 'Invoices', path: '/client/invoices', icon: CreditCard },
  { label: 'Messages', path: '/client/messaging', icon: MessageSquare },
];

export default function ClientSidebar() {
  const pathname = usePathname();
  const router = useRouter();
  const { isSidebarOpen, closeSidebar, isCollapsed, toggleCollapse } = useTopbar();
  const isActive = (path: string) => pathname.startsWith(path);
  const [showJoinLinkModal, setShowJoinLinkModal] = useState(false);
  const [creatingLink, setCreatingLink] = useState(false);
  const [joinLink, setJoinLink] = useState<any>(null);

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (e) {
      console.error('Logout failed on backend:', e);
    } finally {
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

  const renderSidebar = (collapsed: boolean) => (
    <aside className="h-full w-full bg-white lg:rounded-xl lg:border lg:border-gray-200 flex flex-col overflow-hidden transition-all duration-300">
      <div className={`px-4 py-5 border-b border-gray-100 flex items-center ${collapsed ? 'justify-center' : 'justify-between'}`}>
        {!collapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#0f172a] rounded-lg flex items-center justify-center shadow-md shrink-0">
              <Scale className="w-4 h-4 text-white" />
            </div>
            <span className="font-bold text-lg text-gray-950 tracking-tight truncate">
              Client<span className="text-[#0f172a]">Portal</span>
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

      <nav className="flex-1 px-3 py-5 space-y-0.5 overflow-y-auto">
        {!collapsed && (
          <div className="px-3 mb-3 lg:hidden">
            <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-gray-800">
              Client
            </span>
          </div>
        )}

        {navItems.map(({ label, path, icon: Icon }) => {
          const active = isActive(path);
          return (
            <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
              <div className={`group relative flex items-center ${collapsed ? 'justify-center px-0' : 'justify-between px-3'} py-2.5 rounded-xl transition-all duration-200 cursor-pointer ${active ? 'bg-[#0f172a]/10 text-[#0f172a]' : 'text-gray-900 hover:bg-gray-50 hover:text-black'
                }`}>
                {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#0f172a]" />}
                <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${active ? 'bg-[#0f172a]/15' : 'bg-gray-100 group-hover:bg-gray-200'
                    }`}>
                    <Icon className={`w-4 h-4 ${active ? 'text-[#0f172a]' : 'text-gray-700 group-hover:text-gray-900'}`} />
                  </div>
                  {!collapsed && <span className="text-sm font-semibold">{label}</span>}
                </div>
                {active && !collapsed && <ChevronRight className="w-3.5 h-3.5 text-[#0f172a]/40" />}
              </div>
            </Link>
          );
        })}

        {(isActive('/client/profile') || isActive('/client/settings')) && (
          <>
            <div className="my-3 border-t border-gray-100" />
            {!collapsed && (
              <div className="px-3 mb-1">
                <span className="text-[10px] font-bold uppercase tracking-[0.15em] text-gray-800">Account Context</span>
              </div>
            )}
            {[
              { label: 'Profile', path: '/client/profile', icon: Users },
              { label: 'Settings', path: '/client/settings', icon: Settings }
            ].map(({ label, path, icon: Icon }) => {
              const active = isActive(path);
              return (
                <Link key={path} href={path} onClick={closeSidebar} title={collapsed ? label : undefined}>
                  <div className={`group relative flex items-center ${collapsed ? 'justify-center px-0' : 'justify-between px-3'} py-2.5 rounded-xl transition-all duration-200 cursor-pointer ${active ? 'bg-[#0f172a]/10 text-[#0f172a]' : 'text-gray-900 hover:bg-gray-50 hover:text-black'
                    }`}>
                    {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-[22px] rounded-r-full bg-[#0f172a]" />}
                    <div className={`flex items-center ${collapsed ? 'justify-center' : 'gap-3'}`}>
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${active ? 'bg-[#0f172a]/15' : 'bg-gray-100 group-hover:bg-gray-200'
                        }`}>
                        <Icon className={`w-4 h-4 ${active ? 'text-[#0f172a]' : 'text-gray-700 group-hover:text-gray-900'}`} />
                      </div>
                      {!collapsed && <span className="text-sm font-semibold">{label}</span>}
                    </div>
                    {active && !collapsed && <ChevronRight className="w-3.5 h-3.5 text-[#0f172a]/40" />}
                  </div>
                </Link>
              );
            })}
          </>
        )}
      </nav>

      <div className="border-t border-gray-100 px-3 py-3 flex justify-center">
        <button onClick={handleLogout} title={collapsed ? "Sign Out" : undefined} className={`flex items-center ${collapsed ? 'justify-center w-full' : 'gap-2 px-2'} text-red-500 hover:opacity-75 transition-opacity`}>
          <LogOut className="w-4 h-4 shrink-0" />
          {!collapsed && <span className="text-[13px] font-semibold">Sign Out</span>}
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
