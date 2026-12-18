import UsersTable from '@/components/platform-owner/UsersTable';

export default function UserDirectoryPage() {
  return <UsersTable userType="super_admin" viewBase="/platform-owner/users/super-admin" createHref="/platform-owner/users/super-admin/new" />;
}
