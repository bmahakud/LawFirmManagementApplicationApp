import { DocuMindIntegration } from '@/components/platform/DocuMindIntegration';

export default function AdvocateDraftDetailPage({ params }: { params: { caseId: string } }) {
  return (
    <div className="workspace-stack">
      <DocuMindIntegration caseId={params.caseId} />
    </div>
  );
}
