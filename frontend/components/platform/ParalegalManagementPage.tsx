'use client';

import UsersTable from '@/components/platform-owner/UsersTable';

export default function ParalegalManagementPage({ viewBase }: { accent: string; viewBase: string }) {
  return <UsersTable userType="paralegal" viewBase={viewBase} createHref={`${viewBase}/new`} assignParalegals joinLinks />;
}
