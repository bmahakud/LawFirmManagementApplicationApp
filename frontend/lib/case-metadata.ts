/** Shared manual case metadata rules for New Case and CRM completion. */
export function requiredCaseMetadata(values: { court_name?: string; case_type?: string; filing_date?: string }) {
  return {
    court_name: values.court_name?.trim() ? '' : 'Please enter the court name.',
    case_type: values.case_type?.trim() ? '' : 'Please select a case type.',
    filing_date: values.filing_date ? '' : 'Please enter the filing date.',
  };
}

export function manualCaseNumbers(values: {
  advocate_ref_no?: string | null; case_number?: string | null;
  case_no?: string | null; filing_stage?: string; unregistered_no?: string | null; registered_case_no?: string | null;
}) {
  const reference = (values.advocate_ref_no || values.case_number || '').trim();
  const stage = values.filing_stage || 'filing';
  return {
    advocate_ref_no: reference || null,
    case_number: reference,
    case_no: values.case_no?.trim() || reference || null,
    filing_stage: stage,
    is_registered: stage === 'registered',
    registration_number: stage === 'registered' ? values.registered_case_no || null
      : stage === 'checking' ? values.unregistered_no || null : null,
  };
}
