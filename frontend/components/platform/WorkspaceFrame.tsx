import type { ReactNode, Ref } from 'react';

export default function WorkspaceFrame({ sidebar, topbar, children, mainRef, caseWorkspace, advocateTheme, superAdminCaseTheme }: {
  sidebar: ReactNode;
  topbar: ReactNode;
  children: ReactNode;
  mainRef?: Ref<HTMLElement>;
  caseWorkspace?: boolean;
  advocateTheme?: boolean;
  superAdminCaseTheme?: boolean;
}) {
  return (
    <div
      data-advocate-theme={advocateTheme ? '' : undefined}
      data-super-admin-case-theme={superAdminCaseTheme ? '' : undefined}
      className="flex h-dvh overflow-hidden bg-[#f7f8fa]"
    >
      {sidebar}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="workspace-topbar-frame flex shrink-0">{topbar}</div>
        <main
          ref={mainRef}
          data-case-workspace-scroll={caseWorkspace ? '' : undefined}
          className="workspace-main min-h-0 min-w-0 flex-1 overflow-y-auto"
        >
          <div className="workspace-content min-w-0 w-full">{children}</div>
        </main>
      </div>
    </div>
  );
}
