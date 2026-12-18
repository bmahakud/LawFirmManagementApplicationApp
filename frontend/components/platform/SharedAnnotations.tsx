'use client';

import { useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Briefcase, Clock, FilePenLine, FileText, Users } from 'lucide-react';
import { accessLabel, getShareData, openSharedDraftLink, type SharePage, type ShareSummary } from '@/lib/annotation-shares';
import { API } from '@/lib/api';
import AdvocateSidebar from '@/components/advocate/Sidebar';
import AdvocateTopbar from '@/components/advocate/Topbar';
import ClientSidebar from '@/components/client/Sidebar';
import ClientTopbar from '@/components/client/Topbar';
import FirmAdminSidebar from '@/components/firm-admin/Sidebar';
import FirmAdminTopbar from '@/components/firm-admin/Topbar';
import ParalegalSidebar from '@/components/paralegal/Sidebar';
import ParalegalTopbar from '@/components/paralegal/Topbar';
import PartnerManagerSidebar from '@/components/partner-manager/Sidebar';
import PartnerManagerTopbar from '@/components/partner-manager/Topbar';
import SuperAdminSidebar from '@/components/super-admin/Sidebar';
import SuperAdminTopbar from '@/components/super-admin/Topbar';
import { CaseNavigationProvider } from './CaseNavigationGuard';
import DraftNotifications from './DraftNotifications';
import SharedDraftFrame from './SharedDraftFrame';
import { TopbarProvider, useTopbarTitle } from './TopbarContext';
import WorkspaceFrame from './WorkspaceFrame';

const button = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium hover:bg-gray-50 disabled:opacity-50';
const authRolePath: Record<string, string> = {
  advocate: 'advocate', lawyer: 'advocate', client: 'client', paralegal: 'paralegal',
  admin: 'firm-admin', firm_admin: 'firm-admin', super_admin: 'super-admin', firm_owner: 'super-admin',
  partner_manager: 'partner-manager',
};

function formatDateTime(value?: string) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

function Header({ viewing = false }: { viewing?: boolean }) {
  const [home, setHome] = useState('/');
  useEffect(() => {
    try {
      const role = JSON.parse(localStorage.getItem('user_details') ?? '{}').user_type;
      if (authRolePath[role]) setHome(`/${authRolePath[role]}/dashboard`);
    } catch { /* AuthGuard handles invalid sessions. */ }
  }, []);
  return (
    <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-4">
      <div className="min-w-0">
        <h1 className="break-words text-xl font-semibold">{viewing ? 'DocuMind' : 'Shared Drafts'}</h1>
      </div>
      <div className="flex items-center gap-2">
        <DraftNotifications />
        <Link href={viewing ? '/shared-annotations' : home} className={button}>
          <ArrowLeft className="size-4" /> {viewing ? 'Shared Drafts' : 'Back to portal'}
        </Link>
      </div>
    </header>
  );
}

