'use client';

import { useState, useEffect, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import Link from 'next/link';
import ImportedCaseEditDialog from './ImportedCaseEditDialog';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import {
  Briefcase, Gavel, FileText, ClipboardList,
  CreditCard, History, Settings, Calendar,
  Upload, PenTool, Clock, Search, Filter,
  Plus, MoreVertical, Eye, Download, Edit2,
  Trash2, File, ChevronLeft, ChevronRight,
  Info, Users, Scale, FileOutput, CheckCircle2,
  ArrowRight, Loader2, UserCheck, Folder, Sparkles,
  Building2, Save, X, AlertCircle, Hash, Layers, Copy
} from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { toast } from 'react-hot-toast';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { requiredCaseMetadata, manualCaseNumbers } from '@/lib/case-metadata';
import { courtDate, upcomingCourtDate } from '@/lib/ecourts-import';
import { useTopbarTitle } from './TopbarContext';
import DocumentManager from './DocumentManager';
import CourtImportSourceDetails, { type CourtSourceDetails } from './CourtImportSourceDetails';
import ECourtsImportLauncher from './ECourtsImportLauncher';
import { importPortalAllowed } from '@/lib/ecourts-import';
import DocumentVerificationSystem from './DocumentVerificationSystem';
import PDFCourtFormEditor from './PDFCourtFormEditor';
import PersonalizedTemplatesManager from './PersonalizedTemplatesManager';
import { DocuMindIntegration, SharedCaseDraft } from './DocuMindIntegration';
import CaseTypeSelect from './CaseTypeSelect';
import CaseBillingPanel from './CaseBillingPanel';
import { useCaseNavigation } from './CaseNavigationGuard';
import { DOCUMENT_SECTIONS, caseRegisterHref, caseWorkspaceHref, getCaseDirectory, getCaseDocumentSection, getCaseWorkspaceSection, withCaseDirectory, type DocumentSection } from '@/lib/caseWorkspace';

// --- Types ---
interface CaseHearing {
  id: string;
  hearing_date: string;
  purpose: string;
  status: 'scheduled' | 'completed' | 'adjourned';
  judge_remarks?: string;
  order_passed?: string;
  notes?: string;
}

interface CaseData {
  access?: "manage" | "edit" | "comment" | "view" | null;
  court_imported?: boolean;
  party_details?: { petitioners: string[]; respondents: string[]; opposing_counsel: string[] };
  import_setup_complete?: boolean;
  court_import_details?: CourtSourceDetails | null;
  id: string;
  case_title: string;
  case_number: string;
  is_registered?: boolean;
  registration_number?: string;
  is_lead_converted?: boolean;
  originating_lead_id?: string | null;
  case_type: string;
  category: string;
  stage: string;
  description: string;
  status: string;
  priority: string;
  petitioner_name: string;
  respondent_name: string;
  opposing_counsel: string;
  representing: string;
  court_name: string;
  court_no: string;
  judge_name: string;
  district: string;
  state: string;
  cnr_number: string;
  filing_date: string;
  next_hearing_date: string;
  court_next_hearing_date?: string | null;
  client_name: string;
  advocate_name: string;
  branch_name: string;
  paralegal_name?: string;
  billing_type: string;
  estimated_value: string;
  total_fee: string;
  hearing_fee: string;
  activities: any[];
  hearings: CaseHearing[];
  drafts: any[];
  [key: string]: any;
}

// --- Helpers ---
const formatDate = (dateString: string) => {
  if (!dateString) return '—';
  const date = new Date(dateString);
  return date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

const formatCurrency = (value: string | number) => {
  if (!value) return '₹ 0.00';
  const num = typeof value === 'string' ? parseFloat(value) : value;
  return `₹ ${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const formatNextHearing = (record: CaseData) => record.next_hearing_date ? formatDate(record.next_hearing_date)
  : upcomingCourtDate(record) ? `${courtDate(record.court_next_hearing_date)} (court date only)` : '—';

const formatTitleCase = (str: string) => {
  if (!str) return '—';
  return str.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
};

const STATE_OPTIONS = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

// --- Sub-components ---
const Badge = ({ children, variant = 'default' }: { children: React.ReactNode, variant?: string }) => {
  const variants: any = {
    default: 'bg-purple-50 text-purple-700 border-purple-100',
    open: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    medium: 'bg-orange-50 text-orange-600 border-orange-100',
    high: 'bg-red-50 text-red-600 border-red-100',
    completed: 'bg-green-50 text-green-700 border-green-100',
    pending: 'bg-blue-50 text-blue-700 border-blue-100 advocate:bg-advocate-warning-surface advocate:text-advocate-warning-ink advocate:border-advocate-warning-border',
    draft: 'bg-gray-100 text-gray-700 border-gray-200',
    registered: 'bg-emerald-50 text-emerald-700 border-emerald-200 font-semibold',
    unregistered: 'bg-amber-50 text-amber-700 border-amber-200 font-semibold'
  };
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium border ${variants[variant?.toLowerCase()] || variants.default}`}>
      {children}
    </span>
  );
};

const CARD_SECTION_DESCRIPTIONS: Record<string, string> = {
  'Matter Summary': 'Provides an executive overview of this legal matter, including case title, advocate reference number, court registration / diary status, case category, priority level, and substantive case description.',
  'Parties': 'Lists all key individuals and legal entities involved in the dispute, including the petitioner/complainant, respondent/accused, opposing legal counsel, and the client representation capacity.',
  'Court Information': 'Contains the judicial jurisdiction details such as court name and bench, district, state, court hall number, presiding judge, formal filing date, CNR number, and next hearing date.',
  'Assignments': 'Shows the internal law firm staffing for this matter, including the primary client account, firm branch location, handling lead advocate, assigned paralegal, or solo advocate in charge.',
  'Economics & Status': 'Displays the commercial and fee structure for the case, including billing type (hourly/retainer/flat fee), total fees, estimated dispute value, and hearing appearance charges.',
  'Activity Snapshot': 'Shows an audit trail of chronological case updates, status transitions, hearing adjustments, and recent case file modifications.'
};

const overviewCard = 'workspace-panel';
const overviewFields = 'grid grid-cols-2 gap-x-4 gap-y-3';

function CardHeader({ title, icon: Icon, action }: {
  title: string;
  icon: typeof Briefcase;
  action?: ReactNode;
}) {
  const descriptionId = useId();

  return (
    <div className="relative mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="flex items-center gap-2">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-purple-800" />
        <h3 className="text-base font-semibold text-gray-900">{title}</h3>
        <div className="group flex items-center">
          <button
            type="button"
            className="rounded-md p-1 text-gray-500 transition-colors hover:bg-purple-50 hover:text-purple-700"
            aria-label={`About ${title}`}
            aria-describedby={descriptionId}
          >
            <Info aria-hidden="true" className="size-3.5" />
          </button>
          <p
            id={descriptionId}
            role="tooltip"
            className="pointer-events-none invisible absolute left-0 top-full z-30 mt-1 w-72 max-w-full rounded-lg border border-gray-200 bg-white p-3 text-xs leading-relaxed text-gray-700 shadow-sm group-hover:visible group-focus-within:visible"
          >
            {CARD_SECTION_DESCRIPTIONS[title]}
          </p>
        </div>
      </div>
      {action}
    </div>
  );
}

function Field({ label, value, className = '', copyable }: { label: string; value: ReactNode; className?: string; copyable?: boolean }) {
  return (
    <div className={`min-w-0 space-y-0.5 ${className}`}>
      <dt className="text-xs font-medium leading-snug text-gray-500">{label}</dt>
      <dd className="break-words text-sm font-medium leading-snug text-gray-900">
        {value || '—'}
        {copyable && typeof value === 'string' && value && (
          <button
            type="button"
            aria-label={`Copy ${label}`}
            title={`Copy ${label}`}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(value);
                toast.success(`${label} copied`);
              } catch {
                toast.error('Could not copy to clipboard');
              }
            }}
            className="ml-1 inline-flex rounded p-1 align-middle text-gray-500 hover:bg-purple-50 hover:text-purple-700"
          >
            <Copy aria-hidden="true" className="size-3.5" />
          </button>
        )}
      </dd>
    </div>
  );
}

