import UsersTable from '@/components/platform-owner/UsersTable';

export default async function BranchUsersPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = await params;
  return <UsersTable userType="client" branchId={branchId} viewBase="/super-admin/users/client" createHref={`/super-admin/users/client/new?branch=${encodeURIComponent(branchId)}`} />;
}
