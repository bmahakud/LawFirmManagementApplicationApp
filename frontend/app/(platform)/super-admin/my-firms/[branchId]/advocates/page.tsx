import UsersTable from '@/components/platform-owner/UsersTable';

export default async function BranchUsersPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = await params;
  return <UsersTable userType="advocate" branchId={branchId} viewBase="/super-admin/users/advocate" createHref={`/super-admin/users/advocate/new?branch=${encodeURIComponent(branchId)}`} />;
}
