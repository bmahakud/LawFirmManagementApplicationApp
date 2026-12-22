'use client';

import { CaseWorkspace } from '@/components/platform/CaseWorkspace';

export default function FirmAdminCaseDetailPage() {
  return <CaseWorkspace focusedWorkspace role="firm-admin" viewBase="/firm-admin/cases" />;
}
