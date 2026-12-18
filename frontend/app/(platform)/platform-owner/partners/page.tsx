import UsersTable from '@/components/platform-owner/UsersTable';

export default function UserDirectoryPage() {
  return <UsersTable userType="partner_manager" viewBase="/platform-owner/partners" createHref="/platform-owner/partners/new" />;
}
