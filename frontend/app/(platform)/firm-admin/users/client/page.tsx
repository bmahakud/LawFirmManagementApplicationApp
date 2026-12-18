import UsersTable from '@/components/platform-owner/UsersTable';

export default function UserDirectoryPage() {
  return <UsersTable userType="client" viewBase="/firm-admin/users/client" createHref="/firm-admin/users/client/new" joinLinks />;
}
