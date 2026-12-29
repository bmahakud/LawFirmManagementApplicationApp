import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requiredCaseMetadata, manualCaseNumbers } from '../lib/case-metadata';

test('CRM completion and New Case require the same court metadata', () => {
  assert.equal(Object.values(requiredCaseMetadata({})).filter(Boolean).length, 3);
  assert.equal(Object.values(requiredCaseMetadata({court_name:'Court', case_type:'WP(C)', filing_date:'2026-12-29'})).some(Boolean), false);
  assert.ok(requiredCaseMetadata({court_name:'  '}).court_name);
});
test('manual references stay separate from official lifecycle numbers', () => {
  const base = {advocate_ref_no:' REF-001 ', registered_case_no:'WP(C)/001/2026', unregistered_no:'Diary/001'};
  assert.deepEqual(manualCaseNumbers({...base, filing_stage:'filing'}), {
    advocate_ref_no:'REF-001', case_number:'REF-001', case_no:'REF-001', filing_stage:'filing', is_registered:false, registration_number:null,
  });
  assert.equal(manualCaseNumbers({...base, filing_stage:'checking'}).registration_number, 'Diary/001');
  assert.equal(manualCaseNumbers({...base, filing_stage:'registered'}).registration_number, 'WP(C)/001/2026');
  assert.equal(manualCaseNumbers({}).case_no, null);
});
