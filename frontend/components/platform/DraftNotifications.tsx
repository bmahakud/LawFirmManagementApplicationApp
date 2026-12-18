'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { Bell, FileText } from 'lucide-react';
import { accessLabel, draftNotificationsChanged, getShareData, sharedReviewLink, type DraftNotificationsData } from '@/lib/annotation-shares';
import { API } from '@/lib/api';

export default function DraftNotifications() {
  const [data, setData] = useState<DraftNotificationsData>();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState(false);
  const [coords, setCoords] = useState<{ top: number; right: number }>({ top: 64, right: 16 });
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLElement>(null);
  const refreshRef = useRef<() => void>(() => {});

  const updateCoords = useCallback(() => {
    const btn = button.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const right = Math.max(12, window.innerWidth - rect.right);
    const top = Math.min(window.innerHeight - 120, rect.bottom + 8);
    setCoords({ top, right });
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let request = 0;
    const refresh = () => {
      if (document.hidden) return;
      const requestId = ++request;
      getShareData<DraftNotificationsData>(API.DOCUMENTS.ANNOTATION_SHARES.NOTIFICATIONS, { signal: controller.signal })
        .then(result => {
          if (controller.signal.aborted || requestId !== request) return;
          setData(result);
          setError(false);
        }).catch(() => {
          if (!controller.signal.aborted && requestId === request) setError(true);
        });
    };
    refreshRef.current = refresh;
    refresh();
    const interval = window.setInterval(refresh, 60000);
    window.addEventListener(draftNotificationsChanged, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener(draftNotificationsChanged, refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
    const onWindowChange = () => updateCoords();
    window.addEventListener('resize', onWindowChange);
    window.addEventListener('scroll', onWindowChange, true);
    return () => {
      window.removeEventListener('resize', onWindowChange);
      window.removeEventListener('scroll', onWindowChange, true);
    };
  }, [open, updateCoords]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (container.current?.contains(target) || popover.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const unread = data?.unread_count ?? 0;
  const dropdown = open && typeof document !== 'undefined' ? createPortal(
    <section
      ref={popover}
      aria-label="Draft notifications"
      style={{ top: coords.top, right: coords.right }}
      className="fixed z-[99999] w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-gray-200 bg-white text-left text-gray-900 shadow-2xl"
    >
      <h2 className="border-b border-gray-100 px-4 py-3 text-sm font-semibold">Notifications</h2>
      {data?.results.length ? (
        <ul className="max-h-[55dvh] divide-y divide-gray-100 overflow-y-auto">
          {data.results.map(item => (
            <li key={item.id}>
              <Link href={sharedReviewLink(item.id)} onClick={() => setOpen(false)}
                className={`flex gap-2.5 px-4 py-3 hover:bg-gray-50 ${item.unread ? 'bg-advocate-brand-surface' : ''}`}>
                <FileText className="mt-0.5 size-4 shrink-0 text-advocate-brand" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold">{item.document_title}</span>
                  <span className="block text-xs text-gray-700">{item.shared_by} · {accessLabel[item.access]}</span>
                  {item.notified_at && (
                    <span className="mt-0.5 block text-[11px] text-gray-500">
                      {new Date(item.notified_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </span>
                  )}
                </span>
                {item.unread && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-advocate-brand" aria-label="Unread" />}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-gray-700" role="status">
          {error ? 'Notifications are unavailable.' : data ? 'No draft notifications.' : 'Loading notifications…'}
        </p>
      )}
      <Link href="/shared-annotations" onClick={() => setOpen(false)} className="block border-t border-gray-100 px-4 py-2.5 text-sm font-semibold text-advocate-brand hover:bg-gray-50">
        Open Shared Drafts
      </Link>
    </section>,
    document.body
  ) : null;

  return (
    <div className="relative" ref={container}>
      <button
        ref={button}
        type="button"
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        aria-expanded={open}
        onClick={() => {
          if (!open) {
            updateCoords();
            refreshRef.current();
          }
          setOpen(!open);
        }}
        className="relative flex size-9 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-900 hover:bg-gray-50 advocate:border-advocate-brand-border/70 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-tint"
      >
        <Bell className="size-4" aria-hidden="true" />
        {unread > 0 && <span aria-hidden="true" className="absolute -right-1 -top-1 min-w-4 rounded-full bg-advocate-brand px-1 text-xs leading-4 text-white">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {dropdown}
    </div>
  );
}
