import UsersTable from '@/components/platform-owner/UsersTable';

export default function SuperAdminClientsPage() {
  return <UsersTable userType="client" viewBase="/super-admin/clients" createHref="/super-admin/clients/new" joinLinks />;
}
