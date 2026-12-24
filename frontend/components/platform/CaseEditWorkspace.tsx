'use client';

import { useState, useEffect, useRef } from 'react';
import { useRouter, useParams, useSearchParams } from 'next/navigation';
import {
  Briefcase, Save, X, Loader2, AlertCircle,
  ChevronRight, Calendar, Hash, Scale,
  Building2, Users, CreditCard, FileText,
  User, CheckCircle2, Info, Trash2, AlertTriangle
} from 'lucide-react';
import { toast } from 'react-hot-toast';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { caseRegisterHref, getCaseDirectory, withCaseDirectory } from '@/lib/caseWorkspace';
import { useTopbarTitle } from './TopbarContext';
import CaseTypeSelect from './CaseTypeSelect';
import ImportedCaseEditDialog from './ImportedCaseEditDialog';

// --- Types ---
interface Option { value: string; label: string }

const STATE_OPTIONS = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

// --- Helpers ---
async function fetchDropdownOptions() {
  const [clientsRes, advocatesRes, paralegalsRes, branchesRes] = await Promise.all([
    customFetch(`${API.USERS.LIST}?user_type=client`),
    customFetch(`${API.USERS.LIST}?user_type=advocate`),
    customFetch(`${API.USERS.LIST}?user_type=paralegal`),
    customFetch(API.FIRMS.BRANCHES.LIST),
  ]);
  const [clientsData, advocatesData, paralegalsData, branchesData] = await Promise.all([
    clientsRes.json(), advocatesRes.json(), paralegalsRes.json(), branchesRes.json(),
  ]);

  const optionLabel = (item: any): string => {
    const fullName = item.full_name || item.get_full_name;
    const firstLast = [item.first_name, item.last_name].filter(Boolean).join(' ').trim();
    return fullName || firstLast || item.username || item.branch_name || item.name || item.id || item.uuid || 'Unknown';
  };

  const format = (list: any): Option[] =>
    (list.results || list).map((item: any) => ({
      value: item.id || item.uuid,
      label: optionLabel(item),
    }));

  return {
    clients: format(clientsData),
    advocates: format(advocatesData),
    paralegals: format(paralegalsData),
    branches: format(branchesData),
  };
}

const Input = ({ label, required, ...props }: any) => (
  <div className="flex flex-col gap-1.5 w-full">
    <label className="text-xs font-semibold text-gray-700 flex items-center gap-1">
      {label} {required && <span className="text-red-500 font-bold">*</span>}
    </label>
    <input
      {...props}
      aria-label={label}
      className="h-11 w-full rounded-xl border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900 outline-none transition-all focus:border-[#311042] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-purple-50 placeholder:text-gray-400"
    />
  </div>
);

