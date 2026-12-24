import { CaseEditForm } from '@/components/platform/CaseViewEditForm';

export default function SuperAdminCaseEditPage() {
  return (
    <div className="workspace-stack">
      <CaseEditForm viewBase="/super-admin/cases" showPageHeading />
    </div>
  );
}
