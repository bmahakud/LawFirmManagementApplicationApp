import { redirect } from 'next/navigation';
import { caseRegisterHref } from '@/lib/caseWorkspace';

export default function CourtCasesPage() {
  redirect(caseRegisterHref('/super-admin/cases', 'court-case'));
}