function CaseOverviewDetails({ caseData, compact, showRecordDetails, onUpdateDetails }: {
  caseData: CaseData;
  compact: boolean;
  showRecordDetails: boolean;
  onUpdateDetails?: () => void;
}) {
  const card = compact ? overviewCard : 'min-w-0 rounded-xl border border-gray-200 bg-white p-6 shadow-sm';
  const refNumber = caseData.advocate_ref_no || (caseData.court_imported ? null : caseData.case_number);
  const registered = caseData.filing_stage === 'registered';
  const registeredNumber = caseData.registered_case_no || caseData.registration_number;
  const lifecycle = [
    {
      label: 'When Filing',
      value: refNumber,
      description: 'Temp No (Advocate Ref)',
      active: caseData.filing_stage === 'filing' || (!caseData.filing_stage && !caseData.is_registered),
      highlight: 'bg-blue-50 text-blue-900',
    },
    {
      label: 'Checking by Court',
      value: caseData.unregistered_no,
      description: 'Unregistered No (Diary)',
      active: caseData.filing_stage === 'checking',
      highlight: 'bg-amber-50 text-amber-900',
    },
    {
      label: 'Registration',
      value: registered ? registeredNumber || 'Registered' : 'Pending Registration',
      description: 'Registered Case No',
      active: registered,
      highlight: 'bg-emerald-50 text-emerald-900',
    },
  ];

  const summary = (
    <section aria-label="Matter Summary" className={`${card} ${compact ? '' : 'md:col-span-2'}`}>
      <CardHeader
        title="Matter Summary"
        icon={Briefcase}
        action={onUpdateDetails && (
          <button
            type="button"
            onClick={onUpdateDetails}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-[#0e2340] transition-colors hover:bg-slate-200 advocate:advocate-action-secondary"
          >
            <Edit2 aria-hidden="true" className="size-4 shrink-0" />
            Update Lifecycle / Numbers
          </button>
        )}
      />

      <div className="mb-4">
        <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold text-gray-700">
          <Layers aria-hidden="true" className="size-4 shrink-0 text-purple-800" />
          Case Number Lifecycle
        </h4>
        <ol className={`grid divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 ${compact
          ? '@min-[32rem]/case-overview:grid-cols-3 @min-[32rem]/case-overview:divide-x @min-[32rem]/case-overview:divide-y-0'
          : 'sm:grid-cols-3 sm:divide-x sm:divide-y-0'}`}>
          {lifecycle.map((step, index) => (
            <li
              key={step.label}
              aria-current={step.active ? 'step' : undefined}
              className={`min-w-0 space-y-1 px-3 py-2.5 ${step.active ? step.highlight : ''}`}
            >
              <p className="text-xs font-semibold leading-snug">{index + 1}. {step.label}</p>
              <p className="break-words text-sm font-semibold leading-snug">{step.value || '—'}</p>
              <p className="text-[11px] leading-snug text-gray-600">{step.description}</p>
            </li>
          ))}
        </ol>
      </div>

      <dl className={`${overviewFields} ${compact ? '@min-[80rem]/case-overview:grid-cols-3' : ''}`}>
        <Field label="Case Title / Remarks" value={caseData.case_title} copyable={showRecordDetails} />
        <Field label="Case Type" value={formatTitleCase(caseData.case_type)} />
        <Field label="Category" value={formatTitleCase(caseData.category)} />
        <Field label="Advocate Ref No (Temp)" value={refNumber} copyable={showRecordDetails} />
        <Field label="Unregistered (Diary) No" value={caseData.unregistered_no} />
        <Field label="Registered Case No" value={registered ? registeredNumber : 'Pending Registration'} />
        <Field label="Case Year" value={caseData.case_year} />
        <Field label="Stage" value={formatTitleCase(caseData.stage)} />
        <Field label="Status" value={formatTitleCase(caseData.status)} />
        <Field label="Priority" value={formatTitleCase(caseData.priority)} />
        <Field label="Description" value={caseData.description} className={compact ? 'col-span-full @min-[80rem]/case-overview:col-span-2' : 'col-span-full'} />
        {showRecordDetails && caseData.case_summary && (
          <Field label="Case Summary" className="col-span-full" value={<span className="whitespace-pre-wrap">{caseData.case_summary}</span>} />
        )}
      </dl>
    </section>
  );

  const parties = (
    <section aria-label="Parties" className={card}>
      <CardHeader title="Parties" icon={Users} />
      <dl className={compact ? overviewFields : 'grid gap-3'}>
        <Field label="Petitioner" value={caseData.party_details?.petitioners?.length ? <ul className="space-y-1">{caseData.party_details.petitioners.map((name, index) => <li key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{name}</li>)}</ul> : caseData.petitioner_name} />
        <Field label="Respondent" value={caseData.party_details?.respondents?.length ? <ul className="space-y-1">{caseData.party_details.respondents.map((name, index) => <li key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{name}</li>)}</ul> : caseData.respondent_name} />
        <Field label="Opposing Counsel" value={caseData.party_details?.opposing_counsel?.length ? <ul className="space-y-1">{caseData.party_details.opposing_counsel.map((name, index) => <li key={index} className="whitespace-pre-wrap [overflow-wrap:anywhere]">{name}</li>)}</ul> : caseData.opposing_counsel} />
        <Field label="Representing" value={formatTitleCase(caseData.representing)} />
      </dl>
    </section>
  );

  const court = (
    <section aria-label="Court Information" className={card}>
      <CardHeader title="Court Information" icon={Gavel} />
      <dl className={`${overviewFields} ${compact ? '@min-[72rem]/case-overview:grid-cols-4' : ''}`}>
        <Field label="Court Name" value={caseData.court_name} />
        <Field label="District" value={caseData.district} />
        <Field label="Court No." value={caseData.court_no} />
        <Field label="State" value={caseData.state} />
        <Field label="Judge" value={caseData.judge_name} />
        <Field label="Filing Date" value={formatDate(caseData.filing_date)} />
        <Field label="CNR Number" value={caseData.cnr_number} copyable={showRecordDetails} />
        <Field label="Next Hearing" value={formatNextHearing(caseData)} />
      </dl>
    </section>
  );

  const assignments = (
    <section aria-label="Assignments" className={card}>
      <CardHeader title="Assignments" icon={Users} />
      <dl className={overviewFields}>
        <Field label="Client" value={caseData.client_name} />
        <Field label="Branch" value={caseData.branch_name} />
        <Field label="Advocate" value={caseData.advocate_name} />
        <Field label="Paralegal" value={caseData.paralegal_name} />
        <Field label="Solo Advocate" value={caseData.solo_advocate_name} className="col-span-full" />
      </dl>
    </section>
  );

  const finances = (
    <section aria-label="Economics & Status" className={card}>
      <CardHeader title="Economics & Status" icon={CreditCard} />
      <dl className={overviewFields}>
        <Field label="Billing Type" value={formatTitleCase(caseData.billing_type)} />
        <Field label="Total Fee" value={formatCurrency(caseData.total_fee)} />
        <Field label="Estimated Value" value={formatCurrency(caseData.estimated_value)} />
        <Field label="Hearing Fee" value={formatCurrency(caseData.hearing_fee)} />
        {showRecordDetails && caseData.additional_expenses && <Field label="Additional Expenses" value={formatCurrency(caseData.additional_expenses)} />}
        {showRecordDetails && caseData.payment_terms && <Field label="Payment Terms" value={caseData.payment_terms} />}
        {showRecordDetails && caseData.loe_notes && (
          <Field label="LOE Notes" className="col-span-full" value={<span className="whitespace-pre-wrap">{caseData.loe_notes}</span>} />
        )}
      </dl>
    </section>
  );

  const activity = (
    <section aria-label="Activity Snapshot" className={`${card} ${compact ? 'col-span-full' : 'md:col-span-2 lg:col-span-1'}`}>
      <CardHeader title="Activity Snapshot" icon={History} />
      {caseData.activities?.length > 0 ? (
        <ul className="divide-y divide-gray-100">
          {caseData.activities.map((act, index) => (
            <li key={index} className="flex items-start gap-2.5 py-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-purple-100 text-[10px] font-semibold text-purple-800">
                {act.performed_by_name?.split(' ').map((name: string) => name[0]).join('') || 'U'}
              </span>
              <div className="min-w-0">
                <p className="break-words text-sm font-medium">{act.description}</p>
                <p className="text-xs text-gray-500">
                  {formatDate(act.created_at)}
                  {showRecordDetails && act.performed_by_name ? ` · ${act.performed_by_name}` : ''}
                </p>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-gray-500">No recent activity.</p>
      )}
      {!showRecordDetails && (
        <button className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-gray-900 hover:text-purple-700">
          View Full Timeline <ChevronRight aria-hidden="true" className="size-4" />
        </button>
      )}
    </section>
  );

  if (!compact) {
    return (
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
        {summary}
        {parties}
        {court}
        {assignments}
        {finances}
        {activity}
      </div>
    );
  }

  return (
    <div className="grid items-start gap-3 @min-[60rem]/case-overview:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] @min-[60rem]/case-overview:grid-rows-[auto_1fr_auto]">
      {summary}
      <div className="grid min-w-0 gap-3 @min-[60rem]/case-overview:row-span-2">
        {parties}
        {assignments}
        {finances}
      </div>
      {court}
      {activity}
      {showRecordDetails && (
        <details className="workspace-panel col-span-full">
          <summary className="cursor-pointer text-sm font-semibold text-gray-900">Record Metadata</summary>
          <dl className={`mt-3 ${overviewFields} sm:grid-cols-3`}>
            <Field label="Created At" value={formatDate(caseData.created_at)} />
            <Field label="Updated At" value={formatDate(caseData.updated_at)} />
            <Field label="Case ID" value={caseData.id} copyable />
            <Field label="Firm ID" value={caseData.firm} copyable />
            <Field label="Branch ID" value={caseData.branch} copyable />
            <Field label="Client ID" value={caseData.client} copyable />
            <Field label="Advocate ID" value={caseData.assigned_advocate} copyable />
            {caseData.assigned_paralegal && <Field label="Paralegal ID" value={caseData.assigned_paralegal} copyable />}
          </dl>
        </details>
      )}
    </div>
  );
}

// --- Subtab Detailed Information Guides ---
const TAB_DESCRIPTIONS: Record<string, { title: string; desc: string }> = {
  case: {
    title: 'Case Filing Pack',
    desc: 'Official documents compiled into the case\'s Master Filing PDF with court sequence numbers and annexures, which you can also open, edit, and annotate within the Drafting tool.'
  },
  client: {
    title: 'Client Requests',
    desc: 'Request documents directly from your client. Once the client uploads them, you can review and verify them here to automatically move them into the Case Filing Pack. If the client cannot upload from their portal, you can also upload and verify on their behalf.'
  },
  other: {
    title: 'Supporting Files',
    desc: 'Store standalone reference documents, evidence, and research files that are not merged into the Master Filing PDF. You can also copy or move any file between Case Filing Pack and Supporting Files whenever needed.'
  },
  court_forms: {
    title: 'Court Forms',
    desc: 'Generate, draft, finalize, and edit case-specific official court forms for this case before filing.'
  },
  personalized_templates: {
    title: 'Personalized Templates',
    desc: 'Create and customize your own personalized legal templates (such as Affidavits, Petitions, or Notices) tailored for this case file, with the option to add them to the Case Filing Pack.'
  }
};

const documentIcons = {
  case: Folder,
  client: UserCheck,
  other: FileText,
  court_forms: ClipboardList,
  personalized_templates: Sparkles,
};

export function CaseWorkspace({
  viewBase = '/advocate/cases',
  role = 'advocate',
  focusedWorkspace = false,
  accent = focusedWorkspace ? 'var(--color-advocate-brand)' : '#311042',
}: {
  viewBase?: string;
  role?: 'advocate' | 'client' | 'firm-admin' | 'super-admin';
  accent?: string;
  focusedWorkspace?: boolean;
}) {
  const params = useParams();
  const router = useRouter();
  const workspaceRef = useRef<HTMLDivElement>(null);
  const { confirmNavigation } = useCaseNavigation();
  const caseId = params?.caseId as string;

  const searchParams = useSearchParams();
  const isSuperAdmin = role === 'super-admin';
  const caseDirectory = focusedWorkspace ? getCaseDirectory(searchParams) : null;
  const initialTabFromUrl = searchParams.get('tab');
  const sharedDraftId = searchParams.get('sharedDraft');
  const initialSubTabFromUrl = searchParams.get('subtab');
  const initialFormId = searchParams.get('formId');
  const newBlank = searchParams.get('newBlank') === 'true';

  const [legacyFormId, setActiveFormId] = useState<string | null>(initialFormId);
  const activeFormId = focusedWorkspace ? initialFormId : legacyFormId;

  // --- Subtab Tooltip Info State ---
  const [tabInfoTooltip, setTabInfoTooltip] = useState<{
    id: string;
    title: string;
    desc: string;
    x: number;
    y: number;
  } | null>(null);

  const hideTabInfoTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleShowTabInfo = (key: string, e: React.MouseEvent<HTMLElement>) => {
    if (hideTabInfoTimeoutRef.current) {
      clearTimeout(hideTabInfoTimeoutRef.current);
      hideTabInfoTimeoutRef.current = null;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const info = TAB_DESCRIPTIONS[key];
    if (!info) return;

    const width = 340;
    let left = rect.left + rect.width / 2 - width / 2;
    if (left < 16) left = 16;
    if (typeof window !== 'undefined' && left + width > window.innerWidth - 16) {
      left = window.innerWidth - width - 16;
    }

    setTabInfoTooltip({
      id: key,
      title: info.title,
      desc: info.desc,
      x: left,
      y: rect.bottom + 8
    });
  };

  const handleHideTabInfo = () => {
    hideTabInfoTimeoutRef.current = setTimeout(() => {
      setTabInfoTooltip(null);
    }, 150);
  };

  useEffect(() => {
    const handleDismissTooltip = () => setTabInfoTooltip(null);
    window.addEventListener('scroll', handleDismissTooltip, true);
    window.addEventListener('resize', handleDismissTooltip);
    return () => {
      window.removeEventListener('scroll', handleDismissTooltip, true);
      window.removeEventListener('resize', handleDismissTooltip);
      if (hideTabInfoTimeoutRef.current) clearTimeout(hideTabInfoTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    setActiveFormId(initialFormId);
  }, [initialFormId]);

  const [legacyTab, setActiveTab] = useState(() => {
    if (initialTabFromUrl === 'Court Forms') return 'Documents';
    const tab = initialTabFromUrl || (caseId && typeof window !== 'undefined' ? sessionStorage.getItem(`lastCaseTab_${caseId}`) : null) || 'Overview';
    return tab;
  });
  const [legacyDocumentSection, setDocSubTab] = useState<DocumentSection>(() => {
    const validSubTabs = role === 'client'
      ? ['client', 'case']
      : ['client', 'case', 'other', 'court_forms', 'personalized_templates'];
    const fromUrl = initialSubTabFromUrl && validSubTabs.includes(initialSubTabFromUrl) ? (initialSubTabFromUrl as any) : null;
    const fromSession = caseId && typeof window !== 'undefined' ? (sessionStorage.getItem(`lastCaseSubTab_${caseId}`) as any) : null;
    if (role !== 'client' && (initialFormId || newBlank || initialTabFromUrl === 'Court Forms')) return 'court_forms';
    return fromUrl || (fromSession && validSubTabs.includes(fromSession) ? fromSession : null) || 'case';
  });
  const activeTab = focusedWorkspace ? getCaseWorkspaceSection(searchParams) : legacyTab;
  const docSubTab = focusedWorkspace ? getCaseDocumentSection(searchParams) : legacyDocumentSection;
  const [openedDrafting, setOpenedDrafting] = useState(false);

  useEffect(() => {
    if (focusedWorkspace && activeTab === 'Drafting') setOpenedDrafting(true);
  }, [focusedWorkspace, activeTab]);

  useLayoutEffect(() => {
    if (focusedWorkspace) workspaceRef.current?.closest('[data-case-workspace-scroll]')?.scrollTo({ top: 0 });
  }, [focusedWorkspace, activeTab, docSubTab]);

  const casePath = `${viewBase}/${caseId}`;
  const casesListPath = caseRegisterHref(viewBase, caseDirectory);
  const documentSections = DOCUMENT_SECTIONS.filter(section => role !== 'client' || section === 'case' || section === 'client');
  const selectDocumentSection = (section: DocumentSection) => {
    if (focusedWorkspace) {
      if (confirmNavigation()) window.history.pushState(null, '', withCaseDirectory(caseWorkspaceHref(casePath, 'Documents', section), caseDirectory));
      return;
    }
    setDocSubTab(section);
    setActiveFormId(null);
    window.history.replaceState(null, '', caseWorkspaceHref(casePath, 'Documents', section));
  };

  const [caseData, setCaseData] = useState<CaseData | null>(null);
  const [courtRefreshRevision, setCourtRefreshRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [caseError, setCaseError] = useState(false);

  // --- Incomplete Case Details Modal (for CRM Finalized Cases) ---
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [savingDetails, setSavingDetails] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsAttempted, setDetailsAttempted] = useState(false);
  const [detailsForm, setDetailsForm] = useState({
    court_name: '',
    court_no: '',
    judge_name: '',
    district: '',
    state: '',
    case_number: '',
    advocate_ref_no: '',
    unregistered_no: '',
    registered_case_no: '',
    case_no: '',
    case_year: new Date().getFullYear().toString(),
    filing_stage: 'filing' as 'filing' | 'checking' | 'registered',
    is_registered: true,
    registration_number: '',
    cnr_number: '',
    case_type: '',
    filing_date: '',
    next_hearing_date: '',
    petitioner_name: '',
    respondent_name: '',
    opposing_counsel: '',
    representing: 'petitioner',
    description: '',
  });

  const detailsRequiredErrors = detailsAttempted ? requiredCaseMetadata(detailsForm)
    : { court_name: '', case_type: '', filing_date: '' };
  const hasDetailsRequiredErrors = Object.values(detailsRequiredErrors).some(Boolean);

  const isLeadConverted = Boolean(caseData?.is_lead_converted || caseData?.originating_lead_id);
  const isMissingRequiredDetails = isLeadConverted && Object.values(requiredCaseMetadata(caseData || {})).some(Boolean);

  useEffect(() => {
    if (!caseData) return;
    setDetailsAttempted(false);
    const initialStage = caseData.filing_stage || (caseData.is_registered ? 'registered' : caseData.unregistered_no ? 'checking' : 'filing');
    setDetailsForm({
      court_name: caseData.court_name || '',
      court_no: caseData.court_no || '',
      judge_name: caseData.judge_name || '',
      district: caseData.district || '',
      state: caseData.state || '',
      case_number: caseData.case_number || '',
      advocate_ref_no: caseData.advocate_ref_no || (caseData.court_imported ? '' : caseData.case_number) || '',
      unregistered_no: caseData.unregistered_no || '',
      registered_case_no: caseData.registered_case_no || (caseData.is_registered ? caseData.registration_number : '') || '',
      case_no: caseData.case_no || '',
      case_year: caseData.case_year || (caseData.court_imported ? '' : caseData.filing_date ? caseData.filing_date.substring(0, 4) : new Date().getFullYear().toString()),
      filing_stage: initialStage as any,
      is_registered: initialStage === 'registered',
      registration_number: caseData.registration_number || '',
      cnr_number: caseData.cnr_number || '',
      case_type: caseData.case_type || '',
      filing_date: caseData.filing_date ? caseData.filing_date.split('T')[0] : caseData.court_imported ? '' : new Date().toISOString().split('T')[0],
      next_hearing_date: caseData.next_hearing_date ? caseData.next_hearing_date.split('T')[0] : '',
      petitioner_name: caseData.petitioner_name || (caseData.court_imported ? '' : caseData.client_name) || '',
      respondent_name: caseData.respondent_name || '',
      opposing_counsel: caseData.opposing_counsel || '',
      representing: caseData.representing || (caseData.court_imported ? '' : 'petitioner'),
      description: caseData.description || '',
    });

    const isConverted = Boolean(caseData.is_lead_converted || caseData.originating_lead_id);
    const isMissingCore = Object.values(requiredCaseMetadata(caseData)).some(Boolean);
    const hasSkipped = typeof window !== 'undefined' && sessionStorage.getItem(`skippedCaseSetup_${caseData.id}`) === 'true';

    if ((caseData.access === 'manage' || caseData.access === 'edit') && isConverted && isMissingCore && !hasSkipped) {
      setShowDetailsModal(true);
    }
  }, [caseData, role]);

  const handleSkip = () => {
    setDetailsAttempted(false);
    setDetailsError(null);
    if (typeof window !== 'undefined' && caseData) {
      sessionStorage.setItem(`skippedCaseSetup_${caseData.id}`, 'true');
    }
    setShowDetailsModal(false);
  };

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setDetailsAttempted(true);
    const missing = !detailsForm.court_name.trim() ? 'court_name'
      : !detailsForm.case_type.trim() ? 'case_type' : !detailsForm.filing_date ? 'filing_date' : null;
    if (missing) {
      setDetailsError(null);
      requestAnimationFrame(() => {
        const field = document.getElementById(`case-required-${missing}`);
        (field?.querySelector<HTMLElement>('[role="button"]') || field)?.focus();
        field?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }
    setSavingDetails(true);
    setDetailsError(null);

    try {
      const payload: any = { ...detailsForm };
      Object.assign(payload, manualCaseNumbers(detailsForm));

      Object.keys(payload).forEach((k) => {
        if (payload[k] === '') payload[k] = null;
      });

      const res = await customFetch(API.CASES.DETAIL(caseId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.detail || data.error || 'Failed to update case details');
      }

      setCaseData(data);
      setShowDetailsModal(false);
      toast.success(caseData?.category === 'pre_litigation' && data.category === 'court_case'
        ? 'Matter moved to Court Cases'
        : 'Case details saved successfully!');
    } catch (err: any) {
      setDetailsError(err.message || 'Error updating case details');
      toast.error(err.message || 'Failed to save details');
    } finally {
      setSavingDetails(false);
    }
  };

  useEffect(() => {
    if (!focusedWorkspace && role === 'client' && !['case', 'client'].includes(docSubTab)) {
      setDocSubTab('case');
    }
  }, [focusedWorkspace, role, docSubTab]);

  useEffect(() => {
    if (focusedWorkspace) return;
    if (initialTabFromUrl === 'Court Forms') {
      setActiveTab('Documents');
      setDocSubTab(role === 'client' ? 'case' : 'court_forms');
    } else if (initialTabFromUrl) {
      setActiveTab(initialTabFromUrl);
    }
    const validSubTabs = role === 'client'
      ? ['client', 'case']
      : ['client', 'case', 'other', 'court_forms', 'personalized_templates'];
    if (initialSubTabFromUrl && validSubTabs.includes(initialSubTabFromUrl)) {
      setDocSubTab(initialSubTabFromUrl as any);
    }
  }, [focusedWorkspace, initialTabFromUrl, initialSubTabFromUrl, role]);

  useEffect(() => {
    if (!focusedWorkspace && caseId && activeTab && typeof window !== 'undefined') {
      sessionStorage.setItem(`lastCaseTab_${caseId}`, activeTab);
    }
  }, [focusedWorkspace, caseId, activeTab]);

  useEffect(() => {
    if (!focusedWorkspace && caseId && docSubTab && typeof window !== 'undefined') {
      sessionStorage.setItem(`lastCaseSubTab_${caseId}`, docSubTab);
    }
  }, [focusedWorkspace, caseId, docSubTab]);

  const caseReference = caseData?.registered_case_no || caseData?.registration_number || caseData?.unregistered_no ||
    caseData?.advocate_ref_no || caseData?.case_number;
  useTopbarTitle(
    caseData?.case_title ?? (caseError ? 'Case unavailable' : 'Loading case…'),
    caseData ? [
      focusedWorkspace && caseReference ? `Case ${caseReference}` : '',
      caseData.category ? formatTitleCase(caseData.category) : '',
      caseData.case_type ? formatTitleCase(caseData.case_type) : '',
    ].filter(Boolean).join(' · ') : '',
  );

  useEffect(() => {
    const controller = new AbortController();
    const fetchCase = async () => {
      setLoading(true);
      setCaseError(false);
      try {
        const res = await customFetch(API.CASES.DETAIL(caseId), { signal: controller.signal });
        if (!res.ok) throw new Error('Case unavailable');
        const data = await res.json();
        if (!controller.signal.aborted) setCaseData(data);
      } catch {
        if (!controller.signal.aborted) {
          setCaseData(null);
          setCaseError(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };
    if (caseId) void fetchCase();
    return () => controller.abort();
  }, [caseId, courtRefreshRevision]);

  if (loading) return (
    <div role="status" aria-label="Loading case" className="flex min-h-[45vh] items-center justify-center">
      <Loader2 className="size-7 animate-spin" style={{ color: accent }} />
    </div>
  );

  if (caseError || !caseData) return (
    <div className="text-center workspace-panel">
      <h2 className="font-semibold text-slate-900">Case unavailable</h2>
      <p className="mt-1 text-sm text-slate-600">The case could not be opened.</p>
      <Link href={casesListPath} className="mt-4 inline-block text-sm font-semibold underline" style={{ color: accent }}>Back to Cases</Link>
    </div>
  );

  const showCaseDetails = !focusedWorkspace || activeTab === 'Overview';
  const compactOverview = focusedWorkspace && showCaseDetails;
  const tabs = [
    { name: 'Overview', icon: Briefcase },
    { name: 'Hearings', icon: Calendar },
    { name: 'Documents', icon: FileText },
    { name: 'Drafting', icon: PenTool },
    { name: 'Billing', icon: CreditCard },
  ];

  const editCaseButton = (caseData.access === 'manage' || caseData.access === 'edit') && (<div className="flex flex-wrap items-center gap-2">
    {caseData.court_imported && caseData.cnr_number && importPortalAllowed(viewBase) && <ECourtsImportLauncher accent={accent} viewBase={viewBase} refreshTarget={{ id: caseId, cnr: caseData.cnr_number, onUpdated: () => setCourtRefreshRevision(value => value + 1) }} />}
    {caseData.court_imported && caseData.import_setup_complete && <button type="button" onClick={() => setShowDetailsModal(true)} className="rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold">Client &amp; team settings</button>}
    <button
      type="button"
      onClick={() => {
        if (caseData.court_imported && !caseData.import_setup_complete) setShowDetailsModal(true);
        else router.push(withCaseDirectory(`${casePath}/edit`, caseDirectory));
      }}
      className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
      style={{ backgroundColor: accent }}
    >
      <Edit2 aria-hidden="true" className="size-4" />
      Edit Case
    </button></div>
  );

  const caseInformation = showCaseDetails && (
    <dl className={focusedWorkspace
      ? 'mt-3 grid grid-cols-2 gap-x-4 gap-y-3 border-t border-gray-100 pt-3 @min-[40rem]/case-overview:grid-cols-4 @min-[74rem]/case-overview:grid-cols-8'
      : 'flex flex-wrap gap-6 text-center'}>
      <Field label="Advocate Ref No." value={caseData.advocate_ref_no || (caseData.court_imported ? null : caseData.case_number)} />
      <Field label="Unregistered (Diary)" value={caseData.unregistered_no} />
      <Field label="Registered Case No." value={caseData.filing_stage === 'registered' ? caseData.registered_case_no || caseData.registration_number : '—'} />
      <Field label="Client" value={caseData.client_name} />
      <Field label="Court" value={caseData.court_name} />
      <Field label="Status" value={<Badge variant={caseData.status}>{formatTitleCase(caseData.status)}</Badge>} />
      <Field label="Priority" value={<Badge variant={caseData.priority}>{formatTitleCase(caseData.priority)}</Badge>} />
      <Field label="Next Hearing" value={(
        <span className="inline-flex items-center gap-1.5" style={{ color: accent }}>
          <Calendar aria-hidden="true" className="size-4 shrink-0" />
          {formatNextHearing(caseData)}
        </span>
      )} />
    </dl>
  );

  return (
    <div
      ref={workspaceRef}
      data-case-overview={compactOverview ? '' : undefined}
      className={`flex w-full min-w-0 flex-col ${compactOverview ? 'pb-2' : focusedWorkspace ? 'pb-5' : 'pb-12'}`}
    >
      {/* Top actions on the shared case view */}
      {!focusedWorkspace && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center text-sm text-gray-500">
            <Link
              href={viewBase}
              className="text-slate-600 hover:text-blue-600 font-semibold transition-colors cursor-pointer"
            >
              Cases
            </Link>
            <ChevronRight className="w-4 h-4 mx-2 text-slate-400" />
            <span className="text-gray-900 font-bold">Case Detail</span>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            {role !== 'client' && isMissingRequiredDetails && (
              <button
                onClick={() => setShowDetailsModal(true)}
                className="px-4 py-2 bg-advocate-brand hover:bg-advocate-brand-hover text-white rounded-lg text-sm font-semibold flex items-center gap-2 shadow-xs transition-colors cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-amber-300" />
                <span>Add Details</span>
              </button>
            )}
            {editCaseButton}
          </div>
        </div>
      )}

      {/* Required Case Details Incomplete Alert Banner */}
      {showCaseDetails && role !== 'client' && isMissingRequiredDetails && (
        <div className={focusedWorkspace
          ? `${overviewCard} mb-3 flex flex-wrap items-center justify-between gap-3`
          : 'mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-purple-200/80 bg-gradient-to-r from-purple-50 via-white to-amber-50/40 p-4 shadow-2xs sm:flex-row sm:items-center sm:p-5'}>
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-advocate-brand text-white flex items-center justify-center shrink-0 shadow-xs">
              <Scale className="w-5 h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-bold text-slate-900">Required Case Details Pending</h4>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                  CRM Finalized Case
                </span>
              </div>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                This case was created from a CRM lead and is missing required court, filing, and registration details to be fully active.
              </p>
            </div>
          </div>
          <button
            onClick={() => setShowDetailsModal(true)}
            className="px-4 py-2.5 bg-advocate-brand hover:bg-advocate-brand-hover text-white text-xs font-semibold rounded-xl shadow-xs transition-all shrink-0 flex items-center justify-center gap-2 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>Add Details</span>
          </button>
        </div>
      )}

      {showCaseDetails && (
        <section
          aria-label="Case information"
          className={focusedWorkspace ? `${overviewCard} @container/case-overview mb-3` : 'mb-6 rounded-xl border border-gray-100 bg-white p-6 shadow-sm'}
        >
          <div className={focusedWorkspace
            ? 'flex items-start justify-between gap-3'
            : 'flex flex-col items-start justify-between gap-6 md:flex-row md:items-center'}>
            <div className={`flex min-w-0 ${focusedWorkspace ? 'items-start gap-2.5' : 'items-center gap-4'}`}>
              <div className={`grid shrink-0 place-items-center rounded-lg bg-purple-50 text-purple-700 ${focusedWorkspace ? 'size-9' : 'size-14 border border-purple-100'}`}>
                <Briefcase aria-hidden="true" className={focusedWorkspace ? 'size-5' : 'size-7'} />
              </div>
              <div className="min-w-0">
                <h1 className="break-words text-2xl font-bold capitalize leading-tight text-gray-900">{caseData.case_title}</h1>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <Badge variant={caseData.filing_stage === 'registered' ? 'registered' : caseData.filing_stage === 'checking' ? 'unregistered' : 'pending'}>
                    {caseData.filing_stage === 'registered' ? 'Court Registered' : caseData.filing_stage === 'checking' ? 'Checking by Court (Diary)' : 'When Filing (Temp Ref)'}
                  </Badge>
                  <Badge>{formatTitleCase(caseData.category)}</Badge>
                  <Badge>{formatTitleCase(caseData.case_type)}</Badge>
                </div>
              </div>
            </div>
            {focusedWorkspace ? editCaseButton : caseInformation}
          </div>
          {focusedWorkspace && caseInformation}

          {/* Tabs */}
          {!focusedWorkspace && <div className="flex overflow-x-auto mt-8 border-b border-gray-100 no-scrollbar">
            {tabs.map((tab) => (
              <button
                key={tab.name}
                onClick={() => setActiveTab(tab.name)}
                className={`flex items-center gap-2 px-4 py-3 text-sm font-medium whitespace-nowrap transition-colors border-b-2 ${activeTab === tab.name
                  ? 'text-gray-900'
                  : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                  }`}
                style={activeTab === tab.name ? { borderBottomColor: accent, color: accent } : {}}
              >
                <tab.icon className="w-4 h-4" />
                {tab.name}
              </button>
            ))}
          </div>}
        </section>
      )}

      {/* Tab Content Areas */}
      <div className={compactOverview ? '@container/case-overview w-full' : 'w-full'}>
        {activeTab === 'Overview' && (
          <><CaseOverviewDetails caseData={caseData} compact={focusedWorkspace} showRecordDetails={isSuperAdmin} onUpdateDetails={caseData.access === 'manage' || caseData.access === 'edit' ? () => setShowDetailsModal(true) : undefined} />
            {caseData.court_import_details && <CourtImportSourceDetails source={caseData.court_import_details} />}</>
        )}

        {/* --- OTHER TABS (Structural Mockups to match photos) --- */}
        {activeTab === 'Billing' && (
          focusedWorkspace ? (
            <CaseBillingPanel caseId={caseId} billingHref={isSuperAdmin ? '/super-admin/finance' : '/advocate/billing'} summary={[
              { label: 'Billing type', value: formatTitleCase(caseData.billing_type) },
              { label: 'Total fee', value: formatCurrency(caseData.total_fee) },
              { label: 'Hearing fee', value: formatCurrency(caseData.hearing_fee) },
              { label: 'Additional expenses', value: caseData.additional_expenses || '—' },
            ]} />
          ) : role === 'client' ? (
            <div className="p-8 md:p-14 text-center max-w-3xl mx-auto my-6 workspace-card">
              <div className="w-16 h-16 rounded-2xl bg-purple-50 text-purple-700 flex items-center justify-center mx-auto mb-5 border border-purple-100 shadow-inner">
                <CreditCard className="w-8 h-8" />
              </div>
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 mb-4 uppercase tracking-wider">
                <Clock className="w-3.5 h-3.5 text-amber-600" />
                Coming Soon
              </span>
              <h3 className="text-2xl font-bold text-gray-900 mb-3">
                Client Billing & Invoicing
              </h3>
              <p className="text-sm text-gray-600 leading-relaxed max-w-xl mx-auto mb-8">
                Online fee payments, invoice tracking, and downloadable tax receipts are coming soon to your client portal. All case billing milestones and retainers are currently managed directly by your legal counsel.
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-left border-t border-gray-100 pt-8">
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-100">
                  <div className="font-bold text-xs text-gray-900 mb-1">Instant Online Payments</div>
                  <div className="text-xs text-gray-500">Secure UPI, NetBanking, and Card payments directly through your client dashboard.</div>
                </div>
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-100">
                  <div className="font-bold text-xs text-gray-900 mb-1">Itemized Invoices</div>
                  <div className="text-xs text-gray-500">Transparent breakdowns of professional fees, court filing charges, and disbursements.</div>
                </div>
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-100">
                  <div className="font-bold text-xs text-gray-900 mb-1">Tax Receipts</div>
                  <div className="text-xs text-gray-500">Download official payment acknowledgment certificates and GST receipts anytime.</div>
                </div>
              </div>

              {caseData.advocate_name && (
                <div className="mt-8 pt-6 border-t border-gray-100 flex items-center justify-center gap-2 text-xs text-gray-500">
                  <span>Assigned Advocate:</span>
                  <span className="font-bold text-gray-900">{caseData.advocate_name}</span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row gap-6">
              <div className="flex-1 flex flex-col gap-6">
                <div className="workspace-panel">
                  <h3 className="text-lg font-bold text-gray-900 mb-4">Billing Summary</h3>
                  <p className="text-sm text-gray-500 mb-6">Overview of financial details and billing information for this case.</p>
                  <div className="flex flex-wrap gap-4">
                    {[
                      { label: 'Billing Type', val: formatTitleCase(caseData.billing_type), icon: Clock },
                      { label: 'Estimated Value', val: formatCurrency(caseData.estimated_value), icon: FileText },
                      { label: 'Total Fee', val: formatCurrency(caseData.total_fee), icon: CreditCard },
                      { label: 'Hearing Fee', val: formatCurrency(caseData.hearing_fee), icon: FileText },
                      { label: 'Additional Expenses', val: '₹ 0.00', icon: CreditCard },
                    ].map((item, i) => (
                      <div key={i} className="flex-1 min-w-[150px] p-4 bg-gray-50 rounded-lg border border-gray-100 flex items-center justify-between">
                        <div>
                          <span className="block text-xs text-gray-500 mb-1">{item.label}</span>
                          <span className="text-base font-bold text-gray-900">{item.val}</span>
                        </div>
                        <div className="w-8 h-8 rounded-full bg-purple-100 flex items-center justify-center text-purple-700">
                          <item.icon className="w-4 h-4" />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="workspace-panel">
                  <div className="flex justify-between items-center mb-6">
                    <div>
                      <h3 className="text-lg font-bold text-gray-900">Invoices & Payments</h3>
                      <p className="text-sm text-gray-500">Track invoices, payments and outstanding amounts.</p>
                    </div>
                    <button className="px-4 py-2 bg-[#311042] advocate:bg-advocate-brand text-white rounded-lg text-sm font-medium flex items-center gap-2">
                      <Plus className="w-4 h-4" /> Create Invoice
                    </button>
                  </div>
                  {/* Mock Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-gray-50 text-gray-600 font-medium border-b border-gray-200">
                        <tr>
                          <th className="px-4 py-3">Invoice No.</th>
                          <th className="px-4 py-3">Date</th>
                          <th className="px-4 py-3">Description</th>
                          <th className="px-4 py-3">Amount</th>
                          <th className="px-4 py-3">Paid</th>
                          <th className="px-4 py-3">Due</th>
                          <th className="px-4 py-3">Status</th>
                          <th className="px-4 py-3 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {[1, 2, 3].map((i) => (
                          <tr key={i} className="hover:bg-gray-50">
                            <td className="px-4 py-3 font-medium">INV-000{i}</td>
                            <td className="px-4 py-3 text-gray-500">28 Apr 2026</td>
                            <td className="px-4 py-3 text-gray-500">Initial Case Filing...</td>
                            <td className="px-4 py-3">₹ 2,000.00</td>
                            <td className="px-4 py-3">₹ 2,000.00</td>
                            <td className="px-4 py-3">₹ 0.00</td>
                            <td className="px-4 py-3"><Badge variant={i === 2 ? 'pending' : 'completed'}>{i === 2 ? 'Partial' : 'Paid'}</Badge></td>
                            <td className="px-4 py-3 text-right flex justify-end gap-2 text-gray-400">
                              <Eye className="w-4 h-4 cursor-pointer hover:text-gray-900" />
                              <Download className="w-4 h-4 cursor-pointer hover:text-gray-900" />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="w-full lg:w-[320px] flex flex-col gap-6">
                <div className="workspace-panel">
                  <h4 className="font-semibold text-gray-900 mb-4">Balance Overview</h4>
                  <div className="space-y-3 text-sm">
                    <div className="flex justify-between"><span className="text-gray-500">Total Billed</span><span className="font-medium text-gray-900">₹ 7,500.00</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">Total Paid</span><span className="font-medium text-green-600">₹ 3,950.00</span></div>
                    <div className="flex justify-between"><span className="text-gray-500">Outstanding</span><span className="font-medium text-orange-600">₹ 3,550.00</span></div>
                    <div className="flex justify-between border-t pt-2"><span className="text-gray-500">Overdue</span><span className="font-medium text-red-600">₹ 750.00</span></div>
                  </div>
                </div>
                <div className="bg-purple-50/50 p-5 rounded-xl border border-purple-100 text-sm">
                  <h4 className="font-semibold text-gray-900 mb-2">Need Help?</h4>
                  <p className="text-gray-500 mb-3">For any billing related queries.</p>
                  <a href="#" className="text-purple-700 font-medium hover:underline flex items-center gap-1">Contact Support <ChevronRight className="w-3 h-3" /></a>
                </div>
              </div>
            </div>
          )
        )}

        {activeTab === 'Documents' && (
          <div className="workspace-stack">
            <nav
              aria-label="Case documents"
              className={focusedWorkspace ? 'workspace-card sticky top-0 z-40' : 'border-b border-gray-100'}
            >
              {focusedWorkspace && (
                <div className="flex h-12 items-center px-3 lg:hidden">
                  <select
                    aria-label="Document section"
                    value={docSubTab}
                    onChange={event => selectDocumentSection(event.target.value as DocumentSection)}
                    className="w-full rounded-md bg-white px-2 py-1.5 text-sm font-semibold text-slate-900 focus-visible:outline-[#311042] advocate:focus-visible:outline-advocate-brand"
                  >
                    {documentSections.map(section => <option key={section} value={section}>{TAB_DESCRIPTIONS[section].title}</option>)}
                  </select>
                </div>
              )}
              <div className={`items-stretch overflow-x-auto px-2 ${focusedWorkspace ? 'hidden h-12 lg:flex' : 'flex'}`}>
                {documentSections.map(section => {
                  const Icon = documentIcons[section];
                  const title = TAB_DESCRIPTIONS[section].title;
                  const selected = section === docSubTab;
                  return (
                    <div key={section} className="flex shrink-0 items-stretch">
                      <button
                        type="button"
                        aria-current={selected ? 'page' : undefined}
                        onClick={() => { if (!selected) selectDocumentSection(section); }}
                        className={`flex items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium transition-colors ${selected
                          ? 'font-semibold' : 'border-transparent text-slate-600 hover:bg-slate-50 hover:text-slate-900'}`}
                        style={selected ? { borderBottomColor: accent, color: accent } : undefined}
                      >
                        <Icon className="size-4 shrink-0" />
                        {title}
                      </button>
                      {!focusedWorkspace && (
                        <button
                          type="button"
                          aria-label={`${title} information`}
                          onClick={event => handleShowTabInfo(section, event)}
                          onMouseEnter={event => handleShowTabInfo(section, event)}
                          onMouseLeave={handleHideTabInfo}
                          className="self-center rounded p-1 text-gray-500 hover:bg-gray-100"
                        >
                          <Info className="size-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </nav>

            {/* Tab Info Tooltip Popup */}
            {tabInfoTooltip && (
              <div
                className="fixed z-[99999] transition-all duration-150 shadow-xl rounded-xl p-3.5 bg-white/95 backdrop-blur-md text-gray-800 border border-purple-100 shadow-purple-900/10 pointer-events-auto"
                style={{
                  top: `${tabInfoTooltip.y}px`,
                  left: `${tabInfoTooltip.x}px`,
                  width: '330px',
                  maxWidth: 'calc(100vw - 32px)',
                }}
                onMouseEnter={() => {
                  if (hideTabInfoTimeoutRef.current) {
                    clearTimeout(hideTabInfoTimeoutRef.current);
                    hideTabInfoTimeoutRef.current = null;
                  }
                }}
                onMouseLeave={handleHideTabInfo}
              >
                <div className="flex items-start gap-2.5">
                  <div className="p-1 rounded-md bg-purple-50 text-purple-700 border border-purple-100 mt-0.5 shrink-0">
                    <Info className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-semibold text-sm text-gray-900 mb-1 flex items-center justify-between">
                      <span>{tabInfoTooltip.title}</span>
                      <span className="text-[10px] font-medium tracking-wide px-1.5 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200/60">
                        Guide
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 leading-relaxed font-normal">
                      {tabInfoTooltip.desc}
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* Toggle View Content */}
            {docSubTab === 'case' ? (
              <div className="workspace-panel">
                {!focusedWorkspace && (
                  <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-purple-700" />
                    Case Filing Pack
                  </h3>
                )}
                <DocumentManager
                  key="all-docs-manager"
                  accent={accent}
                  caseId={caseId}
                  clientId={caseData.client || caseData.client_id}
                  viewBase={viewBase.replace('/cases', '/documents')}
                  caseDirectory={caseDirectory}
                  role={role}
                  readOnly={caseData.access !== "manage" && caseData.access !== "edit"}
                  showUpload={caseData.access === 'manage' || caseData.access === 'edit'}
                  section="all"
                />
              </div>
            ) : docSubTab === 'other' && role !== 'client' ? (
              <div className="workspace-panel">
                {!focusedWorkspace && (
                  <h3 className="text-lg font-bold text-gray-900 mb-4 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-purple-700" />
                    Supporting Files
                  </h3>
                )}
                <DocumentManager
                  key="other-docs-manager"
                  accent={accent}
                  caseId={caseId}
                  clientId={caseData.client || caseData.client_id}
                  viewBase={viewBase.replace('/cases', '/documents')}
                  caseDirectory={caseDirectory}
                  role={role}
                  readOnly={caseData.access !== "manage" && caseData.access !== "edit"}
                  showUpload={caseData.access === "manage" || caseData.access === "edit"}
                  section="other"
                />
              </div>
            ) : docSubTab === 'court_forms' && role !== 'client' ? (
              <div className="workspace-panel">
                <PDFCourtFormEditor
                  key={focusedWorkspace ? caseId : activeFormId ? `form-${activeFormId}` : 'court-forms-list'}
                  caseId={caseId}
                  clientId={caseData.client || caseData.client_id}
                  role={caseData.access === "manage" || caseData.access === "edit" ? role : "viewer"}
                  accent={accent}
                  initialFormId={activeFormId}
                  newBlank={activeFormId ? false : newBlank}
                />
              </div>
            ) : docSubTab === 'personalized_templates' && role !== 'client' ? (
              <div className="workspace-panel">
                <PersonalizedTemplatesManager
                  caseId={caseId}
                  clientId={caseData.client || caseData.client_id}
                  caseData={caseData}
                  role={caseData.access === "manage" || caseData.access === "edit" ? role : "viewer"}
                  accent={accent}
                />
              </div>
            ) : (
              <div className="workspace-panel">
                <DocumentVerificationSystem
                  caseId={caseId}
                  clientId={caseData.client || caseData.client_id}
                  role={caseData.access === "manage" || caseData.access === "edit" ? role : "viewer"}
                  accent={accent}
                  viewBase={viewBase.replace('/cases', '/documents')}
                />
              </div>
            )}
          </div>
        )}

        {(activeTab === 'Drafting' || (focusedWorkspace && openedDrafting)) && (
          <div hidden={activeTab !== 'Drafting'} className="workspace-stack">
            {isSuperAdmin && caseData.drafts?.length > 0 && (
              <details className="workspace-panel">
                <summary className="cursor-pointer text-sm font-semibold text-gray-900">Case Drafts</summary>
                <ul className="mt-2 divide-y divide-gray-100 text-sm">
                  {caseData.drafts.map(draft => (
                    <li key={draft.id} className="break-words py-2">{draft.title || draft.id}</li>
                  ))}
                </ul>
              </details>
            )}
            <div className="rounded-xl bg-white shadow-sm">
              {sharedDraftId && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(sharedDraftId) ? (
                <SharedCaseDraft
                  caseId={caseId}
                  reviewId={sharedDraftId}
                  libraryHref={withCaseDirectory(caseWorkspaceHref(casePath, 'Drafting'), caseDirectory)}
                />
              ) : (
                <DocuMindIntegration
                  caseId={caseId}
                  fillWorkspace={focusedWorkspace}
                  openSharedInCase={true}
                  caseAccess={caseData.access}
                />
              )}
            </div>
          </div>
        )}

        {activeTab === 'Hearings' && (
          <section className="workspace-card">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 p-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">Hearings</h2>
                <p className="mt-1 text-sm text-slate-600">
                  {caseData.next_hearing_date || upcomingCourtDate(caseData) ? `Next hearing · ${formatNextHearing(caseData)}` : 'No upcoming hearing scheduled'}
                </p>
              </div>
              <Link
                href={viewBase.replace(/\/cases$/, '/calendar')}
                className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <Calendar className="size-4" /> Open Calendar
              </Link>
            </div>
            {(caseData.hearings ?? []).length ? (
              <ul className="divide-y divide-gray-100">
                {[...caseData.hearings].sort((a, b) => b.hearing_date.localeCompare(a.hearing_date)).map(hearing => (
                  <li key={hearing.id} className="flex flex-wrap items-start justify-between gap-3 p-5 text-sm">
                    <div className="min-w-0 space-y-1 break-words">
                      <p className="font-semibold text-slate-900">{formatDate(hearing.hearing_date)}</p>
                      {hearing.purpose && <p className="text-slate-700">{hearing.purpose}</p>}
                      {hearing.judge_remarks && <p className="whitespace-pre-wrap text-slate-600">{hearing.judge_remarks}</p>}
                      {hearing.notes && hearing.notes !== hearing.judge_remarks && <p className="whitespace-pre-wrap text-slate-600">{hearing.notes}</p>}
                      {hearing.order_passed && <p className="whitespace-pre-wrap text-slate-600">Order · {hearing.order_passed}</p>}
                    </div>
                    <Badge variant={hearing.status === 'completed' ? 'completed' : 'default'}>{formatTitleCase(hearing.status)}</Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="p-5 text-sm text-slate-600">No hearing records for this case yet.</p>
            )}
          </section>
        )}
      </div>

      {/* ─── REQUIRED CASE DETAILS PROMPT MODAL ─── */}
      {showDetailsModal && caseData?.court_imported && <ImportedCaseEditDialog caseData={caseData}
        onClose={() => setShowDetailsModal(false)} onSaved={updated => {
          setCaseData(updated); setShowDetailsModal(false); toast.success('Case details saved successfully!');
        }} />}
      {showDetailsModal && caseData && !caseData.court_imported && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs overflow-y-auto">
          <div role="dialog" aria-modal="true" aria-labelledby="case-details-title" className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-[1120px] w-full my-4 overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
            {/* Modal Header */}
            <div className="p-6 border-b border-slate-100 bg-linear-to-r from-purple-50/70 via-white to-amber-50/40 flex items-start justify-between">
              <div className="flex items-start gap-3.5">

                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 id="case-details-title" className="text-lg font-bold text-slate-900">Please Fill Up Required Case Details</h3>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-purple-100 text-advocate-brand">
                      Finalized Case File
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                    This case was finalized from a CRM lead. Enter the required court, registration, and filing particulars to make this a fully active matter record.
                  </p>
                  <p className="mt-2 text-sm text-slate-600"><span className="font-semibold text-red-600">*</span> Required fields. Other details can be added later.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleSkip}
                className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                title="Skip for now"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Error Banner */}
            {(detailsError || hasDetailsRequiredErrors) && (
              <div role="alert" className="mx-6 mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-red-500" />
                <span>{hasDetailsRequiredErrors ? "Please fill in the required fields highlighted below before saving." : detailsError}</span>
              </div>
            )}

            {/* Modal Scrollable Form Body */}
            <form id="case-details-form" noValidate onSubmit={handleSaveDetails} className="grid grid-cols-1 items-start gap-5 p-4 sm:p-6 lg:grid-cols-2 overflow-y-auto flex-1 min-h-0">
              {/* Section 1: Court Information */}
              <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Building2 className="w-4 h-4 text-advocate-brand" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Court & Jurisdiction Details
                  </h4>
                </div>

                <div>
                  <label htmlFor="case-required-court_name" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Court Name <span className="text-red-600" aria-hidden="true">*</span>
                  </label>
                  <input
                    id="case-required-court_name"
                    aria-invalid={Boolean(detailsRequiredErrors.court_name)}
                    aria-describedby={detailsRequiredErrors.court_name ? "case-required-court_name-error" : undefined}
                    type="text"
                    required={!caseData.court_imported}
                    value={detailsForm.court_name}
                    onChange={(e) => setDetailsForm({ ...detailsForm, court_name: e.target.value })}
                    placeholder="e.g. High Court of Orissa, Cuttack or District & Sessions Court"
                    className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                  />
                    {detailsRequiredErrors.court_name && <p id="case-required-court_name-error" className="mt-1.5 text-sm text-red-600">{detailsRequiredErrors.court_name}</p>}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Court Room / Bench No
                    </label>
                    <input
                      type="text"
                      value={detailsForm.court_no}
                      onChange={(e) => setDetailsForm({ ...detailsForm, court_no: e.target.value })}
                      placeholder="e.g. Court Room 4 / Bench 2"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Presiding Judge Name
                    </label>
                    <input
                      type="text"
                      value={detailsForm.judge_name}
                      onChange={(e) => setDetailsForm({ ...detailsForm, judge_name: e.target.value })}
                      placeholder="e.g. Hon'ble Justice S.K. Sahoo"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      District
                    </label>
                    <input
                      type="text"
                      value={detailsForm.district}
                      onChange={(e) => setDetailsForm({ ...detailsForm, district: e.target.value })}
                      placeholder="e.g. Cuttack, Khordha"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      State / UT
                    </label>
                    <select
                      value={detailsForm.state}
                      onChange={(e) => setDetailsForm({ ...detailsForm, state: e.target.value })}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10 bg-white cursor-pointer"
                    >
                      <option value="">Select State / UT</option>
                      {STATE_OPTIONS.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 2: Case & Filing Identity */}
              <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5 lg:col-start-2 lg:row-start-1 lg:row-span-2">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Hash className="w-4 h-4 text-advocate-brand" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Filing & Case Identity
                  </h4>
                </div>

                <div id="case-required-case_type" tabIndex={-1}>
                  <CaseTypeSelect
                    label="Case Type"
                    error={detailsRequiredErrors.case_type}
                    required={!caseData.court_imported}
                    value={detailsForm.case_type}
                    onChange={(val) => setDetailsForm({ ...detailsForm, case_type: val })}
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                    Case Lifecycle & Registration Stage
                  </label>
                  <div className="grid grid-cols-3 gap-2 bg-slate-100 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => setDetailsForm({ ...detailsForm, filing_stage: 'filing', is_registered: false })}
                      className={`py-2 px-1 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${detailsForm.filing_stage === 'filing'
                        ? 'bg-[#0e2340] advocate:bg-advocate-brand text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      1. When Filing
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const cType = (detailsForm.case_type || 'Case').trim();
                        const cNo = (detailsForm.case_no || detailsForm.advocate_ref_no || detailsForm.case_number || '101').trim();
                        const cYear = (detailsForm.case_year || new Date().getFullYear()).toString().trim();
                        setDetailsForm({
                          ...detailsForm,
                          filing_stage: 'checking',
                          is_registered: false,
                          unregistered_no: detailsForm.unregistered_no || (caseData.court_imported ? '' : `D_${cType}_${cNo}_${cYear}`),
                        });
                      }}
                      className={`py-2 px-1 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${detailsForm.filing_stage === 'checking'
                        ? 'bg-amber-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      2. Checking (Diary)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDetailsForm({
                          ...detailsForm,
                          filing_stage: 'registered',
                          is_registered: true,
                        });
                      }}
                      className={`py-2 px-1 rounded-lg text-xs font-bold transition-all cursor-pointer text-center ${detailsForm.filing_stage === 'registered'
                        ? 'bg-emerald-700 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                        }`}
                    >
                      3. Registered
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Advocate Ref No. (Temp No)
                    </label>
                    <input
                      type="text"
                      value={detailsForm.advocate_ref_no || (caseData.court_imported ? '' : detailsForm.case_number)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDetailsForm({ ...detailsForm, advocate_ref_no: val, case_number: caseData.court_imported ? detailsForm.case_number : val });
                      }}
                      placeholder="e.g. ADV/2026/832"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Case Year
                    </label>
                    <input
                      type="text"
                      value={detailsForm.case_year}
                      onChange={(e) => setDetailsForm({ ...detailsForm, case_year: e.target.value })}
                      placeholder="e.g. 2026"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex min-h-10 flex-wrap items-center justify-between gap-1.5 mb-1.5">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Unregistered No. (Diary No.)
                      </label>
                      <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                        Format: D_case type_case no_year
                      </span>
                    </div>
                    <input
                      type="text"
                      value={detailsForm.unregistered_no}
                      onChange={(e) => setDetailsForm({ ...detailsForm, unregistered_no: e.target.value })}
                      placeholder={detailsForm.case_type ? `e.g. D_${detailsForm.case_type}_${detailsForm.advocate_ref_no || detailsForm.case_number || '2023'}_${detailsForm.case_year || '2026'}` : "e.g. D_CMP_2023_2026"}
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <div className="flex min-h-10 flex-wrap items-center justify-between gap-1.5 mb-1.5">
                      <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                        Registered Case No.
                      </label>
                      <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                        Provided by Court
                      </span>
                    </div>
                    <input
                      type="text"
                      value={detailsForm.registered_case_no}
                      onChange={(e) => setDetailsForm({ ...detailsForm, registered_case_no: e.target.value })}
                      placeholder="Provided by court (e.g. WP(C) No. 832 of 2026)"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      CNR Number (Optional)
                    </label>
                    <input
                      type="text"
                      maxLength={16}
                      value={detailsForm.cnr_number}
                      onChange={(e) => setDetailsForm({ ...detailsForm, cnr_number: e.target.value.toUpperCase() })}
                      placeholder="16-character CNR"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 uppercase outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label htmlFor="case-required-filing_date" className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Filing Date <span className="text-red-600" aria-hidden="true">*</span>
                    </label>
                    <input
                      id="case-required-filing_date"
                      aria-invalid={Boolean(detailsRequiredErrors.filing_date)}
                      aria-describedby={detailsRequiredErrors.filing_date ? "case-required-filing_date-error" : undefined}
                      type="date"
                      required={!caseData.court_imported}
                      value={detailsForm.filing_date}
                      onChange={(e) => setDetailsForm({ ...detailsForm, filing_date: e.target.value })}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10 bg-white"
                    />
                      {detailsRequiredErrors.filing_date && <p id="case-required-filing_date-error" className="mt-1.5 text-sm text-red-600">{detailsRequiredErrors.filing_date}</p>}
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Next Hearing Date
                    </label>
                    <input
                      type="date"
                      value={detailsForm.next_hearing_date}
                      onChange={(e) => setDetailsForm({ ...detailsForm, next_hearing_date: e.target.value })}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10 bg-white"
                    />
                  </div>
                </div>
              </div>

              {/* Section 3: Parties & Representation */}
              <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5 lg:col-start-1">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <Users className="w-4 h-4 text-advocate-brand" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Parties & Opposing Details
                  </h4>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Petitioner / Complainant
                    </label>
                    <input
                      type="text"
                      value={detailsForm.petitioner_name}
                      onChange={(e) => setDetailsForm({ ...detailsForm, petitioner_name: e.target.value })}
                      placeholder="e.g. Client name"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Respondent / Opposing Party
                    </label>
                    <input
                      type="text"
                      value={detailsForm.respondent_name}
                      onChange={(e) => setDetailsForm({ ...detailsForm, respondent_name: e.target.value })}
                      placeholder="e.g. Opposite party name"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Opposing Counsel
                    </label>
                    <input
                      type="text"
                      value={detailsForm.opposing_counsel}
                      onChange={(e) => setDetailsForm({ ...detailsForm, opposing_counsel: e.target.value })}
                      placeholder="e.g. Adv. R.K. Mohanty"
                      className="w-full h-11 px-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-1.5">
                      Representing Client As
                    </label>
                    <select
                      value={detailsForm.representing}
                      onChange={(e) => setDetailsForm({ ...detailsForm, representing: e.target.value })}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10 bg-white cursor-pointer"
                    >
                      {caseData.court_imported && <option value="">Assign later</option>}
                      <option value="petitioner">Petitioner / Complainant</option>
                      <option value="respondent">Respondent / Accused</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Section 4: Matter Description */}
              <div className="min-w-0 space-y-4 rounded-xl border border-slate-200 p-4 sm:p-5 lg:col-span-2">
                <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
                  <FileText className="w-4 h-4 text-advocate-brand" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                    Brief Case Description
                  </h4>
                </div>
                <div>
                  <textarea
                    rows={3}
                    value={detailsForm.description}
                    onChange={(e) => setDetailsForm({ ...detailsForm, description: e.target.value })}
                    placeholder="Brief background of the dispute, prayer, relief sought, or matter notes..."
                    className="w-full p-4 rounded-xl border border-slate-200 text-sm font-medium text-slate-900 outline-none aria-[invalid=true]:border-red-500 aria-[invalid=true]:bg-red-50 focus:border-advocate-brand focus:ring-2 focus:ring-advocate-brand/10 resize-none"
                  />
                </div>
              </div>
            </form>

            {/* Modal Footer */}
            <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleSkip}
                className="px-4 py-2.5 text-xs font-semibold text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 rounded-xl transition-colors cursor-pointer"
              >
                Skip for now
              </button>

              <button
                type="submit"
                form="case-details-form"
                disabled={savingDetails}
                className="px-5 py-2.5 bg-advocate-brand hover:bg-advocate-brand-hover text-white text-xs font-semibold rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {savingDetails ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Saving Details...</span>
                  </>
                ) : (
                  <>
                    <Save className="w-4 h-4" />
                    <span>Save & Continue</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