const Select = ({ label, required, options, ...props }: any) => (
  <div className="flex flex-col gap-1.5 w-full">
    <label className="text-xs font-semibold text-gray-700 flex items-center gap-1">
      {label} {required && <span className="text-red-500 font-bold">*</span>}
    </label>
    <select
      {...props}
      aria-label={label}
      className="h-11 w-full appearance-none rounded-xl border border-gray-200 bg-white px-4 text-sm font-medium text-gray-900 outline-none transition-all focus:border-[#311042] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-purple-50"
    >
      <option value="">{props.disabled ? 'Not assigned' : `Select ${label}`}</option>
      {options.map((o: any) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  </div>
);

const TextArea = ({ label, ...props }: any) => (
  <div className="flex flex-col gap-1.5 w-full">
    <label className="text-xs font-semibold text-gray-700">{label}</label>
    <textarea
      {...props}
      aria-label={label}
      rows={3}
      className="w-full rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm font-medium text-gray-900 outline-none transition-all focus:border-[#311042] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-purple-50 resize-none placeholder:text-gray-400"
    />
  </div>
);

const SectionCard = ({
  title,
  subtitle,
  icon: Icon,
  badge,
  children,
  className = ""
}: {
  title: string;
  subtitle?: string;
  icon: any;
  badge?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) => (
  <div className={`bg-white p-6 md:p-8 rounded-2xl border border-gray-100 shadow-xs hover:border-gray-200 transition-all ${className}`}>
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6 pb-4 border-b border-gray-100">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-purple-50 flex items-center justify-center text-[#311042] advocate:text-advocate-brand border border-purple-100/60 shadow-2xs shrink-0">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-gray-900 tracking-tight">{title}</h3>
          {subtitle && <p className="text-xs text-gray-500 font-normal mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {badge && <div className="shrink-0">{badge}</div>}
    </div>
    {children}
  </div>
);

function importedChoices(data: any) {
  const row = (id: string | null, label: string) => id ? [{ value: id, label: label || 'Current assignment' }] : [];
  return { clients: row(data.client, data.client_name), advocates: row(data.assigned_advocate, data.advocate_name),
    paralegals: row(data.assigned_paralegal, data.paralegal_name), branches: row(data.branch, data.branch_name) };
}

// --- Main Component ---
export function CaseEditWorkspace({ viewBase }: { viewBase: string }) {
  const router = useRouter();
  const params = useParams();
  const caseId = params?.caseId as string;
  const directory = getCaseDirectory(useSearchParams());
  const caseHref = withCaseDirectory(`${viewBase}/${caseId}`, directory);
  const registerHref = caseRegisterHref(viewBase, directory);

  const [form, setForm] = useState<any>(null);
  const original = useRef<Record<string, unknown>>({});
  const [record, setRecord] = useState<any>(null);
  const [showImportSettings, setShowImportSettings] = useState(false);
  const [options, setOptions] = useState<any>({ clients: [], advocates: [], paralegals: [], branches: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteSuccess, setDeleteSuccess] = useState(false);

  useTopbarTitle('Edit Case', 'Update matter details');

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const caseRes = await customFetch(API.CASES.DETAIL(caseId));
        const data = await caseRes.json();
        if (!caseRes.ok) throw new Error(data.detail || 'Failed to fetch case.');
        if (!['manage', 'edit'].includes(data.access)) throw new Error('You need edit access to change this case.');
        setRecord(data);
        const opts = data.court_imported ? importedChoices(data) : await fetchDropdownOptions();

        const isUnreg = data.is_registered === false;
        const initialStage = data.filing_stage || (data.is_registered ? 'registered' : data.unregistered_no ? 'checking' : 'filing');
        const initial = {
          court_imported: Boolean(data.court_imported),
          case_title: data.case_title ?? '',
          case_number: data.case_number ?? '',
          advocate_ref_no: data.advocate_ref_no ?? (data.court_imported ? '' : data.case_number) ?? '',
          unregistered_no: data.unregistered_no ?? '',
          registered_case_no: data.registered_case_no ?? (data.is_registered ? data.registration_number : '') ?? '',
          case_no: data.case_no ?? '',
          case_year: data.case_year ?? (data.court_imported ? '' : data.filing_date ? data.filing_date.substring(0, 4) : '2026'),
          filing_stage: initialStage,
          is_registered: !isUnreg,
          registration_number: data.registration_number ?? '',
          case_type: data.case_type ?? '',
          description: data.description ?? '',
          case_summary: data.case_summary ?? '',
          category: data.category ?? 'pre_litigation',
          status: data.status ?? 'open',
          priority: data.priority ?? 'medium',
          stage: data.stage ?? 'case_filing',
          client: data.client ?? '',
          assigned_advocate: data.assigned_advocate ?? '',
          assigned_paralegal: data.assigned_paralegal ?? '',
          branch: data.branch ?? '',
          billing_type: data.billing_type ?? 'hourly',
          estimated_value: data.estimated_value ?? '',
          total_fee: data.total_fee ?? '',
          hearing_fee: data.hearing_fee ?? '',
          additional_expenses: data.additional_expenses ?? '',
          payment_terms: data.payment_terms ?? '',
          loe_notes: data.loe_notes ?? '',
          petitioner_name: data.petitioner_name ?? '',
          respondent_name: data.respondent_name ?? '',
          opposing_counsel: data.opposing_counsel ?? '',
          court_name: data.court_name ?? '',
          court_no: data.court_no ?? '',
          judge_name: data.judge_name ?? '',
          district: data.district ?? '',
          state: data.state ?? '',
          representing: data.representing ?? '',
          cnr_number: data.cnr_number ?? '',
          filing_date: data.filing_date?.split('T')[0] ?? '',
          next_hearing_date: data.court_imported && data.next_hearing_date ? (() => { const value = new Date(data.next_hearing_date); return new Date(value.getTime() - value.getTimezoneOffset() * 60000).toISOString().slice(0, 16); })() : data.next_hearing_date?.split('T')[0] ?? '',
          solo_advocate: data.solo_advocate ?? '',
        };
        original.current = initial;
        setForm(initial);
        setOptions(opts);
      } catch (err: any) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    };
    if (caseId) load();
  }, [caseId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);

    try {
      const payload: any = { ...form };
      payload.advocate_ref_no = form.court_imported ? form.advocate_ref_no || null : form.advocate_ref_no || form.case_number;
      payload.case_number = form.court_imported ? form.case_number : form.advocate_ref_no || form.case_number;
      payload.is_registered = form.filing_stage === 'registered';
      if (form.court_imported) {
        payload.registration_number = form.registration_number || null;
      } else if (form.filing_stage === 'registered') {
        payload.registration_number = form.registered_case_no || '';
      } else if (form.filing_stage === 'checking') {
        payload.registration_number = form.unregistered_no || '';
      } else {
        payload.registration_number = '';
      }

      // Clean up empty strings for nullable backend fields
      Object.keys(payload).forEach(key => {
        if (payload[key] === '' && key !== 'description' && key !== 'case_number' && key !== 'filing_stage') {
          payload[key] = null;
        }
      });
      payload.description = payload.description || '';
      if (form.court_imported) {
        // Keep untouched imported values and date-only source fields intact.
        // Assignments are changed through the scoped representation dialog.
        const managed = new Set(['court_imported', 'client', 'assigned_advocate', 'assigned_paralegal', 'branch', 'representing', 'solo_advocate']);
        for (const key of Object.keys(payload)) {
          const changed = key === 'is_registered' ? form.filing_stage !== original.current.filing_stage : form[key] !== original.current[key];
          if (managed.has(key) || !changed) delete payload[key];
        }
      }


      const res = await customFetch(API.CASES.DETAIL(caseId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || Object.entries(data).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${Array.isArray(value) ? value.join(' ') : String(value)}`).join(' · ') || 'Failed to update case.');

      if (form.category === 'pre_litigation' && data.category === 'court_case') {
        toast.success('Matter moved to Court Cases');
      }
      router.push(caseHref);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteCase = async () => {
    setDeleting(true);
    setError(null);
    try {
      const res = await customFetch(API.CASES.DETAIL(caseId), {
        method: 'DELETE',
      });

      if (!res.ok) {
        let errMessage = 'Failed to delete case.';
        try {
          const data = await res.json();
          if (data?.detail) errMessage = data.detail;
        } catch { }
        throw new Error(errMessage);
      }

      setDeleteSuccess(true);
      toast.success('Case deleted successfully');

      // Auto redirect to cases list after confirmation dialog
      setTimeout(() => {
        router.push(registerHref);
      }, 1500);
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete case.');
      setError(err.message || 'Failed to delete case.');
      setDeleting(false);
    }
  };

  if (loading) return (
    <div className="flex items-center justify-center min-h-[60vh]">
      <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-800"></div>
    </div>
  );

  const importSettings = showImportSettings && record && <ImportedCaseEditDialog caseData={{ ...record, description: form?.description ?? record.description, priority: form?.priority ?? record.priority, advocate_ref_no: form?.advocate_ref_no ?? record.advocate_ref_no }}
    onClose={() => setShowImportSettings(false)} onSaved={updated => {
      setRecord(updated); setOptions(importedChoices(updated));
      const settings = { client: updated.client || '', representing: updated.representing || '',
        assigned_advocate: updated.assigned_advocate || '', assigned_paralegal: updated.assigned_paralegal || '',
        branch: updated.branch || '', opposing_counsel: updated.opposing_counsel || '',
        advocate_ref_no: updated.advocate_ref_no || '', priority: updated.priority || '', description: updated.description || '' };
      original.current = { ...original.current, ...settings };
      setForm((previous: any) => ({ ...previous, ...settings }));
      setShowImportSettings(false); toast.success('Case settings saved successfully!');
    }} />;
  if (!form) return <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-700">{error || 'This case is unavailable.'}</div>;
  if (record?.court_imported && !record.import_setup_complete) return <section className="rounded-xl border border-slate-200 bg-white p-6">
    <h1 className="font-semibold">Complete import settings</h1><p className="mt-2 text-sm text-slate-600">Confirm the represented party and client before editing full case details.</p>
    <button type="button" onClick={() => setShowImportSettings(true)} className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Complete import settings</button>{importSettings}
  </section>;

  return (
    <div className="w-full">
      {importSettings}
      {/* Breadcrumbs */}
      <div className="mb-3 flex flex-wrap items-center text-sm text-gray-500 advocate:workspace-text-inset">
        <span className="hover:text-gray-900 cursor-pointer" onClick={() => router.push(registerHref)}>Cases</span>
        <ChevronRight className="w-4 h-4 mx-2" />
        <span className="hover:text-gray-900 cursor-pointer" onClick={() => router.push(caseHref)}>Case Detail</span>
        <ChevronRight className="w-4 h-4 mx-2" />
        <span className="text-gray-900 font-medium">Edit Case</span>
      </div>

      <form onSubmit={handleSubmit} className="workspace-stack">

        {/* Header Section */}
        <div className="flex flex-wrap items-center justify-between gap-3 workspace-panel">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-purple-50 rounded-xl flex items-center justify-center text-purple-700">
              <Briefcase className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-gray-900">Edit Case</h1>
              <p className="text-sm text-gray-500">Update case information and details.</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setDeleteSuccess(false);
                setShowDeleteModal(true);
              }}
              className="px-5 py-2.5 bg-red-50 hover:bg-red-100/80 border border-red-200 text-red-600 rounded-xl text-sm font-bold flex items-center gap-2 transition-all cursor-pointer shadow-xs"
            >
              <Trash2 className="w-4 h-4 text-red-600" />
              Delete Case
            </button>
            <button
              type="button"
              onClick={() => router.push(caseHref)}
              className="px-6 py-2.5 bg-white border border-gray-200 text-gray-700 rounded-xl text-sm font-bold hover:bg-gray-50 transition-all"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-8 py-2.5 bg-[#311042] advocate:bg-advocate-brand text-white rounded-xl text-sm font-bold flex items-center gap-2 hover:bg-[#461a5e] advocate:hover:bg-advocate-brand-hover transition-all disabled:opacity-50 shadow-lg shadow-purple-900/10"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Changes
            </button>
          </div>
        </div>

        {error && (
          <div className="p-4 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm flex items-center gap-2">
            <AlertCircle className="w-5 h-5" />
            <p className="font-semibold">{error}</p>
          </div>
        )}

        {form.court_imported && <div className="rounded-xl border border-blue-100 bg-blue-50 p-4 text-sm text-slate-700">
          Edit the case details below. The original eCourts record remains preserved.
          <button type="button" onClick={() => setShowImportSettings(true)} className="ml-3 font-semibold underline">Client &amp; team settings</button>
        </div>}
        {/* --- FORM SECTIONS (Modular Clean Cards) --- */}
        <div className="space-y-6">

          {/* CARD 1: CASE NUMBER & LIFECYCLE */}
          <SectionCard
            title="Case Number & Lifecycle Stage"
            subtitle="Track case numbers across filing, court scrutiny, and formal registration"
            icon={Hash}
            badge={
              <span className={`px-3 py-1 rounded-full text-xs font-bold border ${form.filing_stage === 'registered'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : form.filing_stage === 'checking'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-blue-50 text-blue-800 border-blue-200'
                }`}>
                {form.filing_stage === 'registered' ? 'Court Registered' : form.filing_stage === 'checking' ? 'Checking by Court (Diary)' : 'When Filing (Temp Ref)'}
              </span>
            }
          >
            {/* Stage Switcher */}
            <div className="p-4 bg-slate-50/80 rounded-2xl border border-slate-200/80 mb-6 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-gray-800 uppercase tracking-wider block">Filing Stage Switcher</span>
                <span className="text-xs text-gray-500">Click to switch between filing, diary scrutiny, and registered status</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 bg-slate-200/60 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setForm({ ...form, filing_stage: 'filing', is_registered: false })}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all text-center cursor-pointer ${form.filing_stage === 'filing'
                      ? 'bg-[#0e2340] advocate:bg-advocate-brand text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  1. When Filing
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const cType = (form.case_type || 'Case').trim();
                    const cNo = (form.advocate_ref_no || form.case_number || '101').trim();
                    const cYear = (form.case_year || '2026').trim();
                    setForm({
                      ...form,
                      filing_stage: 'checking',
                      is_registered: false,
                      unregistered_no: form.unregistered_no || (form.court_imported ? '' : `D_${cType}_${cNo}_${cYear}`)
                    });
                  }}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all text-center cursor-pointer ${form.filing_stage === 'checking'
                      ? 'bg-amber-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  2. Checking (Diary)
                </button>
                <button
                  type="button"
                  onClick={() => setForm({ ...form, filing_stage: 'registered', is_registered: true })}
                  className={`px-4 py-2 rounded-lg text-xs font-bold transition-all text-center cursor-pointer ${form.filing_stage === 'registered'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                    }`}
                >
                  3. Registered
                </button>
              </div>
            </div>

            {/* The 3 Numbers + Year */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="flex flex-col gap-1 w-full">
                <Input
                  label="Advocate Case Ref No"
                  value={form.advocate_ref_no || (form.court_imported ? '' : form.case_number)}
                  placeholder="e.g. 2023 or ADV/2026/832"
                  onChange={(e: any) => {
                    const val = e.target.value;
                    setForm({
                      ...form,
                      advocate_ref_no: val,
                      case_number: form.court_imported ? form.case_number : val,
                      case_no: form.court_imported ? form.case_no : val,
                    });
                  }}
                />
                <span className="text-[10px] text-gray-400 pl-1">
                  Advocate temporary matter reference
                </span>
              </div>

              <div className="flex flex-col gap-1 w-full">
                <Input
                  label="Case Year"
                  value={form.case_year}
                  placeholder="e.g. 2026"
                  onChange={(e: any) => setForm({ ...form, case_year: e.target.value })}
                />
                <span className="text-[10px] text-gray-400 pl-1">
                  Registration or filing year
                </span>
              </div>

              <div className="flex flex-col gap-1 w-full">
                <Input
                  label="Unregistered No. (Diary)"
                  value={form.unregistered_no}
                  placeholder={form.case_type ? `e.g. D_${form.case_type}_${form.advocate_ref_no || form.case_number || '2023'}_${form.case_year || '2026'}` : "e.g. D_CMP_2023_2026"}
                  onChange={(e: any) => setForm({ ...form, unregistered_no: e.target.value })}
                />

              </div>

              <div className="flex flex-col gap-1 w-full">
                <Input
                  label="Registered Case No. (Formal)"
                  value={form.registered_case_no}
                  placeholder="Provided by court (e.g. WP(C) No. 832 of 2026)"
                  onChange={(e: any) => setForm({ ...form, registered_case_no: e.target.value })}
                />
                <span className="text-[10px] text-gray-400 pl-1">
                  Provided by the court upon registration
                </span>
              </div>
            </div>
          </SectionCard>

          {/* CARD 2: MATTER DETAILS */}
          <SectionCard
            title="Matter Details"
            subtitle="Case classification, title remarks, status, and priority"
            icon={Briefcase}
          >
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <CaseTypeSelect
                  required
                  value={form.case_type}
                  onChange={(val: string) => setForm({ ...form, case_type: val })}
                />
                <Input
                  label="Remarks (Case Title)"
                  required
                  value={form.case_title}
                  onChange={(e: any) => setForm({ ...form, case_title: e.target.value })}
                  placeholder="e.g. Property Dispute - Saroj Das vs State of Odisha"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                <Select label="Category" required disabled={form.filing_stage !== 'filing'}
                  value={form.filing_stage === 'filing' ? form.category : 'court_case'} onChange={(e: any) => setForm({ ...form, category: e.target.value })} options={[{ value: 'court_case', label: 'Court Case' }, { value: 'pre_litigation', label: 'Pre-litigation' }]} />
                <Select label="Process Stage" required={!form.court_imported} value={form.stage} onChange={(e: any) => setForm({ ...form, stage: e.target.value })} options={form.court_imported ? ['initial_consultation', 'document_collection', 'case_research', 'notice_drafting', 'negotiation', 'case_filing', 'hearing', 'evidence', 'judgment', 'appeal', 'execution', 'closed'].map(value => ({ value, label: value.replaceAll('_', ' ') })) : [{ value: 'case_filing', label: 'Case Filing' }, { value: 'notice', label: 'Notice' }, { value: 'evidence', label: 'Evidence' }, { value: 'arguments', label: 'Arguments' }, { value: 'judgment', label: 'Judgment' }]} />
                <Select label="Status" required value={form.status} onChange={(e: any) => setForm({ ...form, status: e.target.value })} options={form.court_imported ? ['pending', 'open', 'in_progress', 'on_hold', 'closed', 'won', 'lost', 'pre_litigation', 'running', 'disposed', 'created', 'filed', 'evidence', 'hearing', 'judgment'].map(value => ({ value, label: value.replaceAll('_', ' ') })) : [{ value: 'open', label: 'Open' }, { value: 'in_progress', label: 'In Progress' }, { value: 'closed', label: 'Closed' }]} />
                <Select label="Priority" required value={form.priority} onChange={(e: any) => setForm({ ...form, priority: e.target.value })} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }]} />
              </div>

              <Input
                label="Description (Optional)"
                value={form.description}
                onChange={(e: any) => setForm({ ...form, description: e.target.value })}
                placeholder="Brief notes or matter description..."
              />
            </div>
          </SectionCard>

          {/* CARD 3: PARTIES INFORMATION */}
          <SectionCard
            title="Parties Information"
            subtitle="Client representation, petitioner, respondent, and opposing counsel"
            icon={Users}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              <Select label="Client" disabled={Boolean(form.court_imported)} required={!form.court_imported} value={form.client} onChange={(e: any) => setForm({ ...form, client: e.target.value })} options={options.clients} />
              <Input label="Petitioner Name" value={form.petitioner_name} onChange={(e: any) => setForm({ ...form, petitioner_name: e.target.value })} placeholder="e.g. Saroj Das" />
              <Input label="Respondent Name" value={form.respondent_name} onChange={(e: any) => setForm({ ...form, respondent_name: e.target.value })} placeholder="e.g. State of Odisha & Others" />
              <Input label="Opposing Counsel" value={form.opposing_counsel} onChange={(e: any) => setForm({ ...form, opposing_counsel: e.target.value })} placeholder="e.g. Adv. R.K. Mohapatra" />
              <Select label="Representing" disabled={Boolean(form.court_imported)} required={!form.court_imported} value={form.representing} onChange={(e: any) => setForm({ ...form, representing: e.target.value })} options={[{ value: 'petitioner', label: 'Petitioner' }, { value: 'respondent', label: 'Respondent' }]} />
            </div>
          </SectionCard>

          {/* CARD 4: COURT & JURISDICTION */}
          <SectionCard
            title="Court & Jurisdiction"
            subtitle="Court details, judge, CNR number, and hearing schedule"
            icon={Building2}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Input label="Court Name" required value={form.court_name} onChange={(e: any) => setForm({ ...form, court_name: e.target.value })} placeholder="e.g. High Court of Orissa" />
              <Input label="Court No." required value={form.court_no} onChange={(e: any) => setForm({ ...form, court_no: e.target.value })} placeholder="e.g. Courtroom 3" />
              <Input label="Judge Name" value={form.judge_name} onChange={(e: any) => setForm({ ...form, judge_name: e.target.value })} placeholder="e.g. Hon'ble Justice S. Mishra" />
              <Input label="District" value={form.district} onChange={(e: any) => setForm({ ...form, district: e.target.value })} placeholder="e.g. Cuttack" />
              <Select label="State" value={form.state} onChange={(e: any) => setForm({ ...form, state: e.target.value })} options={[...STATE_OPTIONS, ...(form.state && !STATE_OPTIONS.includes(form.state) ? [form.state] : [])].map(s => ({ value: s, label: s }))} />
              <Input label="CNR Number" value={form.cnr_number} onChange={(e: any) => setForm({ ...form, cnr_number: e.target.value })} placeholder="e.g. ORHC010023452026" />
              <Input label="Filing Date" type="date" value={form.filing_date} onChange={(e: any) => setForm({ ...form, filing_date: e.target.value })} />
              <Input label={form.court_imported ? "Manual Next Hearing (date and time)" : "Next Hearing Date"} type={form.court_imported ? "datetime-local" : "date"} value={form.next_hearing_date} onChange={(e: any) => setForm({ ...form, next_hearing_date: e.target.value })} />
            </div>
          </SectionCard>

          {/* CARD 5: ASSIGNMENT & TEAM */}
          <SectionCard
            title="Assignment & Team"
            subtitle="Branch assignment and designated advocates/paralegals"
            icon={User}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Select label="Branch" disabled={Boolean(form.court_imported)} required={!form.court_imported} value={form.branch} onChange={(e: any) => setForm({ ...form, branch: e.target.value })} options={options.branches} />
              <Select label="Assigned Advocate" disabled={Boolean(form.court_imported)} required={!form.court_imported} value={form.assigned_advocate} onChange={(e: any) => setForm({ ...form, assigned_advocate: e.target.value })} options={options.advocates} />
              <Select label="Assigned Paralegal" disabled={Boolean(form.court_imported)} value={form.assigned_paralegal} onChange={(e: any) => setForm({ ...form, assigned_paralegal: e.target.value })} options={options.paralegals} />
              <Select label="Solo Advocate" disabled={Boolean(form.court_imported)} value={form.solo_advocate} onChange={(e: any) => setForm({ ...form, solo_advocate: e.target.value })} options={options.advocates} />
            </div>
          </SectionCard>

          {/* CARD 6: FINANCIAL & ENGAGEMENT */}
          <SectionCard
            title="Financial & Engagement Terms"
            subtitle="Fee structure, estimated values, and engagement notes"
            icon={CreditCard}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <Select label="Billing Type" required value={form.billing_type} onChange={(e: any) => setForm({ ...form, billing_type: e.target.value })} options={[{ value: 'hourly', label: 'Hourly' }, { value: 'flat_fee', label: 'Flat Fee' }]} />
              <Input label="Estimated Value (₹)" type="number" value={form.estimated_value} onChange={(e: any) => setForm({ ...form, estimated_value: e.target.value })} />
              <Input label="Total Fee (₹)" type="number" value={form.total_fee} onChange={(e: any) => setForm({ ...form, total_fee: e.target.value })} />
              <Input label="Hearing Fee (₹)" type="number" value={form.hearing_fee} onChange={(e: any) => setForm({ ...form, hearing_fee: e.target.value })} />
              <Input label="Additional Expenses (₹)" type="number" value={form.additional_expenses} onChange={(e: any) => setForm({ ...form, additional_expenses: e.target.value })} />
              <div className="lg:col-span-1">
                <Input label="Payment Terms" value={form.payment_terms} onChange={(e: any) => setForm({ ...form, payment_terms: e.target.value })} />
              </div>
              <div className="lg:col-span-2">
                <Input label="LOE Notes" value={form.loe_notes} onChange={(e: any) => setForm({ ...form, loe_notes: e.target.value })} />
              </div>
            </div>
          </SectionCard>

          {/* CARD 7: ADDITIONAL NOTES */}
          <SectionCard
            title="Additional Notes & Summary"
            subtitle="Internal matter summary and notes"
            icon={FileText}
          >
            <TextArea
              label="Case Summary / Notes (Optional)"
              placeholder="Enter detailed background, grounds, or case notes..."
              value={form.case_summary}
              onChange={(e: any) => setForm({ ...form, case_summary: e.target.value })}
            />
          </SectionCard>

        </div>
      </form>

      {/* Delete Confirmation Dialogue */}
      {showDeleteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 border border-gray-100 animate-in zoom-in-95 duration-150">
            {!deleteSuccess ? (
              <>
                <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-100 flex items-center justify-center text-red-600 mb-4">
                  <AlertTriangle className="w-6 h-6" />
                </div>

                <h3 className="text-xl font-bold text-gray-900 mb-2">Confirm Delete</h3>
                <p className="text-sm text-gray-500 mb-4 leading-relaxed">
                  Are you sure you want to delete this case? This action cannot be undone and will permanently remove this matter and all its associated records.
                </p>

                {form && (
                  <div className="p-3.5 rounded-xl bg-gray-50 border border-gray-200/80 mb-6 space-y-1 text-xs">
                    <div className="flex justify-between items-center">
                      <span className="text-gray-400 font-medium">Case Title:</span>
                      <strong className="text-gray-800 text-right truncate max-w-[200px]">{form.case_title || 'Untitled Case'}</strong>
                    </div>
                    {form.case_number && (
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400 font-medium">Case Ref:</span>
                        <span className="text-gray-700 font-semibold">{form.case_number}</span>
                      </div>
                    )}
                    {form.case_type && (
                      <div className="flex justify-between items-center">
                        <span className="text-gray-400 font-medium">Case Type:</span>
                        <span className="text-gray-700 font-semibold">{form.case_type}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setShowDeleteModal(false)}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-gray-300 text-gray-700 text-sm font-bold hover:bg-gray-50 transition-colors disabled:opacity-50 cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleDeleteCase}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-lg shadow-red-600/20 transition-all disabled:opacity-50 cursor-pointer"
                  >
                    {deleting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Deleting...
                      </>
                    ) : (
                      <>
                        <Trash2 className="w-4 h-4" />
                        Confirm Delete
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <div className="text-center py-4 space-y-4">
                <div className="w-14 h-14 rounded-full bg-green-50 border border-green-200 flex items-center justify-center text-green-600 mx-auto">
                  <CheckCircle2 className="w-8 h-8" />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-gray-900 mb-1">Case Deleted Successfully</h3>
                  <p className="text-xs text-gray-500">
                    The case has been permanently deleted from the system. Redirecting you to the cases list...
                  </p>
                </div>
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={() => router.push(registerHref)}
                    className="w-full px-6 py-2.5 rounded-xl bg-[#311042] advocate:bg-advocate-brand text-white text-sm font-bold hover:bg-[#461a5e] advocate:hover:bg-advocate-brand-hover transition-colors cursor-pointer"
                  >
                    Back to Cases
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
