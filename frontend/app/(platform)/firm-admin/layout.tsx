import FirmAdminSidebar from '@/components/firm-admin/Sidebar';
import FirmAdminTopbar from '@/components/firm-admin/Topbar';
import CaseWorkspaceShell from '@/components/platform/CaseWorkspaceShell';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function FirmAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['admin', 'firm_admin']}>
      <TopbarProvider>
        <CaseWorkspaceShell portal="firm-admin" sidebar={<FirmAdminSidebar />} topbar={<FirmAdminTopbar />}>
          {children}
        </CaseWorkspaceShell>
      </TopbarProvider>
    </AuthGuard>
  );
}
