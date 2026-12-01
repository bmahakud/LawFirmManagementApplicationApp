'use client';

import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Bell, LogOut, Settings, UserCheck, Menu } from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API, API_BASE_URL } from '@/lib/api';

import { resolveRouteMeta } from '@/components/platform/route-meta';
import { useTopbar } from '@/components/platform/TopbarContext';
import { useCaseNavigation } from '@/components/platform/CaseNavigationGuard';

const pageTitles = [
  { match: '/super-admin/dashboard', title: 'Law Firm Dashboard', sub: 'Overview of your law firm.' },
  { match: '/super-admin/cases', title: 'Cases', sub: 'Manage all firm cases, filings, and lifecycle stages.' },
  { match: '/super-admin/audit', title: 'Activity Log', sub: 'Review activity by advocates, paralegals, and clients in your firm.' },
  { match: '/super-admin/users', title: 'User Management', sub: 'Manage admins, advocates, paralegals, and clients.' },
  { match: '/super-admin/users/admin', title: 'Admins', sub: 'Manage firm admin accounts and branch assignments.' },
  { match: '/super-admin/users/advocate', title: 'Advocates', sub: 'Manage advocate profiles and case assignments.' },
  { match: '/super-admin/users/paralegal', title: 'Paralegals', sub: 'Manage paralegal profiles and matter support.' },
  { match: '/super-admin/users/client', title: 'Clients', sub: 'Manage client records and linked matters.' },
  { match: '/super-admin/team', title: 'Team', sub: 'Manage advocates, admins, and paralegals.' },
  { match: '/super-admin/clients', title: 'Clients', sub: 'Manage clients and their profiles.' },
  { match: '/super-admin/billing', title: 'Billing', sub: 'View invoices and manage payments.' },
  { match: '/super-admin/reports', title: 'Reports', sub: 'Generate firm performance reports.' },
  { match: '/super-admin/my-firms', title: 'My Firms', sub: 'View and manage your registered law firms.' },
  { match: '/super-admin/settings', title: 'Settings', sub: 'Manage your password and security settings.' },
  { match: '/super-admin/profile', title: 'User Profile', sub: 'View and update your personal information.' },
];

export default function SuperAdminTopbar() {
  const router = useRouter();
  const { dynamic, toggleSidebar, isSidebarOpen } = useTopbar();
  const { confirmNavigation } = useCaseNavigation();

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (e) {
      console.error('Logout failed on backend:', e);
    } finally {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_details');
      if (typeof setIsProfileOpen === 'function') setIsProfileOpen(false);
      router.push('/login');
    }
  };

  const pathname = usePathname();
  const staticPage = resolveRouteMeta(pathname, pageTitles, { title: 'Super Admin', sub: 'Firm Management' });
  const page = dynamic ?? staticPage;
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const [userDetails, setUserDetails] = useState<{ initials: string; name: string; avatarUrl: string | null }>({
    initials: 'FO', name: 'Firm Owner', avatarUrl: null
  });

  useEffect(() => {
    const syncProfile = () => {
      const detailsRaw = localStorage.getItem('user_details');
      if (detailsRaw) {
        try {
          const user = JSON.parse(detailsRaw);
          const first = user.first_name || '';
          const last = user.last_name || '';
          const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase() || 'FO';
          const name = first || last ? `${first} ${last}`.trim() : 'Firm Owner';
          
          let avatarUrl = null;
          if (user.profile_image) {
              avatarUrl = user.profile_image.startsWith('http') ? user.profile_image : `${API_BASE_URL}${user.profile_image}`;
          }
          setUserDetails({ initials, name, avatarUrl });
        } catch(e) {}
      }
    };
    
    syncProfile();
    window.addEventListener('profile_updated', syncProfile);

    const handleClickOutside = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('profile_updated', syncProfile);
    };
  }, []);

  return (
    <header className="workspace-topbar advocate:border-advocate-brand-border/70 advocate:bg-advocate-brand-surface advocate:ps-(--workspace-card-padding)">
      <div className="min-w-0">
        <h1 className="truncate text-base font-bold text-[#5c2d12] leading-tight" title={page.title}>{page.title}</h1>
        <p className="truncate text-xs text-gray-800 mt-0.5 hidden sm:block">{page.sub}</p>
      </div>
      <div className="ml-2 flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          aria-label="Open navigation"
          aria-expanded={isSidebarOpen}
          onClick={toggleSidebar}
          className="shrink-0 rounded-lg border border-gray-200 bg-gray-50 p-2 text-gray-600 transition-colors hover:bg-gray-100 advocate:border-advocate-brand-border/70 advocate:bg-white/65 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-tint lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>
        <button aria-label="Notifications" type="button" className="relative flex size-9 items-center justify-center rounded-lg border border-gray-100 bg-[#f7f8fa] text-gray-900 transition-colors hover:bg-gray-100 advocate:border-advocate-brand-border/70 advocate:bg-white/65 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-tint">
          <Bell className="size-4" />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#5c2d12] border-2 border-white" />
        </button>
        <div className="mx-1 hidden h-6 w-px bg-gray-200 sm:block" />
        {/* Profile Dropdown */}
        <div className="relative" ref={profileRef}>
          <button
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            type="button"
            aria-label={`${userDetails.name} account menu`}
            aria-expanded={isProfileOpen}
            className="flex items-center gap-2.5 rounded-lg p-1 transition-colors hover:bg-gray-50 advocate:hover:bg-advocate-brand-tint sm:pr-3"
          >
            {userDetails.avatarUrl ? (
                <div className="w-8 h-8 rounded-full overflow-hidden border border-gray-100 shrink-0">
                    <img src={userDetails.avatarUrl} alt="Profile" className="w-full h-full object-cover" />
                </div>
            ) : (
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#5c2d12] to-[#8c441a] flex items-center justify-center text-white text-xs font-bold shrink-0">{userDetails.initials}</div>
            )}
            <span className="text-sm font-semibold text-[#5c2d12] hidden sm:block max-w-[150px] text-left leading-tight break-words line-clamp-2">{userDetails.name}</span>
          </button>

          {isProfileOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-gray-100 py-1 z-50">
              <Link href="/super-admin/profile" onNavigate={event => { if (!confirmNavigation()) event.preventDefault(); else setIsProfileOpen(false); }} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                <UserCheck className="w-4 h-4" /> Profile
              </Link>
              <Link href="/super-admin/settings" onNavigate={event => { if (!confirmNavigation()) event.preventDefault(); else setIsProfileOpen(false); }} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-gray-50 transition-colors">
                <Settings className="w-4 h-4" /> Settings
              </Link>
              <div className="my-1 border-t border-gray-100" />
              <button
                onClick={() => { if (confirmNavigation()) void handleLogout(); }}
                className="w-full flex items-center gap-2 px-4 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
              >
                <LogOut className="w-4 h-4" />
                Logout
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
