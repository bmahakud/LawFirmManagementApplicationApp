'use client';

import { useState, useEffect, useCallback } from 'react';
import { Users, UserPlus, Search, Phone, Mail, Loader2, AlertCircle, UserX } from 'lucide-react';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import Link from 'next/link';

interface Paralegal {
  id: string;
  // nested object shape (ideal)
  paralegal?: {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone_number: string;
  };
  // flat shape returned by the API
  paralegal_name?: string;
  paralegal_email?: string;
  paralegal_phone?: string;
  assigned_at?: string;
}

export default function AdvocateParalegalsPage() {
  const [paralegals, setParalegals] = useState<Paralegal[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const fetchParalegals = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const url = search
        ? `${API.PARALEGALS.MY_PARALEGALS}?search=${encodeURIComponent(search)}`
        : API.PARALEGALS.MY_PARALEGALS;
      const res = await customFetch(url);
      const data = await res.json();
      const results = Array.isArray(data) ? data : (data.results || []);
      setParalegals(results);
    } catch (err: any) {
      setError(err.message || 'Failed to load paralegals');
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(fetchParalegals, 300);
    return () => clearTimeout(timer);
  }, [fetchParalegals]);

  return (
    <div className="workspace-stack">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 advocate:workspace-text-inset">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">My Paralegals</h1>
          <p className="text-sm text-gray-500 mt-1">Paralegals assigned to you</p>
        </div>
        <Link href="/advocate/paralegals/add">
          <button className="flex items-center gap-2 px-4 py-2.5 bg-advocate-brand-ink text-white rounded-xl hover:bg-advocate-brand-ink transition-colors font-semibold text-sm">
            <UserPlus className="w-4 h-4" />
            Add Paralegal
          </button>
        </Link>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
        <input
          type="text"
          placeholder="Search by name, email or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-10 pr-4 h-11 rounded-xl border border-gray-200 bg-white text-sm text-gray-900 outline-none focus:border-advocate-brand-ink transition-all"
        />
      </div>

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-center gap-3">
          <AlertCircle className="w-5 h-5 text-red-600 shrink-0" />
          <p className="text-sm text-red-700">{error}</p>
        </div>
      )}

      {/* Content */}
      {loading ? (
        <div className="flex items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-advocate-brand-ink" />
        </div>
      ) : paralegals.length === 0 ? (
        <div className="p-16 text-center workspace-card">
          <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <UserX className="w-8 h-8 text-gray-400" />
          </div>
          <h3 className="text-lg font-bold text-gray-900 mb-2">No Paralegals Yet</h3>
          <p className="text-sm text-gray-500 mb-6">Add a paralegal to help manage your cases</p>
          <Link href="/advocate/paralegals/add">
            <button className="inline-flex items-center gap-2 px-5 py-2.5 bg-advocate-brand-ink text-white rounded-xl hover:bg-advocate-brand-ink transition-colors font-semibold text-sm">
              <UserPlus className="w-4 h-4" />
              Add Paralegal
            </button>
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {paralegals.map((item) => {
            // Support both nested object and flat API response shapes
            const p = item.paralegal && typeof item.paralegal === 'object'
              ? item.paralegal
              : null;
            const fullName = p
              ? `${p.first_name || ''} ${p.last_name || ''}`.trim()
              : (item.paralegal_name || 'Paralegal');
            const email = p ? p.email : item.paralegal_email;
            const phone = p ? p.phone_number : item.paralegal_phone;
            const nameParts = fullName.split(' ');
            const initials = (nameParts[0]?.[0] || '') + (nameParts[1]?.[0] || '');
            return (
              <div key={item.id} className="flex flex-col gap-4 workspace-panel">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-full bg-advocate-brand-ink/10 flex items-center justify-center shrink-0">
                    <span className="text-sm font-bold text-advocate-brand-ink">{initials.toUpperCase() || <Users className="w-5 h-5" />}</span>
                  </div>
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 truncate">{fullName}</p>
                    <span className="text-xs font-semibold text-advocate-brand-ink bg-advocate-brand-ink/10 px-2 py-0.5 rounded-full">Paralegal</span>
                  </div>
                </div>
                <div className="space-y-2">
                  {email && (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                      <span className="truncate">{email}</span>
                    </div>
                  )}
                  {phone && (
                    <div className="flex items-center gap-2 text-sm text-gray-600">
                      <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                      <span>{phone}</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
