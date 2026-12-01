'use client';

import CaseAddForm from '@/components/platform/CaseAddForm';

export default function FirmAdminCaseNewPage() {
  return (
    <div className="workspace-stack">
      <CaseAddForm redirectBase="/firm-admin/cases" />
    </div>
  );
}
