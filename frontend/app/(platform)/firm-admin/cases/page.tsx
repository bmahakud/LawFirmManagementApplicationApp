import { CasesPage } from '@/components/platform/page-templates';
import { caseRegisterHref, getDirectoryForCategory } from '@/lib/caseWorkspace';

export default async function FirmAdminCasesPage({ searchParams }: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  const { category } = await searchParams;
  const directory = getDirectoryForCategory(category);
  return (
    <CasesPage
      accent="#2a4365"
      title="Admin Case Operations"
      description="Assign cases, monitor hearing history, review document flow, and manage operational updates."
      viewBase="/firm-admin/cases"
      primaryHref={caseRegisterHref('/firm-admin/cases/new', directory)}
      categoryDirectory={directory}
      importedOnly={category === 'imported'}
      primaryLabel="Create New Case"
    />
  );
}
