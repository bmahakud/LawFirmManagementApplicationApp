import AdvocateSidebar from '@/components/advocate/Sidebar';
import AdvocateTopbar from '@/components/advocate/Topbar';
import CaseWorkspaceShell from '@/components/platform/CaseWorkspaceShell';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function AdvocateLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['advocate', 'lawyer']}>
      <TopbarProvider>
        <CaseWorkspaceShell portal="advocate" sidebar={<AdvocateSidebar />} topbar={<AdvocateTopbar />}>
          {children}
        </CaseWorkspaceShell>
      </TopbarProvider>
    </AuthGuard>
  );
}
