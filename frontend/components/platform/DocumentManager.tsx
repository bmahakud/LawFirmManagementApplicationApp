'use client';

import Link from 'next/link';
import { useState, useEffect, useId, useLayoutEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { customFetch } from '@/lib/fetch';
import { API } from '@/lib/api';
import { withCaseDirectory, type CaseDirectory } from '@/lib/caseWorkspace';
import { 
  Upload, FileText, Loader2, X, Eye, Download, Trash2, 
  CheckCircle, XCircle, Clock, Search, ChevronLeft, ChevronRight, 
  FolderOutput, FolderInput, Copy, MoreVertical,
  FileSpreadsheet, Sparkles, Edit2, Check, Tag, Calendar
} from 'lucide-react';
import { toast } from 'react-hot-toast';

type Document = {
  id: string;
  document_title: string;
  document_type: string;
  document_type_display: string;
  document_category: string | null;
  document_file: string;
  file_url?: string;
  uploaded_by_name: string;
  uploaded_at: string;
  verification_status: string;
  description?: string;
  is_deleted: boolean;
  version: number;
  is_in_all_documents?: boolean;
  is_in_other_documents?: boolean;
  is_copied?: boolean;
  is_court_form?: boolean;
  custom_sequence?: number;
  order_index?: number;
  bookmark_parent_id?: string | null;
  bookmark_depth?: number;
  start_page?: number;
  end_page?: number;
  annexure?: string;
  item_type?: 'court_form' | 'document';
  is_personalized_document?: boolean;
  document_date?: string;
  bookmark_group?: string;
};

type DocumentManagerProps = {
  accent: string;
  userId?: string;
  clientId?: string;
  caseId?: string;
  showUpload?: boolean;
  readOnly?: boolean;
  viewBase?: string;
  caseDirectory?: CaseDirectory | null;
  userDocuments?: Document[]; // Optional: pass documents from parent (e.g., from profile API)
  role?: string; // User role to determine if they can verify documents
  onDocumentVerified?: () => void; // Callback after verification
  section?: 'all' | 'other';
};

const formatDateTime = (dateStr?: string | null) => {
  if (!dateStr) return '—';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true
    });
  } catch {
    return dateStr;
  }
};

