'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Briefcase, Gavel, User, Users, Store, AlertCircle, Loader2, CheckCircle2, FileText, ChevronDown, Save, X, Hash, MapPin, Layers, Building2, Check, Scale, FileCheck, ChevronLeft, ChevronRight, Clock, ArrowRight, Plus } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { requiredCaseMetadata, manualCaseNumbers } from '@/lib/case-metadata';
import { getDirectoryForCategory, withCaseDirectory } from '@/lib/caseWorkspace';
import { Panel, classNames } from './ui';
import CaseTypeSelect from './CaseTypeSelect';

interface Option {
  value: string;
  label: string;
}

const STATE_OPTIONS = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat', 'Haryana',
  'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh', 'Maharashtra', 'Manipur',
  'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab', 'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana',
  'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh', 'Lakshadweep', 'Puducherry',
];

function optionLabel(item: any): string {
  const fullName = item.full_name || item.get_full_name;
  const firstLast = [item.first_name, item.last_name].filter(Boolean).join(' ').trim();
  return fullName || firstLast || item.username || item.branch_name || item.name || item.id || item.uuid || 'Unknown';
}

function sanitizeDecimalInput(value: string): string {
  const cleaned = value.replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}

// ─── Mandatory Fields Mapping ───────────────────────────────────────────────
const MANDATORY_FIELDS = {
  case_title: true,
  case_type: true,
  advocate_ref_no: true,
  client: true,
  assigned_advocate: true,
  branch: false, // optional for solo advocates
};

const STEPS = [
  { id: 'identity', title: 'Matter', description: 'Type & Numbers', icon: Scale },
  { id: 'court', title: 'Court', description: 'Jurisdiction', icon: Building2 },
  { id: 'assignments', title: 'Personnel', description: 'Branch & Staff', icon: Users },
  { id: 'economics', title: 'Finalize', description: 'Financials & Docs', icon: FileCheck },
];

