'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import DraftNotifications from '@/components/platform/DraftNotifications';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { LogOut, Settings, UserCheck, Menu } from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API, API_BASE_URL } from '@/lib/api';

import { usePathname, useRouter } from 'next/navigation';
import { resolveRouteMeta } from '@/components/platform/route-meta';
import { useTopbar } from '@/components/platform/TopbarContext';
import { useCaseNavigation } from '@/components/platform/CaseNavigationGuard';

const pageTitles = [
  { match: '/advocate/dashboard', title: 'Advocate Dashboard', sub: 'Manage your case files, drafts, and client meetings.' },
  { match: '/advocate/cases/new', title: 'Create New Case', sub: 'Register a new matter and assign it to your team' },
  { match: '/advocate/cases', title: 'Assigned Cases', sub: 'Review matter status, evidence, and next hearing tasks.' },
  { match: '/advocate/court-portals', title: 'Court Portals', sub: 'Quick access to official Odisha court portals and daily cause list.' },
  { match: '/advocate/documents', title: 'Case Document', sub: 'Review and manage case files, filings, and court forms.' },
  { match: '/advocate/drafting', title: 'Drafting', sub: 'Prepare petitions, arguments, and revision-ready drafts.' },
  { match: '/advocate/calendar', title: 'Calendar', sub: 'Track hearings, deadlines, and court preparation tasks.' },
  { match: '/advocate/chat', title: 'Client Chat', sub: 'Manage direct client communication and case follow-ups.' },
  { match: '/advocate/settings', title: 'Security Settings', sub: 'Manage your password and account security.' },
  { match: '/advocate/profile', title: 'User Profile', sub: 'View and update your personal professional information.' },
];

export default function AdvocateTopbar() {
  const router = useRouter();
  const { toggleSidebar, dynamic, isSidebarOpen } = useTopbar();
  const { confirmNavigation } = useCaseNavigation();

  const handleLogout = async () => {
    try {
      await customFetch(API.AUTH.LOGOUT, { method: 'POST' });
    } catch (e) {
      console.error('Logout failed on backend:', e);
    } finally {
      clearDocumentSessionCache();
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_details');
      if (typeof setIsProfileOpen === 'function') setIsProfileOpen(false);
      router.push('/login');
    }
  };

  const pathname = usePathname();
  const routePage = resolveRouteMeta(pathname, pageTitles, { title: 'Advocate Dashboard', sub: 'Manage your case files, drafts, and client meetings.' });
  const page = dynamic ?? routePage;
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  const [userDetails, setUserDetails] = useState<{ initials: string; name: string; avatarUrl: string | null }>({
    initials: 'AD', name: 'Advocate', avatarUrl: null
  });

  useEffect(() => {
    const syncProfile = () => {
      const detailsRaw = localStorage.getItem('user_details');
      if (detailsRaw) {
        try {
          const user = JSON.parse(detailsRaw);
          const first = user.first_name || '';
          const last = user.last_name || '';
          const initials = `${first.charAt(0)}${last.charAt(0)}`.toUpperCase() || 'AD';
          const name = first || last ? `${first} ${last}`.trim() : 'Advocate';
          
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
    <header className="workspace-topbar border-advocate-brand-border/70 bg-advocate-brand-surface ps-(--workspace-card-padding) shadow-xs">
      <div className="min-w-0">
        <h1 className="truncate text-base font-bold leading-tight text-advocate-brand-ink" title={page.title}>{page.title}</h1>
        <p className="mt-0.5 hidden truncate text-xs text-gray-700 sm:block">{page.sub}</p>
      </div>
      <div className="ml-2 flex shrink-0 items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label="Open navigation"
          aria-expanded={isSidebarOpen}
          className="shrink-0 rounded-lg border border-advocate-brand-border/70 bg-white/65 p-2 text-advocate-brand hover:bg-advocate-brand-tint transition-colors lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>
        <DraftNotifications />
        <div className="mx-1 hidden h-6 w-px bg-advocate-brand-border sm:block" />
        {/* Profile Dropdown */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            aria-label={`${userDetails.name} account menu`}
            aria-expanded={isProfileOpen}
            onClick={() => setIsProfileOpen(open => !open)}
            className="flex items-center gap-2.5 rounded-lg p-1 hover:bg-advocate-brand-tint transition-colors sm:pr-2.5"
          >
            {userDetails.avatarUrl ? (
                <div className="w-8 h-8 rounded-full overflow-hidden border border-advocate-brand-border shrink-0">
                    <img src={userDetails.avatarUrl} alt="Profile" className="w-full h-full object-cover" />
                </div>
            ) : (
                <div className="w-8 h-8 rounded-full bg-advocate-brand-ink flex items-center justify-center text-white text-xs font-bold shrink-0">{userDetails.initials}</div>
            )}
            <span className="text-sm font-semibold text-advocate-brand-ink hidden sm:block max-w-[150px] text-left leading-tight break-words line-clamp-2">{userDetails.name}</span>
          </button>

          {isProfileOpen && (
            <div className="absolute right-0 z-50 mt-2 w-48 rounded-xl border border-advocate-brand-border/70 bg-white py-1 shadow-lg">
              <Link href="/advocate/profile" onNavigate={event => { if (!confirmNavigation()) event.preventDefault(); else setIsProfileOpen(false); }} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-advocate-brand-surface transition-colors">
                <UserCheck className="w-4 h-4" /> Profile
              </Link>
              <Link href="/advocate/settings" onNavigate={event => { if (!confirmNavigation()) event.preventDefault(); else setIsProfileOpen(false); }} className="w-full flex items-center gap-2 px-4 py-2 text-sm text-gray-700 hover:bg-advocate-brand-surface transition-colors">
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
