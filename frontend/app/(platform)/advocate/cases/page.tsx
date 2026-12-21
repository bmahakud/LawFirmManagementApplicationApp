import { CasesPage } from '@/components/platform/page-templates';
import { caseRegisterHref, getDirectoryForCategory } from '@/lib/caseWorkspace';

export default async function AdvocateCasesPage({ searchParams }: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  const { category } = await searchParams;
  const directory = getDirectoryForCategory(category);
  return (
    <CasesPage
      accent="#4a1c40"
      title="Assigned Matters"
      description="Review assigned cases, evidence status, next hearings, and drafting workload."
      viewBase="/advocate/cases"
      primaryHref={caseRegisterHref('/advocate/cases/new', directory)}
      primaryLabel="Create Case"
      filterByAssignedAdvocate={true}
      categoryDirectory={directory}
      importedOnly={category === 'imported'}
      framelessHeader={true}
    />
  );
}
