import ParalegalSidebar from '@/components/paralegal/Sidebar';
import ParalegalTopbar from '@/components/paralegal/Topbar';
import WorkspaceFrame from '@/components/platform/WorkspaceFrame';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function ParalegalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['paralegal']}>
      <TopbarProvider>
        <WorkspaceFrame sidebar={<ParalegalSidebar />} topbar={<ParalegalTopbar />}>
          {children}
        </WorkspaceFrame>
      </TopbarProvider>
    </AuthGuard>
  );
}
