import { redirect } from 'next/navigation';
import { caseRegisterHref } from '@/lib/caseWorkspace';

export default function PreLitigationPage() {
  redirect(caseRegisterHref('/super-admin/cases', 'pre-litigation'));
}
