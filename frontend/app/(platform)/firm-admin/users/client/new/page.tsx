import { TeamMemberFormPage } from '@/components/platform/page-templates';

export default function FirmAdminNewClientPage() {
  return <TeamMemberFormPage
    accent="#2a4365"
    fixedRole="client"
    title="Add Client"
    description="Register a client to manage their matters and billing."
  />;
}