export default function DocumentManager({ accent, userId, clientId, caseId, showUpload = true, readOnly = false, viewBase, caseDirectory = null, userDocuments, role, onDocumentVerified, section = 'all' }: DocumentManagerProps) {
  const [documents, setDocuments] = useState<Document[]>(userDocuments || []);
  const [loading, setLoading] = useState(!userDocuments);
  const [uploading, setUploading] = useState(false);
  const [uploadStepText, setUploadStepText] = useState('');
  const [error, setError] = useState('');
  const [showUploadForm, setShowUploadForm] = useState(false);
  const [verifying, setVerifying] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [draggedRow, setDraggedRow] = useState<Document | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<{ documentId: string; trigger: HTMLButtonElement } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement>(null);
  const actionMenuId = useId();

  // Inline Annexure editing state
  const [editingAnnexureId, setEditingAnnexureId] = useState<string | null>(null);
  const [annexureInputVal, setAnnexureInputVal] = useState<string>('');
  const [savingAnnexureId, setSavingAnnexureId] = useState<string | null>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target;
      if (openMenu && target instanceof Node &&
          !openMenu.trigger.contains(target) && !actionMenuRef.current?.contains(target)) {
        setOpenMenu(null);
      }
      if (editingAnnexureId && target instanceof Element && !target.closest('.annexure-inline-edit')) {
        setEditingAnnexureId(null);
      }
    };
    const handleScroll = (e: Event) => {
      if (openMenu && !(e.target instanceof Node && actionMenuRef.current?.contains(e.target))) {
        setOpenMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (openMenu && e.key === 'Escape') {
        setOpenMenu(null);
        openMenu.trigger.focus({ preventScroll: true });
      }
    };
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [openMenu, editingAnnexureId]);

  useLayoutEffect(() => {
    const menu = actionMenuRef.current;
    if (!openMenu || !menu) return;

    const positionMenu = () => {
      const margin = 8;
      const gap = 6;
      const viewport = document.documentElement;
      const trigger = openMenu.trigger.getBoundingClientRect();
      const above = Math.max(0, trigger.top - gap - margin);
      const below = Math.max(0, viewport.clientHeight - trigger.bottom - gap - margin);
      const fullHeight = menu.scrollHeight + menu.offsetHeight - menu.clientHeight;
      const opensAbove = fullHeight > below && above > below;
      menu.style.maxHeight = `${opensAbove ? above : below}px`;
      const left = Math.max(margin, Math.min(trigger.right - menu.offsetWidth, viewport.clientWidth - menu.offsetWidth - margin));
      const top = opensAbove ? trigger.top - gap - menu.offsetHeight : trigger.bottom + gap;
      menu.style.left = `${left}px`;
      menu.style.top = `${Math.max(margin, top)}px`;
      menu.style.visibility = 'visible';
    };

    positionMenu();
    menu.querySelector('button')?.focus({ preventScroll: true });
    window.addEventListener('resize', positionMenu);
    return () => window.removeEventListener('resize', positionMenu);
  }, [openMenu]);

  // Search & Pagination
  const [searchQuery, setSearchQuery] = useState('');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    const saved = localStorage.getItem('docTablePageSize');
    if (saved) {
      const parsed = parseInt(saved, 10);
      if ([5, 10, 20, 50].includes(parsed)) setPageSize(parsed);
    }
  }, []);

  const handlePageSizeChange = (newSize: number) => {
    setPageSize(newSize);
    setCurrentPage(1);
    localStorage.setItem('docTablePageSize', newSize.toString());
  };

  const isAdvocateRole = !readOnly && (role === 'advocate' || role === 'super-admin' || role === 'firm-admin');
  const isClientRole = readOnly || role === 'client' || (typeof window !== 'undefined' && window.location.pathname.startsWith('/client'));

  const [uploadData, setUploadData] = useState({
    document_type: 'other',
    document_title: '',
    document_number: '',
    annexure: '',
    document_category: 'legal',
    description: '',
    document_file: null as File | null,
  });

  const documentTypes = [
    { value: 'aadhar', label: 'Aadhar Card' },
    { value: 'pan', label: 'PAN Card' },
    { value: 'passport', label: 'Passport' },
    { value: 'driving_license', label: 'Driving License' },
    { value: 'bar_certificate', label: 'Bar Council Certificate' },
    { value: 'degree', label: 'Educational Degree' },
    { value: 'fir', label: 'FIR' },
    { value: 'petition', label: 'Petition' },
    { value: 'evidence', label: 'Evidence' },
    { value: 'order', label: 'Court Order' },
    { value: 'agreement', label: 'Agreement' },
    { value: 'affidavit', label: 'Affidavit' },
    { value: 'notice', label: 'Legal Notice' },
    { value: 'contract', label: 'Contract' },
    { value: 'invoice', label: 'Invoice' },
    { value: 'receipt', label: 'Receipt' },
    { value: 'correspondence', label: 'Correspondence' },
    { value: 'medical_report', label: 'Medical Report' },
    { value: 'police_report', label: 'Police Report' },
    { value: 'witness_statement', label: 'Witness Statement' },
    { value: 'power_of_attorney', label: 'Power of Attorney' },
    { value: 'vakalatnama', label: 'Vakalatnama' },
    { value: 'other', label: 'Other' },
  ];

  useEffect(() => {
    if (userDocuments) {
      setDocuments(userDocuments);
      setLoading(false);
    } else {
      fetchDocuments();
    }
  }, [userId, clientId, caseId, section, userDocuments]);

  const fetchDocuments = async () => {
    try {
      setLoading(true);
      setDocuments([]);
      let url = API.DOCUMENTS.LIST;
      
      if (userId) {
        url = `${API.DOCUMENTS.USER_DOCUMENTS}?user_id=${userId}`;
      } else if (caseId) {
        url = typeof API.DOCUMENTS.BY_CASE === 'function' 
          ? API.DOCUMENTS.BY_CASE(caseId, section) 
          : `${API.DOCUMENTS.BY_CASE}?case_id=${caseId}&section=${section}`;
      } else if (clientId) {
        url = typeof API.DOCUMENTS.BY_CLIENT === 'function' 
          ? API.DOCUMENTS.BY_CLIENT(clientId) 
          : `${API.DOCUMENTS.BY_CLIENT}?client_id=${clientId}`;
      }

      const response = await customFetch(url, { cache: 'no-store' });
      const data = await response.json();

      if (!response.ok) throw new Error(data.detail || 'Failed to fetch documents');

      const fetchedDocs = Array.isArray(data) ? data : (data.results || []);
      setDocuments(fetchedDocs);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const isFilingPack = section === 'all' && Boolean(caseId);
  const filings = useMemo(() => documents.filter(doc =>
    doc.verification_status === 'verified' && !doc.document_title.toLowerCase().includes('master case filing pack')
  ), [documents]);
  const fileNumbers = useMemo(() => new Map(filings.map((doc, index) =>
    [doc.id, doc.order_index ?? index + 1]
  )), [filings]);

  const saveFilingOrder = async (rows: Document[], annexureEdit?: { id: string; value: string }) => {
    const res = await customFetch(API.DOCUMENTS.REORDER_FILING_PACK, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        case_id: caseId,
        ordered_items: rows.map((item, index) => ({
          id: item.id,
          type: (item.is_court_form ?? (item.document_type === 'court_form')) ? 'court_form' : 'document',
          sequence: index + 1,
          ...(annexureEdit?.id === item.id ? { annexure: annexureEdit.value } : {}),
        })),
      }),
    });
    if (!res.ok) return res;
    const data = await res.json().catch(() => ({}));
    const masterDocData = data.master_document;
    const oldManifest = data.old_manifest || [];
    const newManifest = data.new_manifest || [];
    const pageMapping = data.page_mapping || {};
    const pageMappingId = data.page_mapping_id || null;
    const masterUrl = masterDocData?.file_url || null;
    const updatedAt = data.updated_at || masterDocData?.updated_at || new Date().toISOString();

    if (typeof window !== 'undefined') {
      const detail = {
        caseId,
        oldManifest,
        newManifest,
        pageMapping,
        pageMappingId,
        masterUrl,
        updatedAt,
        timestamp: Date.now()
      };
      window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail }));
      try {
        localStorage.setItem(`filing_pack_reordered_${caseId}`, JSON.stringify(detail));
        localStorage.setItem(`documind_last_master_updated_${caseId}`, updatedAt);
      } catch {}
    }
    return res;
  };

  const reorderRow = async (source: Document, target: Document) => {
    if (!isFilingPack || !isAdvocateRole || savingOrder || source.id === target.id ||
        (source.bookmark_parent_id ?? null) !== (target.bookmark_parent_id ?? null)) return;
    const from = filings.findIndex(doc => doc.id === source.id);
    const to = filings.findIndex(doc => doc.id === target.id);
    if (from < 0 || to < 0) return;

    // A filing and its nested bookmarks occupy one contiguous range in the PDF.
    const branchEnd = (start: number) => {
      const depth = filings[start].bookmark_depth ?? 0;
      let end = start + 1;
      while (end < filings.length && (filings[end].bookmark_depth ?? 0) > depth) end++;
      return end;
    };
    const end = branchEnd(from);
    const insertAt = from < to ? branchEnd(to) - (end - from) : to;
    const ordered = [...filings];
    const branch = ordered.splice(from, end - from);
    ordered.splice(insertAt, 0, ...branch);

    setSavingOrder(true);
    try {
      const res = await saveFilingOrder(ordered);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Could not save filing order.');
      }
      await fetchDocuments();
      onDocumentVerified?.();
      toast.success('Filing order updated');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not save filing order.');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleSaveAnnexure = async (doc: Document, newAnnexureVal: string) => {
    if (isClientRole) return;
    const trimmed = newAnnexureVal.trim();
    const cleanedAnnexure = trimmed;

    try {
      setSavingAnnexureId(doc.id);

      // Optimistically update local state
      const updatedDocs = documents.map(d => 
        d.id === doc.id ? { ...d, annexure: cleanedAnnexure } : d
      );
      setDocuments(updatedDocs);
      setEditingAnnexureId(null);

      const nonMasterList = updatedDocs.filter(d => !d.document_title.toLowerCase().includes('master case filing pack'));

      if (caseId && section === 'all') {
        const res = await saveFilingOrder(nonMasterList, { id: doc.id, value: cleanedAnnexure });
        if (res.ok) {
          toast.success(cleanedAnnexure ? `Annexure "${cleanedAnnexure}" saved & Master PDF recompiled!` : 'Annexure cleared & Master PDF recompiled!');
          await fetchDocuments();
          if (onDocumentVerified) onDocumentVerified();
          return;
        }
      }

      // Standalone fallback: direct PATCH
      const isCourtForm = doc.is_court_form ?? (doc.document_type === 'court_form');
      const endpoint = isCourtForm 
        ? `${API.DOCUMENTS.FILLED_COURT_FORMS.DETAIL(doc.id)}`
        : `${API.DOCUMENTS.DETAIL(doc.id)}`;

      const patchRes = await customFetch(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ annexure: cleanedAnnexure })
      });

      if (!patchRes.ok) {
        throw new Error('Failed to update annexure');
      }

      toast.success(cleanedAnnexure ? `Annexure "${cleanedAnnexure}" saved!` : 'Annexure removed!');
      await fetchDocuments();
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      console.error('Error saving annexure:', err);
      toast.error(err.message || 'Failed to update annexure');
      await fetchDocuments();
    } finally {
      setSavingAnnexureId(null);
    }
  };

  const handleDeleteDocument = async (documentId: string, isCourtForm?: boolean) => {
    if (isClientRole) return;
    if (isCourtForm) {
      if (!confirm('Are you sure you want to delete this filled court form?')) return;
      setDeleting(documentId);
      try {
        const response = await customFetch(`${API.DOCUMENTS.FILLED_COURT_FORMS.DETAIL(documentId)}`, {
          method: 'DELETE',
        });
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.detail || 'Failed to delete court form');
        }
        await fetchDocuments();
        if (typeof window !== 'undefined' && caseId) {
          window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
          window.dispatchEvent(new CustomEvent('documind:personalized-templates-updated', { detail: { caseId, timestamp: Date.now() } }));
        }
        if (onDocumentVerified) onDocumentVerified();
      } catch (err: any) {
        setError(err.message);
      } finally {
        setDeleting(null);
      }
      return;
    }

    if (!confirm('Are you sure you want to delete this document?')) return;
    setDeleting(documentId);
    try {
      const response = await customFetch(API.DOCUMENTS.DETAIL(documentId), {
        method: 'DELETE',
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || 'Failed to delete document');
      }
      await fetchDocuments();
      if (typeof window !== 'undefined' && caseId) {
        window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
        window.dispatchEvent(new CustomEvent('documind:personalized-templates-updated', { detail: { caseId, timestamp: Date.now() } }));
      }
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setDeleting(null);
    }
  };

  const handleMoveToOther = async (documentId: string, isCourtForm: boolean) => {
    if (isClientRole) return;
    if (!confirm('Are you sure you want to move this document to Supporting Files?')) return;
    setMoving(documentId);
    try {
      const endpoints = isCourtForm ? API.DOCUMENTS.FILLED_COURT_FORMS : API.DOCUMENTS;
      const response = await customFetch(endpoints.MOVE_TO_OTHER(documentId), {
        method: 'POST',
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || 'Failed to move document');
      }
      toast.success('Document moved to Supporting Files');
      await fetchDocuments();
      if (typeof window !== 'undefined' && caseId) {
        window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
      }
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      toast.error(err.message || 'Failed to move document');
    } finally {
      setMoving(null);
    }
  };

  const handleCopyToOther = async (documentId: string, isCourtForm: boolean) => {
    if (isClientRole) return;
    if (!confirm('Are you sure you want to copy this document to Supporting Files?')) return;
    setMoving(documentId);
    try {
      const endpoints = isCourtForm ? API.DOCUMENTS.FILLED_COURT_FORMS : API.DOCUMENTS;
      const response = await customFetch(endpoints.COPY_TO_OTHER(documentId), {
        method: 'POST',
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || 'Failed to copy document');
      }
      toast.success('Document copied to Supporting Files');
      await fetchDocuments();
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      toast.error(err.message || 'Failed to copy document');
    } finally {
      setMoving(null);
    }
  };

  const handleMoveToAll = async (documentId: string, isCourtForm: boolean) => {
    if (isClientRole) return;
    if (!confirm('Are you sure you want to move this document back to Case Filing Pack?')) return;
    setMoving(documentId);
    try {
      const endpoints = isCourtForm ? API.DOCUMENTS.FILLED_COURT_FORMS : API.DOCUMENTS;
      const response = await customFetch(endpoints.MOVE_TO_ALL(documentId), {
        method: 'POST',
      });
      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || 'Failed to move document');
      }
      toast.success('Document moved back to Case Filing Pack');
      await fetchDocuments();
      if (typeof window !== 'undefined' && caseId) {
        window.dispatchEvent(new CustomEvent('documind:filing-pack-reordered', { detail: { caseId, timestamp: Date.now() } }));
      }
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      toast.error(err.message || 'Failed to move document');
    } finally {
      setMoving(null);
    }
  };

  const handleVerifyDocument = async (documentId: string, action: 'verify' | 'reject') => {
    if (isClientRole) return;
    setVerifying(documentId);
    try {
      const status = action === 'verify' ? 'verified' : 'rejected';
      const response = await customFetch(API.DOCUMENTS.DETAIL(documentId), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ verification_status: status }),
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || `Failed to ${action} document`);
      }

      await fetchDocuments();
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setVerifying(null);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isClientRole) return;
    if (!uploadData.document_file) {
      setError('Please select a file to upload');
      return;
    }

    setUploading(true);
    setUploadStepText('Uploading document...');
    setError('');
    toast.loading('Uploading document...', { id: 'doc-upload-progress' });

    try {
      const formData = new FormData();
      formData.append('document_type', uploadData.document_type);
      formData.append('document_title', uploadData.document_title || uploadData.document_file.name);
      formData.append('document_number', uploadData.document_number);
      formData.append('annexure', uploadData.annexure || '');
      formData.append('document_category', uploadData.document_category);
      formData.append('description', uploadData.description);
      formData.append('document_file', uploadData.document_file);
      formData.append('is_in_all_documents', section === 'all' ? 'true' : 'false');
      formData.append('is_in_other_documents', section === 'other' ? 'true' : 'false');
      if (clientId) formData.append('client', clientId);
      if (caseId) formData.append('case', caseId);

      const response = await customFetch(API.DOCUMENTS.LIST, {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json();
        throw new Error(data.detail || Object.values(data).flat().join(', ') || 'Failed to upload document');
      }

      const newDoc = await response.json();

      // Automatically organize in order and recompile Master PDF via /api/documents/reorder-filing-pack/
      if (caseId && section === 'all') {
        setUploadStepText('Arranging in filing sequence & compiling Master PDF...');
        toast.loading('Arranging sequence & merging into Master PDF...', { id: 'doc-upload-progress' });

        const nonMasterList = documents.filter(d => !d.document_title?.toLowerCase().includes('master case filing pack'));
        const alreadyInList = nonMasterList.some(d => d.id === newDoc.id);
        const updatedList = alreadyInList ? nonMasterList : [...nonMasterList, newDoc];

        const payload = {
          case_id: caseId,
          ordered_items: updatedList.map((item, idx) => ({
            id: item.id,
            type: (item.is_court_form ?? (item.document_type === 'court_form')) ? 'court_form' : 'document',
            sequence: idx + 1,
            annexure: item.annexure || ''
          }))
        };

        const reorderRes = await customFetch(API.DOCUMENTS.REORDER_FILING_PACK, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });

        if (!reorderRes.ok) {
          const reorderData = await reorderRes.json().catch(() => ({}));
          console.warn('Reorder compilation warning:', reorderData);
        }
      }

      toast.success('Document uploaded and merged into Master PDF in sequence!', { id: 'doc-upload-progress' });

      setShowUploadForm(false);
      setUploadData({
        document_type: 'other',
        document_title: '',
        document_number: '',
        annexure: '',
        document_category: 'legal',
        description: '',
        document_file: null,
      });
      await fetchDocuments();
      if (onDocumentVerified) onDocumentVerified();
    } catch (err: any) {
      setError(err.message);
      toast.error(err.message || 'Failed to upload document', { id: 'doc-upload-progress' });
    } finally {
      setUploading(false);
      setUploadStepText('');
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'verified':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-green-50 text-green-700 text-xs font-semibold">
            <CheckCircle className="w-3 h-3" />
            Verified
          </span>
        );
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-red-50 text-red-700 text-xs font-semibold">
            <XCircle className="w-3 h-3" />
            Rejected
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-yellow-50 text-yellow-700 text-xs font-semibold">
            <Clock className="w-3 h-3" />
            Pending
          </span>
        );
    }
  };

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12">
        <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
        <p className="mt-4 text-sm text-gray-400">Loading documents...</p>
      </div>
    );
  }

  return (
    <div className="workspace-stack">
      {showUpload && !isClientRole && (
        <div className="flex justify-between items-center">
          <h3 className="text-sm font-bold uppercase tracking-wider text-gray-400">
            {section === 'all' ? 'Case Filing Pack' : 'Supporting Files'}
          </h3>
          <button
            onClick={() => setShowUploadForm(!showUploadForm)}
            className="inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors"
            style={{ backgroundColor: accent }}
          >
            {showUploadForm ? <X className="w-4 h-4" /> : <Upload className="w-4 h-4" />}
            {showUploadForm ? 'Cancel' : 'Upload Document'}
          </button>
        </div>
      )}

      {!isClientRole && showUploadForm && (
        <form onSubmit={handleUpload} className="space-y-4 workspace-panel">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
                Document Type
              </label>
              <select
                value={uploadData.document_type}
                onChange={(e) => setUploadData({ ...uploadData, document_type: e.target.value })}
                className="h-11 w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 text-sm text-gray-900 font-semibold outline-none focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-colors"
              >
                {documentTypes.map((type) => (
                  <option key={type.value} value={type.value}>
                    {type.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
                Document Title
              </label>
              <input
                type="text"
                value={uploadData.document_title}
                onChange={(e) => setUploadData({ ...uploadData, document_title: e.target.value })}
                placeholder="Enter document title"
                className="h-11 w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 text-sm text-gray-900 font-semibold outline-none focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-colors placeholder:text-gray-400"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
                Document Number
              </label>
              <input
                type="text"
                value={uploadData.document_number}
                onChange={(e) => setUploadData({ ...uploadData, document_number: e.target.value })}
                placeholder="e.g. PET-2026-001"
                className="h-11 w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 text-sm text-gray-900 font-semibold outline-none focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-colors placeholder:text-gray-400"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-amber-700 flex items-center justify-between">
                <span>Annexure (Optional)</span>
              </label>
              <input
                type="text"
                value={uploadData.annexure}
                onChange={(e) => setUploadData({ ...uploadData, annexure: e.target.value })}
                placeholder="e.g. 1, 2 series, 3"
                className="h-11 w-full rounded-xl border border-amber-200 bg-[#fffdfa] px-3.5 text-sm text-gray-900 font-semibold outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500 transition-colors placeholder:text-gray-400"
                title="Court Annexure label for filing index (e.g. 1, 2 series, A)"
              />
            </div>

            <div>
              <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
                Document Category
              </label>
              <select
                value={uploadData.document_category}
                onChange={(e) => setUploadData({ ...uploadData, document_category: e.target.value })}
                className="h-11 w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 text-sm text-gray-900 font-semibold outline-none focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-colors"
              >
                <option value="legal">Legal</option>
                <option value="personal">Personal</option>
                <option value="evidence">Evidence</option>
                <option value="other">Other</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
              Description (Optional)
            </label>
            <textarea
              value={uploadData.description}
              onChange={(e) => setUploadData({ ...uploadData, description: e.target.value })}
              placeholder="Add notes or description"
              rows={3}
              className="w-full rounded-xl border border-gray-200 bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-gray-900 font-semibold outline-none focus:border-[#0e2340] advocate:focus:border-advocate-brand transition-colors resize-none placeholder:text-gray-400"
            />
          </div>

          <div>
            <label className="mb-2 block text-xs font-bold uppercase tracking-wider text-gray-400">
              Select File
            </label>
            <input
              type="file"
              onChange={(e) => setUploadData({ ...uploadData, document_file: e.target.files?.[0] || null })}
              className="w-full text-sm text-gray-600 file:mr-4 file:py-2 file:px-4 file:rounded-xl file:border-0 file:text-sm file:font-semibold file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
            />
          </div>

          <div className="flex items-center gap-2 p-3 rounded-xl bg-purple-50/70 border border-purple-100 text-xs text-purple-900 font-medium">
            <Clock className="w-4 h-4 text-purple-600 shrink-0" />
            <span>Upload Date & Time: <strong className="font-bold text-purple-950">{formatDateTime(new Date().toISOString())}</strong></span>
          </div>

          {error && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-100">
              <p className="text-xs font-semibold text-red-600">{error}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={uploading}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white shadow-sm transition-colors disabled:opacity-50"
            style={{ backgroundColor: accent }}
          >
            {uploading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {uploadStepText || 'Uploading & Compiling...'}
              </>
            ) : (
              <>
                <Upload className="w-4 h-4" />
                Upload Document
              </>
            )}
          </button>
        </form>
      )}

      {(() => {
        const filteredDocs = documents.filter(doc => {
          // If we are in Case Filing Pack (section === 'all'), unverified documents must NEVER be shown
          const isMaster = doc.document_title.toLowerCase().includes('master case filing pack');
          if (section === 'all' && !isMaster && doc.verification_status !== 'verified') {
            return false;
          }
          if (!searchQuery.trim()) return true;
          const q = searchQuery.toLowerCase();
          return (
            doc.document_title.toLowerCase().includes(q) ||
            (doc.document_type_display || '').toLowerCase().includes(q) ||
            doc.document_type.toLowerCase().includes(q) ||
            (doc.uploaded_by_name || '').toLowerCase().includes(q) ||
            doc.verification_status.toLowerCase().includes(q)
          );
        });

        // Ensure single Master Case Filing Pack is always pinned at the very top (Row #1)
        const masterDoc = filteredDocs.find(d => d.document_title.toLowerCase().includes('master case filing pack'));
        const nonMasterDocs = filteredDocs.filter(d => !d.document_title.toLowerCase().includes('master case filing pack'));
        const orderedDocs = masterDoc && section === 'all' ? [masterDoc, ...nonMasterDocs] : filteredDocs;

        const totalItems = orderedDocs.length;
        const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
        const paginatedDocs = orderedDocs.slice((currentPage - 1) * pageSize, currentPage * pageSize);

        if (documents.length === 0) {
          return (
            <div className="text-center p-12 bg-gray-50 rounded-2xl border border-gray-100">
              <FileText className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <p className="text-sm font-semibold text-gray-400">No documents uploaded yet</p>
            </div>
          );
        }


        return (
          <div className="overflow-hidden workspace-card">
            {/* Search & Pagination Header */}
            <div className="px-6 py-4 border-b border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white">
              <div className="relative group max-w-xs w-full">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-focus-within:text-purple-600 transition-colors" />
                <input
                  type="text"
                  placeholder="Search records..."
                  value={searchQuery}
                  onChange={(e) => { setSearchQuery(e.target.value); setCurrentPage(1); }}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl py-2 pl-10 pr-4 text-xs font-semibold outline-none focus:bg-white focus:border-purple-300 focus:ring-4 focus:ring-purple-500/5 transition-all placeholder:text-gray-400 text-gray-900"
                />
              </div>

              <div className="flex items-center gap-3 text-xs text-gray-500 font-medium">
                {/* Page Size Selector */}
                <div className="flex items-center gap-1.5 mr-2">
                  <span className="text-gray-400 font-normal">Show:</span>
                  <select
                    value={pageSize}
                    onChange={(e) => handlePageSizeChange(Number(e.target.value))}
                    className="bg-gray-50 border border-gray-200 rounded-lg py-1 px-2 text-xs font-bold text-gray-700 outline-none focus:bg-white focus:border-purple-300 transition-all cursor-pointer"
                  >
                    <option value={5}>5 / page</option>
                    <option value={10}>10 / page</option>
                    <option value={20}>20 / page</option>
                    <option value={50}>50 / page</option>
                  </select>
                </div>

                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                  disabled={currentPage === 1}
                  className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <span>Page {currentPage} of {totalPages}</span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                  disabled={currentPage >= totalPages}
                  className="p-1.5 rounded-lg border border-gray-200 hover:bg-gray-50 disabled:opacity-30 disabled:cursor-not-allowed transition-all"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="text-gray-400">({totalItems} total)</span>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/70 text-gray-500 text-[10px] font-bold uppercase tracking-wider">
                    <th className="py-3.5 px-6">
                      {isFilingPack ? 'FILE INDEX' : 'SL. NO'}
                    </th>
                    <th className="py-3.5 px-4">DOCUMENT TITLE</th>
                    {isFilingPack && <th className="py-3.5 px-4 whitespace-nowrap">PDF PAGES</th>}
                    <th className="py-3.5 px-4">DOCUMENT TYPE</th>
                    <th className="py-3.5 px-4">ANNEXURE</th>
                    <th className="py-3.5 px-4">UPLOADED BY</th>
                    <th className="py-3.5 px-4">STATUS</th>
                    <th className="py-3.5 px-6 text-right">ACTION</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-sm">
                  {paginatedDocs.length === 0 ? (
                    <tr>
                      <td colSpan={isFilingPack ? 8 : 7} className="py-8 text-center text-xs text-gray-400">
                        No documents match &quot;{searchQuery}&quot;
                      </td>
                    </tr>
                  ) : (
                    paginatedDocs.map((doc, idx) => {
                      const isMaster = doc.document_title.toLowerCase().includes('master case filing pack');
                      const isCourtForm = doc.is_court_form ?? (doc.document_type === 'court_form' || doc.document_category === 'court_form');
                      const isPersonalized = Boolean(
                        doc.is_personalized_document ||
                        doc.document_category === 'personalized_template' ||
                        doc.document_type === 'personalized_document' ||
                        doc.document_type_display?.toLowerCase().includes('personalized') ||
                        doc.description?.toLowerCase().includes('personalized template') ||
                        doc.description?.toLowerCase().includes('imported from word')
                      );
                      
                      const slNo = isFilingPack ? fileNumbers.get(doc.id) : (currentPage - 1) * pageSize + idx + 1;

                      const canDrag = isFilingPack && isAdvocateRole && !isMaster && !savingOrder && !editingAnnexureId;
                      const acceptsDrop = canDrag && draggedRow && draggedRow.id !== doc.id &&
                        (draggedRow.bookmark_parent_id ?? null) === (doc.bookmark_parent_id ?? null);

                      return (
                        <tr
                          key={doc.id}
                          draggable={canDrag}
                          onDragStart={event => {
                            if (!canDrag || (event.target as Element).closest('a,button,input,select,textarea')) {
                              event.preventDefault();
                              return;
                            }
                            event.dataTransfer.effectAllowed = 'move';
                            event.dataTransfer.setData('text/plain', doc.id);
                            setDraggedRow(doc);
                          }}
                          onDragOver={event => {
                            if (!acceptsDrop) return;
                            event.preventDefault();
                            event.dataTransfer.dropEffect = 'move';
                            setDropTarget(doc.id);
                          }}
                          onDragLeave={event => {
                            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                              setDropTarget(current => current === doc.id ? null : current);
                            }
                          }}
                          onDrop={event => {
                            if (!acceptsDrop || !draggedRow) return;
                            event.preventDefault();
                            setDropTarget(null);
                            setDraggedRow(null);
                            void reorderRow(draggedRow, doc);
                          }}
                          onDragEnd={() => { setDropTarget(null); setDraggedRow(null); }}
                          className={`transition-all duration-150 ${dropTarget === doc.id ? 'outline-1 -outline-offset-1 outline-indigo-400' : ''} ${
                            isMaster 
                              ? "bg-emerald-50/40 hover:bg-emerald-50/60 border-l-4 border-l-emerald-600 advocate:bg-advocate-brand-surface advocate:hover:bg-advocate-brand-tint advocate:border-l-advocate-brand"
                              : isCourtForm
                                ? "bg-violet-50/75 hover:bg-violet-100/80 border-l-4 border-l-violet-600"
                                : isPersonalized
                                  ? "bg-indigo-50/40 hover:bg-indigo-50/60 border-l-4 border-l-indigo-500"
                                  : "bg-white hover:bg-slate-50/80 border-l-4 border-l-transparent"
                          }`}
                        >
                          {/* Sequence / Sl. No Column */}
                          <td className="py-4 px-6 text-xs font-semibold">
                            {isMaster ? (
                              <div className="flex items-center gap-2 pl-4 text-emerald-800 advocate:text-advocate-brand font-bold">
                                <span className="w-5 h-5 rounded-md bg-emerald-100 advocate:bg-advocate-brand-tint flex items-center justify-center text-[10px]">📌</span>
                                <span className="font-semibold">Pinned</span>
                              </div>
                            ) : (
                              <span className="text-gray-700 font-semibold tabular-nums">{slNo}</span>
                            )}
                          </td>

                          {/* Document Title Column */}
                          <td className="py-4 px-4 font-bold text-gray-900">
                            <div className="flex items-center gap-2">
                              {isCourtForm ? (
                                <FileSpreadsheet className="w-4 h-4 text-violet-600 shrink-0" />
                              ) : isMaster ? (
                                <FileText className="w-4 h-4 text-emerald-600 advocate:text-advocate-brand shrink-0" />
                              ) : isPersonalized ? (
                                <FileText className="w-4 h-4 text-indigo-600 shrink-0" />
                              ) : (
                                <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              
                              <span className={isCourtForm ? "text-violet-950 font-bold" : isPersonalized ? "text-indigo-950 font-bold" : "text-gray-900"}>
                                {doc.document_title}
                              </span>

                              {isMaster && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200 advocate:bg-advocate-brand-tint advocate:text-advocate-brand advocate:border-advocate-brand-border uppercase tracking-wide">
                                  Master PDF
                                </span>
                              )}
                            </div>
                            {doc.description && (
                              <p className="text-xs text-gray-500 font-normal mt-0.5">{doc.description}</p>
                            )}
                            {!isMaster && doc.document_date && (
                              <span className="mt-1 inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                                <Calendar className="w-2.5 h-2.5" />
                                {doc.document_date}
                              </span>
                            )}
                          </td>

                          {isFilingPack && (
                            <td className="py-4 px-4 text-xs font-medium tabular-nums text-slate-700 whitespace-nowrap">
                              {doc.start_page ? (doc.start_page === doc.end_page ? doc.start_page : `${doc.start_page}–${doc.end_page}`) : '—'}
                            </td>
                          )}

                          {/* Document Type Column */}
                          <td className="py-4 px-4 text-xs font-medium">
                            {isCourtForm ? (
                              <span className="font-bold text-violet-800 bg-violet-100/60 px-2 py-0.5 rounded-md">
                                Court Form
                              </span>
                            ) : isPersonalized ? (
                              <span className="font-bold text-indigo-800 bg-indigo-100/70 border border-indigo-200/60 px-2 py-0.5 rounded-md">
                                {doc.document_type_display === 'Other Document' || !doc.document_type_display || doc.document_type === 'other' || doc.document_type === 'custom' || doc.document_type === 'personalized_document'
                                  ? 'Personalized Document'
                                  : doc.document_type_display}
                              </span>
                            ) : (
                              <span className="text-gray-600">
                                {doc.document_type_display || doc.document_type}
                              </span>
                            )}
                          </td>

                          {/* Annexure Column */}
                          <td className="py-4 px-4 text-xs font-semibold">
                            {isMaster ? (
                              <span className="text-gray-300 font-medium select-none" title="Master Filing Pack includes all annexures">—</span>
                            ) : isClientRole ? (
                              doc.annexure ? (
                                <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 uppercase tracking-wider shadow-2xs">
                                  {doc.annexure.trim().toLowerCase().startsWith('annexure') ? doc.annexure.trim() : `Annexure ${doc.annexure.trim()}`}
                                </span>
                              ) : (
                                <span className="text-gray-300 font-medium">—</span>
                              )
                            ) : editingAnnexureId === doc.id ? (
                              <div 
                                className="annexure-inline-edit inline-flex items-center gap-1.5 bg-white p-1 rounded-lg border border-amber-400 shadow-md z-20 relative animate-in fade-in zoom-in-95"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="text-[10px] font-extrabold text-amber-800 uppercase pl-1 select-none">Ann.</span>
                                <input
                                  type="text"
                                  autoFocus
                                  value={annexureInputVal}
                                  onChange={(e) => setAnnexureInputVal(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      handleSaveAnnexure(doc, annexureInputVal);
                                    } else if (e.key === 'Escape') {
                                      e.preventDefault();
                                      setEditingAnnexureId(null);
                                    }
                                  }}
                                  placeholder="e.g. 1 or A"
                                  className="w-20 px-2 py-0.5 text-xs font-bold text-gray-900 bg-amber-50/60 border border-amber-300 rounded outline-none focus:border-amber-600 focus:bg-white"
                                />
                                <button
                                  type="button"
                                  title="Save Annexure (Enter)"
                                  disabled={savingAnnexureId === doc.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleSaveAnnexure(doc, annexureInputVal);
                                  }}
                                  className="p-1 rounded bg-amber-500 hover:bg-amber-600 text-white advocate:advocate-action transition-colors disabled:opacity-50 cursor-pointer"
                                >
                                  {savingAnnexureId === doc.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  title="Cancel (Esc)"
                                  disabled={savingAnnexureId === doc.id}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setEditingAnnexureId(null);
                                  }}
                                  className="p-1 rounded text-gray-400 hover:text-gray-700 hover:bg-gray-100 transition-colors cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="group/annex relative inline-flex items-center">
                                {doc.annexure ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingAnnexureId(doc.id);
                                      setAnnexureInputVal(doc.annexure || '');
                                    }}
                                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 uppercase tracking-wider shadow-2xs hover:bg-amber-200/90 hover:border-amber-400 transition-all cursor-pointer text-left"
                                    title="Click to edit Annexure"
                                  >
                                    <span>{doc.annexure.trim().toLowerCase().startsWith('annexure') ? doc.annexure.trim() : `Annexure ${doc.annexure.trim()}`}</span>
                                    <Edit2 className="w-2.5 h-2.5 text-amber-700 opacity-60 group-hover:opacity-100 transition-opacity" />
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setEditingAnnexureId(doc.id);
                                      setAnnexureInputVal('');
                                    }}
                                    className="inline-flex items-center gap-1 py-0.5 px-2 rounded-md text-gray-400 hover:text-amber-800 hover:bg-amber-50 border border-transparent hover:border-amber-200 transition-all cursor-pointer"
                                    title="Click to add Annexure"
                                  >
                                    <span className="text-gray-300 font-medium group-hover/annex:hidden">—</span>
                                    <span className="hidden group-hover/annex:inline-flex items-center gap-1 text-[11px] font-bold text-amber-700">
                                      <Tag className="w-3 h-3 text-amber-600" />
                                      + Add
                                    </span>
                                  </button>
                                )}
                              </div>
                            )}
                          </td>

                          {/* Uploaded By Column */}
                          <td className="py-4 px-4 text-xs font-medium">
                            <span className="font-bold text-gray-900 block">{doc.uploaded_by_name}</span>
                            <span className="block text-[11px] text-gray-500 font-medium mt-0.5">
                              {doc.uploaded_at ? formatDateTime(doc.uploaded_at) : 'N/A'}
                            </span>
                          </td>

                          {/* Status Column */}
                          <td className="py-4 px-4">
                            {getStatusBadge(doc.verification_status)}
                          </td>

                          {/* Action Column */}
                          <td className="py-4 px-6 text-right">
                            <div className="flex items-center justify-end gap-3.5 shrink-0">
                              {/* Verification actions */}
                              {isAdvocateRole && doc.verification_status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleVerifyDocument(doc.id, 'verify')}
                                    disabled={verifying === doc.id}
                                    className="inline-flex items-center gap-1 rounded-lg bg-green-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-green-700 transition-colors disabled:opacity-50"
                                  >
                                    {verifying === doc.id ? (
                                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                    ) : (
                                      <CheckCircle className="w-3.5 h-3.5" />
                                    )}
                                    Verify
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleVerifyDocument(doc.id, 'reject')}
                                    disabled={verifying === doc.id}
                                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 transition-colors disabled:opacity-50"
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                    Reject
                                  </button>
                                </>
                              )}

                              {!isClientRole && section === 'other' && !doc.is_copied && !doc.is_in_all_documents && (
                                <button
                                  type="button"
                                  onClick={() => handleMoveToAll(doc.id, isCourtForm)}
                                  disabled={moving === doc.id}
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-purple-200 bg-purple-50/80 px-3 py-1.5 text-xs font-bold text-purple-800 hover:bg-purple-100 advocate:advocate-action-secondary transition-colors disabled:opacity-50"
                                  title="Move to Case Filing Pack"
                                >
                                  {moving === doc.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderInput className="w-3.5 h-3.5" />}
                                  Move to Filing Pack
                                </button>
                              )}

                              {/* View Action Link */}
                              <Link
                                href={withCaseDirectory(`${viewBase || '/advocate/documents'}/${doc.id}${caseId ? `?fromCase=${caseId}&subtab=${section}` : ''}`, caseDirectory)}
                                className={`w-[96px] h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border text-xs font-bold transition-colors shadow-xs shrink-0 advocate:advocate-action-secondary ${
                                  isCourtForm
                                    ? "border-violet-200 bg-violet-100/80 text-violet-900 hover:bg-violet-200"
                                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                                }`}
                              >
                                <Eye className={`w-3.5 h-3.5 ${isCourtForm ? 'text-violet-700' : ''}`} />
                                {isCourtForm ? 'View Form' : 'View'}
                              </Link>

                              {/* Inline Delete Button - only for Master PDF or outside Case Filing Pack */}
                              {!isClientRole && (isMaster || section !== 'all') && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDocument(doc.id, isCourtForm)}
                                  disabled={deleting === doc.id}
                                  className="w-[82px] h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-200 bg-red-50/50 text-xs font-semibold text-red-600 hover:bg-red-100/80 transition-colors disabled:opacity-50 shrink-0"
                                  title="Delete"
                                >
                                  {deleting === doc.id ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="w-3.5 h-3.5" />
                                  )}
                                  Delete
                                </button>
                              )}

                              {/* 3-Dots Action Dropdown Menu for non-master rows */}
                              {section === 'all' && !isMaster && !isClientRole ? (
                                <div className="inline-block shrink-0">
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const trigger = e.currentTarget;
                                      setOpenMenu(menu => menu?.documentId === doc.id ? null : { documentId: doc.id, trigger });
                                    }}
                                    className="w-8 h-8 inline-flex items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-600 hover:text-gray-900 hover:bg-gray-50 transition-all active:scale-95 shadow-sm"
                                    title="More Actions"
                                    aria-label="More Actions"
                                    aria-expanded={openMenu?.documentId === doc.id}
                                    aria-controls={openMenu?.documentId === doc.id ? actionMenuId : undefined}
                                  >
                                    <MoreVertical className="w-4 h-4" />
                                  </button>

                                  {openMenu?.documentId === doc.id && createPortal(
                                    <div
                                      id={actionMenuId}
                                      ref={actionMenuRef}
                                      className="fixed z-[60] w-52 overflow-y-auto overscroll-contain rounded-xl border border-gray-200/80 bg-white py-1.5 text-left shadow-2xl"
                                      style={{ visibility: 'hidden', maxWidth: 'calc(100vw - 16px)' }}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenu(null);
                                          setEditingAnnexureId(doc.id);
                                          setAnnexureInputVal(doc.annexure || '');
                                        }}
                                        className="w-full text-left px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-50 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-surface flex items-center gap-2.5 transition-colors"
                                      >
                                        <Tag className="w-3.5 h-3.5 text-amber-600 advocate:text-advocate-brand" />
                                        {doc.annexure ? 'Edit Annexure' : 'Add Annexure'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenu(null);
                                          handleMoveToOther(doc.id, isCourtForm);
                                        }}
                                        disabled={moving === doc.id}
                                        className="w-full text-left px-4 py-2 text-xs font-bold text-purple-900 hover:bg-purple-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                                      >
                                        {moving === doc.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderOutput className="w-3.5 h-3.5 text-purple-600" />}
                                        Move to Supporting Files
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenu(null);
                                          handleCopyToOther(doc.id, isCourtForm);
                                        }}
                                        disabled={moving === doc.id}
                                        className="w-full text-left px-4 py-2 text-xs font-bold text-blue-900 hover:bg-blue-50 advocate:text-advocate-brand advocate:hover:bg-advocate-brand-surface flex items-center gap-2.5 transition-colors disabled:opacity-50"
                                      >
                                        {moving === doc.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Copy className="w-3.5 h-3.5 text-blue-600 advocate:text-advocate-brand" />}
                                        Copy to Supporting Files
                                      </button>
                                      <div className="my-1 border-t border-gray-100" />
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenMenu(null);
                                          handleDeleteDocument(doc.id, isCourtForm);
                                        }}
                                        disabled={deleting === doc.id}
                                        className="w-full text-left px-4 py-2 text-xs font-bold text-red-600 hover:bg-red-50 flex items-center gap-2.5 transition-colors disabled:opacity-50"
                                      >
                                        {deleting === doc.id ? (
                                          <Loader2 className="w-3.5 h-3.5 animate-spin text-red-500" />
                                        ) : (
                                          <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                        )}
                                        {isCourtForm ? 'Delete Form' : 'Delete Document'}
                                      </button>
                                    </div>,
                                    openMenu.trigger.closest('[data-advocate-theme]') ?? document.body
                                  )}
                                </div>
                              ) : section === 'all' && !isClientRole && !isMaster ? (
                                <div className="w-8 h-8 shrink-0" aria-hidden="true" />
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* Full-screen Loading Animation Overlay during Upload & Auto-Merge */}
      {uploading && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="flex flex-col items-center gap-4 bg-white p-8 rounded-2xl shadow-2xl border border-gray-100 max-w-sm w-full mx-4 text-center">
            <div className="relative flex items-center justify-center">
              <div className="w-12 h-12 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
              <Sparkles className="w-5 h-5 text-amber-500 absolute" />
            </div>
            <div>
              <h4 className="text-base font-bold text-gray-900">
                {uploadStepText || 'Uploading & Compiling...'}
              </h4>
              <p className="text-xs text-gray-500 mt-1.5 leading-relaxed">
                Saving new file, assigning filing sequence, and automatically compiling Master PDF. Please wait...
              </p>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
