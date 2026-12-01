import SuperAdminSidebar from '@/components/super-admin/Sidebar';
import SuperAdminTopbar from '@/components/super-admin/Topbar';
import CaseWorkspaceShell from '@/components/platform/CaseWorkspaceShell';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['super_admin', 'firm_owner']}>
      <TopbarProvider>
        <CaseWorkspaceShell portal="super-admin" sidebar={<SuperAdminSidebar />} topbar={<SuperAdminTopbar />}>
          {children}
        </CaseWorkspaceShell>
      </TopbarProvider>
    </AuthGuard>
  );
}
