import ClientSidebar from '@/components/client/Sidebar';
import ClientTopbar from '@/components/client/Topbar';
import WorkspaceFrame from '@/components/platform/WorkspaceFrame';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function ClientLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['client']}>
      <TopbarProvider>
        <WorkspaceFrame sidebar={<ClientSidebar />} topbar={<ClientTopbar />}>
          {children}
        </WorkspaceFrame>
      </TopbarProvider>
    </AuthGuard>
  );
}
