import UsersTable from '@/components/platform-owner/UsersTable';

export default function UserDirectoryPage() {
  return <UsersTable userType="client" viewBase="/super-admin/users/client" createHref="/super-admin/users/client/new" joinLinks />;
}
