import FirmAdminSidebar from '@/components/firm-admin/Sidebar';
import FirmAdminTopbar from '@/components/firm-admin/Topbar';
import WorkspaceFrame from '@/components/platform/WorkspaceFrame';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function FirmAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['admin', 'firm_admin']}>
      <TopbarProvider>
        <WorkspaceFrame sidebar={<FirmAdminSidebar />} topbar={<FirmAdminTopbar />}>
          {children}
        </WorkspaceFrame>
      </TopbarProvider>
    </AuthGuard>
  );
}
