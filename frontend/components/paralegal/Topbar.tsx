'use client';

import { clearDocumentSessionCache } from '@/lib/document-session-cache';
import DraftNotifications from '@/components/platform/DraftNotifications';
import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { LogOut, Settings, Menu, UserRound } from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';

import { resolveRouteMeta } from '@/components/platform/route-meta';
import { useTopbar } from '@/components/platform/TopbarContext';

const pageTitles = [
  { match: '/paralegal/profile', title: 'My Profile', sub: 'View and edit your account details.' },
  { match: '/paralegal/dashboard', title: 'Paralegal Dashboard', sub: 'Support case prep and draft petition reviews.' },
  { match: '/paralegal/cases/new', title: 'Create New Case', sub: 'Register a new matter and assign it to your team' },
  { match: '/paralegal/cases', title: 'Assigned Cases', sub: 'Track filings, hearing tasks, and document readiness.' },
  { match: '/paralegal/drafting', title: 'Drafting Assist', sub: 'Prepare support drafts for advocate review.' },
  { match: '/paralegal/calendar', title: 'Schedules', sub: 'Manage case schedules, hearings, and prep reminders.' },
];

export default function ParalegalTopbar() {
  const router = useRouter();
  const { toggleSidebar, dynamic } = useTopbar();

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
  const routePage = resolveRouteMeta(pathname, pageTitles, { title: 'Paralegal Dashboard', sub: 'Support case prep and draft petition reviews.' });
  const page = dynamic ?? routePage;
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(event.target as Node)) {
        setIsProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  return (
    <header className="workspace-topbar">
      <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
        <button
          type="button"
          aria-label="Open navigation"
          onClick={toggleSidebar}
          className="shrink-0 rounded-lg border border-gray-200 bg-gray-50 p-2 text-gray-600 transition-colors hover:bg-gray-100 lg:hidden"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-base font-bold text-[#053b40] leading-tight">{page.title}</h1>
          <p className="truncate text-xs text-gray-700 mt-0.5 hidden sm:block">{page.sub}</p>
        </div>
      </div>
      <div className="ml-2 flex shrink-0 items-center gap-1.5 sm:gap-2">
        <DraftNotifications />
        <div className="mx-1 hidden h-6 w-px bg-gray-200 sm:block" />
        {/* Profile Dropdown */}
        <div className="relative" ref={profileRef}>
          <button 
            onClick={() => setIsProfileOpen(!isProfileOpen)}
            className="flex items-center gap-2.5 pl-1 pr-3 py-1.5 rounded-xl hover:bg-gray-50 transition-colors"
          >
            <div className="w-8 h-8 rounded-full bg-[#053b40] flex items-center justify-center text-white text-xs font-bold">PL</div>
            <span className="text-sm font-semibold text-[#053b40] hidden sm:block">Paralegal</span>
          </button>

          {isProfileOpen && (
            <div className="absolute right-0 mt-2 w-48 bg-white rounded-xl shadow-lg border border-gray-100 py-1 z-50">
              <Link href="/paralegal/profile" onClick={() => setIsProfileOpen(false)} className="flex items-center gap-2 px-4 py-2 text-sm text-slate-700 hover:bg-slate-50"><UserRound className="size-4" />My Profile</Link>
              <button 
                onClick={handleLogout}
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
