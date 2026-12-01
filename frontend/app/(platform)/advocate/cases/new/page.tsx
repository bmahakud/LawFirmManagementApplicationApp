'use client';

import CaseAddForm from '@/components/platform/CaseAddForm';

export default function AdvocateCaseNewPage() {
  return (
    <div className="workspace-stack">
      <CaseAddForm redirectBase="/advocate/cases" />
    </div>
  );
}
