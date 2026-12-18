import UsersTable from '@/components/platform-owner/UsersTable';

export default async function BranchUsersPage({ params }: { params: Promise<{ branchId: string }> }) {
  const { branchId } = await params;
  return <UsersTable userType="paralegal" branchId={branchId} viewBase="/super-admin/users/paralegal" createHref={`/super-admin/users/paralegal/new?branch=${encodeURIComponent(branchId)}`} />;
}