export default function CaseAddForm({ 
  initialCategory,
  redirectBase = '/super-admin/cases'
}: { 
  initialCategory?: 'pre_litigation' | 'court_case',
  redirectBase?: string
}) {
  const router = useRouter();
  const searchParams = useSearchParams();

  // -- Determine initial category --
  const urlCategory = searchParams.get('category') as any;
  const targetCategory = initialCategory || urlCategory || 'court_case';

  // -- Wizard State --
  const [currentStep, setCurrentStep] = useState(0);

  // -- State --
  const currentYear = new Date().getFullYear().toString();
  const [form, setForm] = useState({
    case_title: '',
    case_number: '',
    advocate_ref_no: '',
    unregistered_no: '',
    registered_case_no: '',
    case_no: '',
    case_year: currentYear,
    filing_stage: 'filing' as 'filing' | 'checking' | 'registered',
    is_registered: false,
    registration_number: '',
    case_type: '',
    category: targetCategory,
    client: '',
    status: 'open',
    priority: 'medium',
    billing_type: 'hourly',
    estimated_value: '',
    assigned_advocate: '',
    assigned_paralegal: '',
    branch: '',
    court_name: '',
    filing_date: new Date().toISOString().split('T')[0],
    respondent_name: '',
    opposing_counsel: '',
    description: '',
    stage: 'case_filing',
    case_summary: '',
    payment_terms: '',
    loe_notes: '',
    petitioner_name: '',
    court_no: '',
    judge_name: '',
    district: '',
    state: '',
    representing: '',
    cnr_number: '',
    next_hearing_date: '',
    additional_expenses: '',
    total_fee: '',
    hearing_fee: '',
  });

  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [fetchingData, setFetchingData] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const [options, setOptions] = useState<{
    clients: Option[];
    advocates: Option[];
    paralegals: Option[];
    branches: Option[];
  }>({
    clients: [],
    advocates: [],
    paralegals: [],
    branches: []
  });

  const [currentUser, setCurrentUser] = useState<any>(null);
  const [isAdvocate, setIsAdvocate] = useState(false);
  const [isFirmAdmin, setIsFirmAdmin] = useState(false);

  // Get current user details
  useEffect(() => {
    const userStr = localStorage.getItem('user_details');
    if (userStr) {
      try {
        const user = JSON.parse(userStr);
        setCurrentUser(user);
        setIsAdvocate(user.user_type === 'advocate');
        setIsFirmAdmin(user.user_type === 'admin');
        
        // If user is advocate, auto-assign them
        if (user.user_type === 'advocate' && user.id) {
          setForm(p => ({ ...p, assigned_advocate: user.id }));
        }
      } catch (e) {
        console.error('Error parsing user details:', e);
      }
    }
  }, []);

  // Sync category if URL param changes
  useEffect(() => {
    if (urlCategory && urlCategory !== form.category) {
      setForm(p => ({ ...p, category: urlCategory }));
    }
  }, [urlCategory]);

  // -- Fetch Options (Clients, Advocates, Branches) --
  useEffect(() => {
    const fetchData = async () => {
      try {
        setFetchingData(true);

        // Advocates see only their own clients; others see all
        const clientsUrl = isAdvocate
          ? API.CLIENTS.MY_CLIENTS
          : `${API.USERS.LIST}?user_type=client`;

        const [clientsRes, advocatesRes, paralegalsRes, branchesRes] = await Promise.all([
          customFetch(clientsUrl),
          customFetch(`${API.USERS.LIST}?user_type=advocate`),
          customFetch(`${API.USERS.LIST}?user_type=paralegal`),
          customFetch(API.FIRMS.BRANCHES.LIST)
        ]);

        const [clientsData, advocatesData, paralegalsData, branchesData] = await Promise.all([
          clientsRes.json(),
          advocatesRes.json(),
          paralegalsRes.json(),
          branchesRes.json()
        ]);

        const formatUser = (list: any) =>
          (list.results || list).map((item: any) => ({
            value: item.id || item.uuid,
            label: optionLabel(item)
          }));

        // my-clients returns Client records with user_account nested
        const formatClients = (list: any) => {
          const arr = list.results || list;
          return arr.map((item: any) => {
            const name = [item.first_name, item.last_name].filter(Boolean).join(' ').trim()
              || item.user_account?.first_name + ' ' + item.user_account?.last_name
              || item.email || 'Unknown';
            const id = item.user_account?.id || item.id;
            return { value: id, label: name };
          });
        };

        const branchOptions = formatUser(branchesData);
        setOptions({
          clients: isAdvocate ? formatClients(clientsData) : formatUser(clientsData),
          advocates: formatUser(advocatesData),
          paralegals: formatUser(paralegalsData),
          branches: branchOptions
        });

        // Auto-select branch
        if (!form.branch && branchOptions.length > 0) {
          const userBranchId = currentUser?.branch_id || 
                             currentUser?.branch ||
                             currentUser?.branch_uuid ||
                             currentUser?.available_firms?.find((m: any) => m.is_active || m.branch)?.branch ||
                             currentUser?.available_firms?.find((m: any) => m.is_active)?.branch_id;
          
          if (userBranchId) {
            const match = branchOptions.find((b: Option) => b.value === userBranchId);
            if (match) {
              setForm(p => ({ ...p, branch: match.value }));
            }
          } else if (branchOptions.length === 1) {
            setForm(p => ({ ...p, branch: branchOptions[0].value }));
          }
        }
      } catch (err: any) {
        console.error("Fetch error:", err);
        setError("Failed to load necessary form data. Please try again.");
      } finally {
        setFetchingData(false);
      }
    };
    if (currentUser !== null) fetchData();
  }, [currentUser, isAdvocate]);

  const set = (key: string, val: any) => {
    setForm(p => ({ ...p, [key]: val }));
    if (fieldErrors[key]) {
      const newErrors = { ...fieldErrors };
      delete newErrors[key];
      setFieldErrors(newErrors);
    }
  };

  const nextStep = () => {
    setError(null);
    setFieldErrors({});
    let hasError = false;
    const newErrors: Record<string, string[]> = {};
    const missing: string[] = [];

    if (currentStep === 0) {
      if (!form.case_type) {
        newErrors.case_type = ["Case Type is required."];
        missing.push("Case Type");
        hasError = true;
      }
      if (!form.case_title?.trim()) {
        newErrors.case_title = ["Remarks (Case Title) is required."];
        missing.push("Remarks (Case Title)");
        hasError = true;
      }
      if (!form.advocate_ref_no?.trim() && !form.case_number?.trim()) {
        newErrors.advocate_ref_no = ["Advocate Case Ref No is required."];
        missing.push("Advocate Case Ref No");
        hasError = true;
      }
    } else if (currentStep === 1) {
      const errors = requiredCaseMetadata(form);
      for (const field of ['court_name', 'filing_date'] as const) {
        if (errors[field]) {
          newErrors[field] = [errors[field]];
          missing.push(field === 'court_name' ? 'Court Name' : 'Filing Date');
          hasError = true;
        }
      }
    } else if (currentStep === 2) {
      if (!form.client) {
        newErrors.client = ["Client is required."];
        missing.push("Client");
        hasError = true;
      }
      if (!form.assigned_advocate) {
        newErrors.assigned_advocate = ["Assigned Advocate is required."];
        missing.push("Assigned Advocate");
        hasError = true;
      }
      if (!isAdvocate && !form.branch && options.branches.length > 0) {
        newErrors.branch = ["Branch is required."];
        missing.push("Branch");
        hasError = true;
      }
    }

    if (hasError) {
      setFieldErrors(newErrors);
      setError(`Please fill ${missing.join(', ')} to continue.`);
      return;
    }

    if (currentStep < STEPS.length - 1) {
      setCurrentStep(s => s + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      handleSubmit();
    }
  };

  const prevStep = () => {
    setCurrentStep(s => Math.max(0, s - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    setError(null);
    setFieldErrors({});
    setLoading(true);

    try {
      const optionalStringFields = [
        'court_name', 'opposing_counsel',
        'respondent_name', 'registration_number', 'court_no', 'judge_name',
        'district', 'state', 'representing', 'cnr_number', 'case_summary',
        'payment_terms', 'loe_notes', 'petitioner_name', 'next_hearing_date',
        'assigned_paralegal', 'advocate_ref_no', 'unregistered_no', 'registered_case_no', 'case_no', 'case_year',
      ];
      const payload: Record<string, any> = { ...form };

      optionalStringFields.forEach((field) => {
        if (payload[field] === '') payload[field] = null;
      });

      // Ensure description is an optional string (never null)
      payload.description = payload.description || payload.case_summary || '';

      // The same lifecycle mapping is used when completing a CRM case.
      Object.assign(payload, manualCaseNumbers({ ...form, filing_stage: 'filing' }));
      payload.unregistered_no = null;
      payload.registered_case_no = null;
      payload.case_year = (form.case_year || currentYear).trim();

      if (payload.estimated_value === '' || payload.estimated_value === null) {
        payload.estimated_value = null;
      } else {
        const parsed = parseFloat(payload.estimated_value);
        payload.estimated_value = isNaN(parsed) ? null : parsed;
      }

      if (payload.total_fee === '' || payload.total_fee === null) {
        payload.total_fee = null;
      } else {
        const parsed = parseFloat(payload.total_fee);
        payload.total_fee = isNaN(parsed) ? null : parsed;
      }

      if (payload.hearing_fee === '' || payload.hearing_fee === null) {
        payload.hearing_fee = null;
      } else {
        const parsed = parseFloat(payload.hearing_fee);
        payload.hearing_fee = isNaN(parsed) ? null : parsed;
      }

      if (payload.additional_expenses === '' || payload.additional_expenses === null) {
        payload.additional_expenses = null;
      } else {
        const parsed = parseFloat(payload.additional_expenses);
        payload.additional_expenses = isNaN(parsed) ? null : parsed;
      }

      const response = await customFetch(API.CASES.CREATE, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json();
      if (!response.ok) {
        if (typeof data === 'object' && !data.detail) {
          setFieldErrors(data);
          const errorKeys = Object.keys(data);
          
          const formatField = (key: string) => key.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          const missingFields = errorKeys.map(formatField).join(', ');

          if (errorKeys.some(k => ['case_title', 'case_type', 'case_number', 'advocate_ref_no', 'unregistered_no', 'registered_case_no', 'case_no', 'case_year', 'filing_stage', 'category'].includes(k))) {
            setCurrentStep(0);
          } else if (errorKeys.some(k => ['court_name', 'filing_date', 'respondent_name'].includes(k))) {
            setCurrentStep(1);
          } else if (errorKeys.some(k => ['client', 'assigned_advocate', 'branch'].includes(k))) {
            setCurrentStep(2);
          } else {
            setCurrentStep(3);
          }
          throw new Error(`Please fill ${missingFields} to continue.`);
        }
        throw new Error(data.detail || 'Failed to register case.');
      }

      setSuccess(true);
      setTimeout(() => {
        const directory = ['/advocate/cases', '/super-admin/cases'].includes(redirectBase)
          ? getDirectoryForCategory(urlCategory)
          : null;
        router.push(withCaseDirectory(`${redirectBase}/${data.id || data.uuid}`, directory));
      }, 1500);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (success) {
    return (
      <div className="bg-white rounded-2xl border border-emerald-100 shadow-sm p-12 text-center animate-in fade-in zoom-in duration-300">
        <div className="w-16 h-16 bg-emerald-50 rounded-full flex items-center justify-center mx-auto mb-6">
          <CheckCircle2 className="w-8 h-8 text-emerald-500" />
        </div>
        <h3 className="text-xl font-bold text-gray-900">Matter Registered Successfully</h3>
        <p className="text-sm text-gray-400 mt-2">Opening case file and updating ledger…</p>
      </div>
    );
  }

  if (fetchingData) {
    return (
      <div className="flex flex-col items-center justify-center p-20 workspace-card">
        <Loader2 className="h-10 w-10 animate-spin text-[#0e2340] advocate:text-advocate-brand" />
        <p className="mt-4 text-sm font-semibold text-gray-500 tracking-wide">Initializing Case Form...</p>
      </div>
    );
  }

  const FieldLabel = ({ children, required = false }: { children: React.ReactNode; required?: boolean }) => (
    <label className="text-[10px] font-bold text-gray-400 uppercase tracking-widest pl-1 flex items-center gap-1">
      {children}
      {required && <span className="text-red-500 text-xs">*</span>}
    </label>
  );

  const StepIndicator = () => (
    <div className="relative">
      <div aria-hidden="true" className="absolute inset-x-[12.5%] top-[1.125rem] h-px bg-gray-200">
        <div
          className="h-full bg-[#0e2340] transition-[width] advocate:bg-advocate-brand"
          style={{ width: `${(currentStep / (STEPS.length - 1)) * 100}%` }}
        />
      </div>
      <ol className="relative grid grid-cols-4 gap-1">
        {STEPS.map((step, idx) => {
          const isActive = idx === currentStep;
          const isCompleted = idx < currentStep;
          const Icon = step.icon;

          return (
            <li key={step.title} aria-current={isActive ? 'step' : undefined} className="min-w-0 text-center">
              <button
                type="button"
                aria-label={step.title}
                disabled={!isCompleted && !isActive}
                onClick={() => isCompleted && setCurrentStep(idx)}
                className={classNames(
                  'mx-auto grid size-9 place-items-center rounded-lg border transition-colors',
                  isActive
                    ? 'border-[#0e2340] bg-[#0e2340] text-white advocate:border-advocate-brand advocate:bg-advocate-brand'
                    : isCompleted
                      ? 'border-[#0e2340] bg-white text-[#0e2340] advocate:border-advocate-brand advocate:text-advocate-brand'
                      : 'border-gray-200 bg-white text-gray-500'
                )}
              >
                {isCompleted ? <Check className="size-4" /> : <Icon className="size-4" />}
              </button>
              <p className={classNames(
                'mt-1.5 break-words text-xs font-semibold leading-tight',
                isActive ? 'text-[#0e2340] advocate:text-advocate-brand' : 'text-gray-500'
              )}>
                {step.title}
              </p>
              {isActive && <p className="mt-0.5 text-xs leading-tight text-gray-500">{step.description}</p>}
            </li>
          );
        })}
      </ol>
    </div>
  );

  const renderStepContent = () => {
    switch (currentStep) {
      case 0:
        return (
          <motion.div key="step-matter" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            <Panel title="Matter Identity" subtitle="Primary legal classification, title remarks, and case reference.">
              <div className="space-y-6">
                {/* 1. Case Type Select */}
                <CaseTypeSelect
                  required={MANDATORY_FIELDS.case_type}
                  value={form.case_type}
                  onChange={val => set('case_type', val)}
                  error={fieldErrors.case_type ? fieldErrors.case_type[0] : undefined}
                />

                {/* 2. Remarks (Case Title) */}
                <div className="flex flex-col gap-1.5">
                  <FieldLabel required={MANDATORY_FIELDS.case_title}>Remarks (Case Title)</FieldLabel>
                  <div className="relative group">
                    <Briefcase className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-[#0e2340] advocate:group-focus-within:text-advocate-brand transition-colors" />
                    <input
                      required
                      value={form.case_title}
                      onChange={e => set('case_title', e.target.value)}
                      placeholder="e.g. Property Dispute - Saroj Das vs State of Odisha"
                      className={classNames(
                        "h-11 w-full rounded-xl border pl-11 px-4 text-sm font-semibold text-gray-900 outline-none transition-all",
                        fieldErrors.case_title ? "border-red-200 bg-red-50/50" : "border-gray-100 bg-gray-50/50 focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5"
                      )}
                    />
                  </div>
                  {fieldErrors.case_title ? (
                    <p className="text-[10px] text-red-500 font-bold ml-1">{fieldErrors.case_title[0]}</p>
                  ) : (
                    <p className="text-[11px] text-gray-400 pl-1">
                      Enter general remarks or main title describing the matter.
                    </p>
                  )}
                </div>

                {/* 3. Advocate Case Ref No & Case Year (Side-by-side) */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Advocate Case Ref No */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between">
                      <FieldLabel required={MANDATORY_FIELDS.advocate_ref_no}>Advocate Case Ref No</FieldLabel>
                      <span className="text-[10px] font-semibold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60">
                        Temp Filing Ref
                      </span>
                    </div>
                    <div className="relative group">
                      <Hash className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-[#0e2340] advocate:group-focus-within:text-advocate-brand transition-colors" />
                      <input
                        required
                        value={form.advocate_ref_no}
                        onChange={e => {
                          const val = e.target.value;
                          setForm(prev => ({
                            ...prev,
                            advocate_ref_no: val,
                            case_number: val,
                            case_no: val,
                          }));
                        }}
                        placeholder="e.g. 2023 or 2026-TS-67 or ADV/2026/832"
                        className={classNames(
                          "h-11 w-full rounded-xl border pl-11 px-4 text-sm font-semibold text-gray-900 outline-none transition-all",
                          fieldErrors.advocate_ref_no ? "border-red-300 ring-2 ring-red-100" : "border-gray-100 bg-gray-50/50 focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5"
                        )}
                      />
                    </div>
                    {fieldErrors.advocate_ref_no ? (
                      <p className="text-[10px] text-red-500 font-bold ml-1">{fieldErrors.advocate_ref_no[0]}</p>
                    ) : (
                      <p className="text-[11px] text-gray-400 pl-1">
                        Advocate matter reference / case number during preparation and filing.
                      </p>
                    )}
                  </div>

                  {/* Case Year */}
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel required>Case Year</FieldLabel>
                    <input
                      type="text"
                      value={form.case_year}
                      onChange={e => set('case_year', e.target.value)}
                      placeholder="e.g. 2026"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5 transition-all"
                    />
                    <p className="text-[11px] text-gray-400 pl-1">
                      Filing or registration year.
                    </p>
                  </div>
                </div>

                {/* Category & Stage */}
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Category</FieldLabel>
                    <select
                      value={form.category}
                      onChange={e => set('category', e.target.value)}
                      className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    >
                      <option value="court_case">Court Case</option>
                      <option value="pre_litigation">Pre-litigation</option>
                    </select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Filing Process Stage</FieldLabel>
                    <select
                      value={form.stage}
                      onChange={e => set('stage', e.target.value)}
                      className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    >
                      <option value="case_filing">Case Filing</option>
                      <option value="initial_consultation">Initial Consultation and Case Assessment</option>
                      <option value="document_collection">Document Collection</option>
                      <option value="case_research">Case Research and Analysis</option>
                      <option value="notice_drafting">Notice / Legal Drafting</option>
                      <option value="negotiation">Negotiation / Mediation</option>
                      <option value="hearing">Hearing</option>
                      <option value="evidence">Evidence and Arguments</option>
                      <option value="judgment">Judgment / Order</option>
                      <option value="appeal">Appeal</option>
                      <option value="execution">Execution / Compliance</option>
                      <option value="closed">Case Closed</option>
                    </select>
                  </div>
                </div>
              </div>
            </Panel>
          </motion.div>
        );

      case 1:
        return (
          <motion.div key="step-court" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            <Panel title="Court Information" subtitle="Legal jurisdiction, timeline, and presiding bench.">
              <div className="space-y-5">
                <div className="flex flex-col gap-1.5">
                  <FieldLabel required>Court Name</FieldLabel>
                  <div className="relative group">
                    <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <input
                      aria-invalid={!!fieldErrors.court_name}
                      value={form.court_name}
                      onChange={e => set('court_name', e.target.value)}
                      placeholder="e.g. High Court of Orissa, Cuttack"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 pl-11 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                </div>

                {fieldErrors.court_name && <p role="alert" className="text-sm text-red-600">{fieldErrors.court_name[0]}</p>}
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel required>Filing Date</FieldLabel>
                    <input
                      type="date"
                      aria-invalid={!!fieldErrors.filing_date}
                      value={form.filing_date}
                      onChange={e => set('filing_date', e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  {fieldErrors.filing_date && <p role="alert" className="text-sm text-red-600">{fieldErrors.filing_date[0]}</p>}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Court / Hall No.</FieldLabel>
                    <input
                      value={form.court_no}
                      onChange={e => set('court_no', e.target.value)}
                      placeholder="e.g. Court Hall 04"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Judge Name</FieldLabel>
                    <input
                      value={form.judge_name}
                      onChange={e => set('judge_name', e.target.value)}
                      placeholder="Hon. Justice..."
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>CNR Number</FieldLabel>
                    <input
                      value={form.cnr_number}
                      onChange={e => set('cnr_number', e.target.value)}
                      placeholder="e.g. ORHC010023452026"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>District</FieldLabel>
                    <input
                      value={form.district}
                      onChange={e => set('district', e.target.value)}
                      placeholder="e.g. Cuttack"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>State</FieldLabel>
                    <select
                      value={form.state}
                      onChange={e => set('state', e.target.value)}
                      className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    >
                      <option value="">Select State</option>
                      {STATE_OPTIONS.map((state) => <option key={state} value={state}>{state}</option>)}
                    </select>
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <FieldLabel>Representing</FieldLabel>
                  <select
                    value={form.representing}
                    onChange={e => set('representing', e.target.value)}
                    className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                  >
                    <option value="">Select Party</option>
                    <option value="petitioner">Petitioner / Complainant</option>
                    <option value="respondent">Respondent / Accused</option>
                  </select>
                </div>
              </div>
            </Panel>
          </motion.div>
        );

      case 2:
        return (
          <motion.div key="step-assignments" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            <Panel title="Assignments" subtitle="Clients and personnel allocation.">
              <div className="space-y-5">
                <div className="flex flex-col gap-1.5">
                  <FieldLabel required={MANDATORY_FIELDS.client}>Client</FieldLabel>
                  <div className="relative group">
                    <Users className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-[#0e2340] advocate:group-focus-within:text-advocate-brand transition-colors" />
                    <select
                      required
                      value={form.client}
                      onChange={e => set('client', e.target.value)}
                      className={classNames(
                        "h-11 w-full appearance-none rounded-xl border pl-11 pr-10 text-sm font-semibold text-gray-800 outline-none transition-all",
                        fieldErrors.client ? "border-red-200 bg-red-50/50" : "border-gray-100 bg-gray-50/50 focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5"
                      )}
                    >
                      <option value="">Select Client</option>
                      {options.clients.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                    </select>
                    <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                  </div>
                  {fieldErrors.client && <p className="text-[10px] text-red-500 font-bold ml-1">{fieldErrors.client[0]}</p>}
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel required={MANDATORY_FIELDS.assigned_advocate}>Lead Advocate</FieldLabel>
                    <div className="relative group">
                      <Users className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <select
                        required
                        value={form.assigned_advocate}
                        onChange={e => set('assigned_advocate', e.target.value)}
                        disabled={isAdvocate}
                        className={classNames(
                          "h-11 w-full appearance-none rounded-xl border pl-11 pr-10 text-sm font-semibold text-gray-800 outline-none transition-all",
                          isAdvocate ? 'bg-gray-100 cursor-not-allowed opacity-75' : '',
                          fieldErrors.assigned_advocate ? "border-red-200 bg-red-50/50" : "border-gray-100 bg-gray-50/50 focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5"
                        )}
                      >
                        <option value="">Select Advocate</option>
                        {options.advocates.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                      <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    </div>
                    {fieldErrors.assigned_advocate && <p className="text-[10px] text-red-500 font-bold ml-1">{fieldErrors.assigned_advocate[0]}</p>}
                    {isAdvocate && (
                      <p className="text-xs text-gray-500 mt-1">
                        You are automatically assigned as the advocate for this case
                      </p>
                    )}
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Assigned Paralegal</FieldLabel>
                    <div className="relative group">
                      <Users className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <select
                        value={form.assigned_paralegal}
                        onChange={e => set('assigned_paralegal', e.target.value)}
                        className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 pl-11 pr-10 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                      >
                        <option value="">Select Paralegal</option>
                        {options.paralegals.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                      <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    </div>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  {options.branches.length > 0 && (
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Branch</FieldLabel>
                    <div className="relative group">
                      <Store className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                      <select
                        value={form.branch}
                        onChange={e => set('branch', e.target.value)}
                        disabled={isFirmAdmin && !!form.branch}
                        className={classNames(
                          "h-11 w-full appearance-none rounded-xl border pl-11 pr-10 text-sm font-semibold text-gray-800 outline-none transition-all",
                          (isFirmAdmin && !!form.branch) ? 'bg-gray-100 cursor-not-allowed opacity-75' : '',
                          fieldErrors.branch ? "border-red-200 bg-red-50/50" : "border-gray-100 bg-gray-50/50 focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand focus:ring-4 focus:ring-[#0e2340]/5 advocate:focus:ring-advocate-brand/5"
                        )}
                      >
                        <option value="">Select Branch</option>
                        {options.branches.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
                      </select>
                      <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 pointer-events-none" />
                    </div>
                    {fieldErrors.branch && <p className="text-[10px] text-red-500 font-bold ml-1">{fieldErrors.branch[0]}</p>}
                    {isFirmAdmin && form.branch && (
                      <p className="text-[10px] text-gray-400 mt-1 font-medium italic">
                        Matter locked to your assigned branch
                      </p>
                    )}
                  </div>
                  )}
                </div>
              </div>
            </Panel>
          </motion.div>
        );

      case 3:
        return (
          <motion.div key="step-finalize" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            <Panel title="Economics & Documentation" subtitle="Priority, billing, and summary.">
              <div className="space-y-5">
                <div className="grid md:grid-cols-2 gap-4 text-center">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Priority</FieldLabel>
                    <div className="flex bg-gray-50 p-1 rounded-xl border border-gray-100">
                      {['low', 'medium', 'high'].map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => set('priority', p)}
                          className={classNames(
                            "flex-1 py-2 text-xs font-bold rounded-lg capitalize transition-all",
                            form.priority === p ? "bg-[#0e2340] advocate:bg-advocate-brand text-white shadow-xs" : "text-gray-500 hover:text-gray-900"
                          )}
                        >
                          {p}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Billing Model</FieldLabel>
                    <select
                      value={form.billing_type}
                      onChange={e => set('billing_type', e.target.value)}
                      className="h-11 w-full appearance-none rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-800 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    >
                      <option value="hourly">Hourly Rate</option>
                      <option value="flat_fee">Flat Fee</option>
                      <option value="retainer">Retainer</option>
                      <option value="contingency">Contingency</option>
                    </select>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Petitioner Name</FieldLabel>
                    <input
                      value={form.petitioner_name}
                      onChange={e => set('petitioner_name', e.target.value)}
                      placeholder="Petitioner name"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Respondent / Opp. Party</FieldLabel>
                    <input
                      value={form.respondent_name}
                      onChange={e => set('respondent_name', e.target.value)}
                      placeholder="e.g. State of Odisha & Others."
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Opposing Counsel</FieldLabel>
                    <input
                      value={form.opposing_counsel}
                      onChange={e => set('opposing_counsel', e.target.value)}
                      placeholder="Opposing counsel name"
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <FieldLabel>Next Hearing Date</FieldLabel>
                    <input
                      type="date"
                      value={form.next_hearing_date}
                      onChange={e => set('next_hearing_date', e.target.value)}
                      className="h-11 w-full rounded-xl border border-gray-100 bg-gray-50/50 px-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5">
                  <FieldLabel>Case Summary & Notes</FieldLabel>
                  <textarea
                    rows={3}
                    value={form.case_summary}
                    onChange={e => set('case_summary', e.target.value)}
                    placeholder="Brief background and summary of legal grounds..."
                    className="w-full rounded-xl border border-gray-100 bg-gray-50/50 p-4 text-sm font-semibold text-gray-900 outline-none focus:bg-white focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-all"
                  />
                </div>
              </div>
            </Panel>
          </motion.div>
        );

      default:
        return null;
    }
  };

  return (
    <div className="workspace-stack mx-auto w-full max-w-4xl">
      <StepIndicator />

      <div className="workspace-stack">
        {error && (
          <div className="mb-6 px-6 py-4 bg-red-50 border border-red-100 text-red-600 rounded-xl text-sm flex items-center gap-3 animate-in fade-in slide-in-from-top-2">
            <AlertCircle className="w-5 h-5 flex-shrink-0" />
            <p className="font-semibold">{error}</p>
          </div>
        )}

        <AnimatePresence mode="wait">
          {renderStepContent()}
        </AnimatePresence>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-3">
          <button
            type="button"
            onClick={currentStep === 0 ? () => router.back() : prevStep}
            className="px-6 py-3 rounded-xl font-bold text-gray-500 hover:text-[#0e2340] advocate:hover:text-advocate-brand hover:bg-gray-100 transition-all flex items-center gap-2"
          >
            <ChevronLeft className="w-4 h-4" />
            {currentStep === 0 ? 'Cancel' : 'Back'}
          </button>

          <button
            type="button"
            onClick={nextStep}
            disabled={loading}
            className="px-8 py-3 bg-[#0e2340] advocate:bg-advocate-brand hover:bg-[#1a3a60] advocate:hover:bg-advocate-brand-hover text-white rounded-xl font-bold transition-all shadow-md shadow-[#0e2340]/10 advocate:shadow-advocate-brand/10 flex items-center gap-2 group cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : currentStep === STEPS.length - 1 ? (
              <>
                <FileCheck className="w-4 h-4" />
                Register Matter
              </>
            ) : (
              <>
                Continue
                <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
