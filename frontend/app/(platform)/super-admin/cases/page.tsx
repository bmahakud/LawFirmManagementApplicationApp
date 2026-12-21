import { CasesPage } from '@/components/platform/page-templates';
import { caseRegisterHref, getDirectoryForCategory } from '@/lib/caseWorkspace';

export default async function SuperAdminCasesPage({ searchParams }: {
  searchParams: Promise<{ category?: string | string[] }>;
}) {
  const { category } = await searchParams;
  const directory = getDirectoryForCategory(category);
  return (
    <CasesPage
      accent="#984c1f"
      title="Firm Case Register"
      description="Review pre-litigation matters, court cases, and their filing progress."
      primaryHref={caseRegisterHref('/super-admin/cases/new', directory)}
      primaryLabel="Create Case"
      viewBase="/super-admin/cases"
      categoryDirectory={directory}
      importedOnly={category === 'imported'}
    />
  );
}
