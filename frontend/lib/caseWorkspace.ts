export const CASE_SECTIONS = ['Overview', 'Hearings', 'Documents', 'Drafting', 'Billing'] as const;
export type CaseSection = typeof CASE_SECTIONS[number];

export const DOCUMENT_SECTIONS = ['case', 'client', 'other', 'court_forms', 'personalized_templates'] as const;
export type DocumentSection = typeof DOCUMENT_SECTIONS[number];

export type CaseWorkspacePortal = 'advocate' | 'super-admin' | 'firm-admin';
export const CASE_DIRECTORIES = {
  'pre-litigation': { category: 'pre_litigation', label: 'Pre-Litigation' },
  'court-case': { category: 'court_case', label: 'Court Cases' },
} as const;
export type CaseDirectory = keyof typeof CASE_DIRECTORIES;

export function getDirectoryForCategory(category: unknown): CaseDirectory | null {
  if (category === 'pre_litigation') return 'pre-litigation';
  if (category === 'court_case') return 'court-case';
  return null;
}

export function caseRegisterHref(path: string, directory: CaseDirectory | null) {
  return directory ? `${path}?category=${CASE_DIRECTORIES[directory].category}` : path;
}

export function getCaseId(pathname: string, portal: CaseWorkspacePortal) {
  const match = pathname.match(/^\/(advocate|super-admin|firm-admin)\/cases\/([\w-]+)(?:\/edit)?\/?$/);
  if (!match || match[1] !== portal) return null;
  const caseId = match[2];
  if (caseId === 'new' || (portal === 'super-admin' && (caseId === 'pre-litigation' || caseId === 'court-case'))) return null;
  return caseId;
}

export function isSuperAdminCaseArea(pathname: string) {
  return /^\/super-admin\/(?:cases(?:\/|$)|documents\/)/.test(pathname);
}

export function getCaseDirectory(params: Pick<URLSearchParams, 'get'>): CaseDirectory | null {
  const directory = params.get('fromDirectory');
  return directory === 'pre-litigation' || directory === 'court-case' ? directory : null;
}

export function withCaseDirectory(href: string, directory: CaseDirectory | null) {
  return directory ? `${href}${href.includes('?') ? '&' : '?'}fromDirectory=${directory}` : href;
}

export function getCaseWorkspaceSection(params: Pick<URLSearchParams, 'get'>): CaseSection {
  const tab = params.get('tab');
  if (tab === 'Court Forms' || params.get('formId') || params.get('newBlank') === 'true') return 'Documents';
  return CASE_SECTIONS.find(section => section === tab) ?? 'Overview';
}

export function getCaseDocumentSection(params: Pick<URLSearchParams, 'get'>): DocumentSection {
  if (params.get('tab') === 'Court Forms' || params.get('formId') || params.get('newBlank') === 'true') {
    return 'court_forms';
  }
  return DOCUMENT_SECTIONS.find(section => section === params.get('subtab')) ?? 'case';
}

export function caseWorkspaceHref(path: string, section: CaseSection, documents: DocumentSection = 'case') {
  const query = new URLSearchParams({ tab: section });
  if (documents !== 'case' || section === 'Documents') query.set('subtab', documents);
  return `${path}?${query}`;
}
