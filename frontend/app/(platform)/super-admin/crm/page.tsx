'use client';
import CrmLeadPipeline from '@/components/platform/CrmLeadPipeline';
export default function SuperAdminCrmPage() {
  return <CrmLeadPipeline baseCaseUrl="/super-admin/cases" userRole="super-admin" />;
}
