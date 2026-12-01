import PartnerManagerSidebar from '@/components/partner-manager/Sidebar';
import PartnerManagerTopbar from '@/components/partner-manager/Topbar';
import WorkspaceFrame from '@/components/platform/WorkspaceFrame';
import AuthGuard from '@/components/platform/AuthGuard';
import { TopbarProvider } from '@/components/platform/TopbarContext';

export default function PartnerManagerLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard allowedRoles={['partner_manager']}>
      <TopbarProvider>
        <WorkspaceFrame sidebar={<PartnerManagerSidebar />} topbar={<PartnerManagerTopbar />}>
          {children}
        </WorkspaceFrame>
      </TopbarProvider>
    </AuthGuard>
  );
}
