import PlatformOwnerSidebar from '@/components/platform-owner/Sidebar';
import PlatformOwnerTopbar from '@/components/platform-owner/Topbar';
import WorkspaceFrame from '@/components/platform/WorkspaceFrame';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function PlatformOwnerLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['platform_owner']}>
      <TopbarProvider>
        <WorkspaceFrame sidebar={<PlatformOwnerSidebar />} topbar={<PlatformOwnerTopbar />}>
          {children}
        </WorkspaceFrame>
      </TopbarProvider>
    </AuthGuard>
  );
}
