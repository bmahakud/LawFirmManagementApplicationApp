'use client';

import { Suspense, useLayoutEffect, useRef, type ReactNode } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import CaseSidebar from './CaseSidebar';
import WorkspaceFrame from './WorkspaceFrame';
import { CaseNavigationProvider } from './CaseNavigationGuard';
import {
  getCaseId, getCaseDirectory, getCaseDocumentSection, getCaseWorkspaceSection, isSuperAdminCaseArea,
  type CaseWorkspacePortal,
} from '@/lib/caseWorkspace';

function Navigation({ pathname, portal, portalSidebar }: {
  pathname: string;
  portal: CaseWorkspacePortal;
  portalSidebar: ReactNode;
}) {
  const params = useSearchParams();
  const isDocument = pathname.startsWith(`/${portal}/documents/`);
  const fromCase = isDocument ? params.get('fromCase') : null;
  const caseId = getCaseId(pathname, portal) || (fromCase && /^[\w-]+$/.test(fromCase) ? fromCase : null);
  if (!caseId) return portalSidebar;

  return (
    <CaseSidebar
      portal={portal}
      caseId={caseId}
      section={fromCase ? 'Documents' : getCaseWorkspaceSection(params)}
      documents={getCaseDocumentSection(params)}
      directory={getCaseDirectory(params)}
    />
  );
}

export default function CaseWorkspaceShell({ children, portal, sidebar, topbar }: {
  children: ReactNode;
  portal: CaseWorkspacePortal;
  sidebar: ReactNode;
  topbar: ReactNode;
}) {
  const pathname = usePathname();
  const mainRef = useRef<HTMLElement>(null);
  const isCaseWorkspace = Boolean(getCaseId(pathname, portal));
  const superAdminCaseTheme = portal === 'super-admin' && (isSuperAdminCaseArea(pathname) || pathname === '/super-admin/audit');

  useLayoutEffect(() => {
    mainRef.current?.scrollTo({ top: 0 });
  }, [pathname]);

  return (
    <CaseNavigationProvider>
      <WorkspaceFrame
        advocateTheme={portal === 'advocate'}
        superAdminCaseTheme={superAdminCaseTheme}
        caseWorkspace={isCaseWorkspace}
        mainRef={mainRef}
        topbar={topbar}
        sidebar={
          <Suspense fallback={<div className="hidden w-64 shrink-0 workspace-sidebar-frame lg:block"><div className={`h-full rounded-xl bg-advocate-sidebar ${portal === 'super-admin' ? 'super-admin-sidebar' : ''}`} /></div>}>
            <Navigation pathname={pathname} portal={portal} portalSidebar={sidebar} />
          </Suspense>
        }
      >
        {children}
      </WorkspaceFrame>
    </CaseNavigationProvider>
  );
}
