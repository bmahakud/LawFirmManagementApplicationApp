'use client';

import { useEffect, useState } from 'react';
import { loadCourtFormPdf } from '@/lib/court-form-pdf';
import CustomPDFViewer from './CustomPDFViewer';

export default function CourtFormPDFPreview({ formId, revision, title }: { formId: string; revision: string; title: string }) {
  const [document, setDocument] = useState<{ key: string; url: string } | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const key = `${formId}:${revision}:${retry}`;

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl: string | undefined;
    setDocument(null); setError('');
    void loadCourtFormPdf(formId, revision, controller.signal).then(blob => {
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setDocument({ key, url: objectUrl });
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'The court form PDF could not be loaded. Please try again.');
    });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [formId, revision, key]);

  if (!document || document.key !== key) return <div className="flex h-full min-h-80 flex-col items-center justify-center gap-3 bg-white p-6 text-center text-sm text-slate-600">
    {error ? <><p role="alert">{error}</p><button type="button" onClick={() => setRetry(value => value + 1)} className="rounded-lg border border-slate-200 px-4 py-2 font-semibold">Retry PDF preview</button></> : <p role="status">Loading court form PDF…</p>}
  </div>;

  return <CustomPDFViewer url={document.url} title={title} initialZoomMode="fit-page" initialSidebarOpen={typeof window !== 'undefined' && window.innerWidth >= 1024} />;
}
