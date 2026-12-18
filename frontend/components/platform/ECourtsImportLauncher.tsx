'use client';

import { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { courtImports, type CourtRefreshTarget } from '@/lib/ecourts-import';
import ECourtsImportWizard from './ECourtsImportWizard';

export default function ECourtsImportLauncher({ accent, viewBase, refreshTarget }: { accent: string; viewBase: string; refreshTarget?: CourtRefreshTarget }) {
  const [allowed, setAllowed] = useState(false);
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void courtImports.allowed(controller.signal).then(value => {
      if (!controller.signal.aborted) setAllowed(value);
    }).catch(() => { if (!controller.signal.aborted) setAllowed(false); });
    const invalidate = (event: StorageEvent) => {
      if (event.key === null || event.key === 'auth_token' || event.key === 'user_details') {
        setAllowed(false); setOpen(false);
      }
    };
    window.addEventListener('storage', invalidate);
    return () => { controller.abort(); window.removeEventListener('storage', invalidate); };
  }, []);
  if (!allowed) return null;
  return <>
    <button ref={opener} type="button" className="inline-flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50" onClick={() => setOpen(true)}>
      <Download className="h-4 w-4" aria-hidden="true" /> {refreshTarget ? 'Refresh from eCourts' : 'Import from eCourts'}
    </button>
    {open && <ECourtsImportWizard accent={accent} viewBase={viewBase} refreshTarget={refreshTarget} onClose={() => { setOpen(false); window.requestAnimationFrame(() => opener.current?.focus()); }} />}
  </>;
}