function DraftSection({
  direction,
  title,
  subtitle,
  emptyText,
}: {
  direction: 'received' | 'sent';
  title: string;
  subtitle: string;
  emptyText: string;
}) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<SharePage>();
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getShareData<SharePage>(API.DOCUMENTS.ANNOTATION_SHARES.BY_DIRECTION(direction, page), { signal: controller.signal })
      .then(setData)
      .catch(cause => { if (!controller.signal.aborted) setError((cause as Error).message); });
    return () => controller.abort();
  }, [page, reload, direction]);

  const renderReceivedMeta = (review: ShareSummary) => {
    const timestamp = formatDateTime(review.shared_at || review.updated_at);
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-700">
        <span>Shared by <strong className="font-medium text-gray-900">{review.shared_by}</strong></span>
        {timestamp && (
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
            <Clock className="size-3.5" /> {timestamp}
          </span>
        )}
      </div>
    );
  };

  const renderSentMeta = (review: ShareSummary) => {
    const timestamp = formatDateTime(review.updated_at || review.created_at);
    const recipients = review.recipients ?? [];
    return (
      <div className="mt-1.5 space-y-1.5 text-sm text-gray-700">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {review.case_title && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-gray-700">
              <Briefcase className="size-3.5 text-gray-500" /> Case: {review.case_title}
            </span>
          )}
          {timestamp && (
            <span className="inline-flex items-center gap-1 text-xs text-gray-500">
              <Clock className="size-3.5" /> {timestamp}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
            <Users className="size-3.5" /> Shared with:
          </span>
          {recipients.length === 0 ? (
            <span className="text-xs text-gray-500">No active recipients</span>
          ) : (
            recipients.map(person => (
              <span
                key={person.id}
                className="inline-flex items-center gap-1 rounded-md border border-gray-200 bg-gray-50 px-2 py-0.5 text-xs text-gray-800"
              >
                {person.name} · {accessLabel[person.access]}
              </span>
            ))
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="overflow-hidden rounded-xl border border-gray-200 bg-white">
      <div className="border-b border-gray-100 px-4 py-3">
        <h2 className="text-base font-semibold text-gray-900">{title}</h2>
        <p className="text-xs text-gray-500">{subtitle}</p>
      </div>
      {error ? (
        <div className="space-y-2 p-4">
          <p role="alert" className="text-sm text-red-800">{error}</p>
          <button type="button" className={button} onClick={() => { setError(''); setReload(value => value + 1); }}>Try again</button>
        </div>
      ) : !data ? (
        <p role="status" className="p-4 text-sm text-gray-600">Loading shared drafts…</p>
      ) : data.results.length === 0 ? (
        <div className="flex items-center gap-3 p-5 text-sm text-gray-600">
          <FilePenLine className="size-5 shrink-0 text-gray-500" /> {emptyText}
        </div>
      ) : (
        <ul className="divide-y divide-gray-100">
          {data.results.map(review => (
            <li key={review.id}>
              <Link href={openSharedDraftLink(review)} className="flex flex-wrap items-start justify-between gap-3 p-4 hover:bg-gray-50">
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <FileText className="mt-0.5 size-5 shrink-0 text-advocate-brand" />
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold text-gray-900">
                      {review.document_title}
                      {review.unread && (
                        <span className="ml-2 rounded bg-advocate-brand-surface px-1.5 py-0.5 text-xs text-advocate-brand">New</span>
                      )}
                    </p>
                    {direction === 'received' ? renderReceivedMeta(review) : renderSentMeta(review)}
                  </div>
                </div>
                <span className="shrink-0 rounded-md bg-advocate-brand-surface px-2 py-1 text-xs font-semibold text-advocate-brand">
                  {accessLabel[review.access]}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {data && (data.previous || data.next) && (
        <div className="flex items-center justify-end gap-2 border-t border-gray-100 p-3">
          <button type="button" className={button} disabled={!data.previous} onClick={() => { setData(undefined); setPage(value => value - 1); }}>Previous</button>
          <span className="text-sm">Page {page}</span>
          <button type="button" className={button} disabled={!data.next} onClick={() => { setData(undefined); setPage(value => value + 1); }}>Next</button>
        </div>
      )}
    </section>
  );
}

function resolvePortalShell(role: string): { advocateTheme?: boolean; sidebar: ReactNode; topbar: ReactNode } | null {
  switch (role) {
    case 'advocate':
    case 'lawyer':
      return { advocateTheme: true, sidebar: <AdvocateSidebar />, topbar: <AdvocateTopbar /> };
    case 'client':
      return { sidebar: <ClientSidebar />, topbar: <ClientTopbar /> };
    case 'paralegal':
      return { sidebar: <ParalegalSidebar />, topbar: <ParalegalTopbar /> };
    case 'admin':
    case 'firm_admin':
      return { sidebar: <FirmAdminSidebar />, topbar: <FirmAdminTopbar /> };
    case 'super_admin':
    case 'firm_owner':
      return { sidebar: <SuperAdminSidebar />, topbar: <SuperAdminTopbar /> };
    case 'partner_manager':
      return { sidebar: <PartnerManagerSidebar />, topbar: <PartnerManagerTopbar /> };
    default:
      return null;
  }
}

function ReviewList({ receivedOnly }: { receivedOnly: boolean }) {
  return (
    <div className={`grid grid-cols-1 items-start gap-4 ${receivedOnly ? '' : 'lg:grid-cols-2'}`}>
      <DraftSection
        direction="received"
        title="Shared with me"
        subtitle="LiquidText drafts shared with you. Case names stay hidden."
        emptyText="Drafts shared with you will appear here."
      />
      {!receivedOnly && (
        <DraftSection
          direction="sent"
          title="Shared by me"
          subtitle="LiquidText drafts you have shared across your cases."
          emptyText="Drafts you share will appear here."
        />
      )}
    </div>
  );
}

function SharedAnnotationsBody({ reviewId, inPortal, receivedOnly = false }: {
  reviewId?: string;
  inPortal?: boolean;
  receivedOnly?: boolean;
}) {
  useTopbarTitle(
    reviewId ? 'DocuMind' : 'Shared Drafts',
    reviewId ? 'Shared LiquidText review' : receivedOnly ? 'Drafts shared with you' : 'Drafts shared with you and drafts you shared',
  );

  if (inPortal) {
    return reviewId ? (
      <div className="flex h-[calc(100dvh-6.5rem)] min-h-[540px] flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Link href="/shared-annotations" className={`${button} bg-white`}>
            <ArrowLeft className="size-4" /> All Shared Drafts
          </Link>
        </div>
        <SharedDraftFrame key={reviewId} reviewId={reviewId} />
      </div>
    ) : (
      <ReviewList receivedOnly={receivedOnly} />
    );
  }

  return reviewId ? (
    <main className="flex h-dvh min-h-0 flex-col bg-[#f7f8fa] p-2 sm:p-3">
      <Header viewing />
      <SharedDraftFrame key={reviewId} reviewId={reviewId} />
    </main>
  ) : (
    <main className="min-h-dvh bg-[#f7f8fa] p-3 sm:p-5">
      <Header />
      <ReviewList receivedOnly={receivedOnly} />
    </main>
  );
}

export default function SharedAnnotations({ reviewId }: { reviewId?: string }) {
  const router = useRouter();
  const [role, setRole] = useState<string | null>(null);

  useEffect(() => {
    try {
      const user = JSON.parse(localStorage.getItem('user_details') ?? '{}');
      if (user?.user_type === 'platform_owner') {
        router.replace('/platform-owner/dashboard');
        return;
      }
      setRole(typeof user?.user_type === 'string' ? user.user_type : '');
    } catch {
      setRole('');
    }
  }, [router]);

  if (role === null) return null;

  const shell = resolvePortalShell(role);
  if (!shell) {
    return <SharedAnnotationsBody reviewId={reviewId} />;
  }

  return (
    <TopbarProvider>
      <CaseNavigationProvider>
        <WorkspaceFrame advocateTheme={shell.advocateTheme} sidebar={shell.sidebar} topbar={shell.topbar}>
          <SharedAnnotationsBody reviewId={reviewId} inPortal receivedOnly={role === 'client'} />
        </WorkspaceFrame>
      </CaseNavigationProvider>
    </TopbarProvider>
  );
}
