const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

function load(fetcher = async () => new Response('{}')) {
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 };
  const api = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/api.ts', 'utf8'), { compilerOptions }).outputText,
    { exports: api, process: { env: {} } });
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/ecourts-import.ts', 'utf8'), { compilerOptions }).outputText,
    { exports, Date, Error, require: name => name === './api' ? api : { customFetch: fetcher } });
  return exports;
}

test('CNR normalization preserves exactly 16 ASCII letters/digits', () => {
  const service = load();
  const result = service.buildCourtSearch('cnr', 'provider', { cnr: ' odhc-01 0611802025 ' });
  assert.equal(result.cnr_number, 'ODHC010611802025');
  assert.equal(result.source_mode, 'provider');
  assert.throws(() => service.buildCourtSearch('cnr', 'provider', { cnr: 'ＯDHC010611802025' }));
  assert.throws(() => service.buildCourtSearch('cnr', 'provider', { cnr: 'ODHC01061180202!' }));
  assert.throws(() => service.buildCourtSearch('cnr', 'provider', { cnr: 'short' }));
});

test('case search uses display labels and preserves leading zeros', () => {
  const service = load();
  const result = service.buildCourtSearch('case_number', 'pasted_plain_text', { bench: 'Record bench', caseType: ' wp (c) ', caseNumber: '00007', year: '2025' });
  assert.equal(result.high_court, 'High Court of Orissa');
  assert.equal(result.case_type, 'WP(C)');
  assert.equal(result.case_number, '00007');
  assert.equal(result.bench, 'Record bench');
  assert.equal('court_code' in result, false);
});

test('incomplete/invalid composite identifiers fail before requests', () => {
  const service = load();
  const fields = { bench: 'Record bench', caseType: 'WA', caseNumber: '5', year: '2025' };
  for (const override of [{ bench: '' }, { caseType: '!' }, { caseNumber: '1.5' }, { year: '0000' }, { year: '25' }])
    assert.throws(() => service.buildCourtSearch('case_number', 'provider', { ...fields, ...override }));
});

test('only the three authorized portal locations expose the launcher', () => {
  const { importPortalAllowed } = load();
  for (const path of ['/advocate/cases', '/firm-admin/cases', '/super-admin/cases']) assert.equal(importPortalAllowed(path), true);
  for (const path of ['/platform-owner/cases', '/client/cases', '/paralegal/cases', '/partner-manager/cases', undefined]) assert.equal(importPortalAllowed(path), false);
});

test('all requests use centralized endpoints, expected verbs, no-store and cancellation signals', async () => {
  const calls = [];
  const service = load(async (url, init) => { calls.push({ url, init }); return new Response('{}'); });
  const signal = new AbortController().signal;
  await service.courtImports.allowed(signal);
  await service.courtImports.search({ method: 'cnr', source_mode: 'pasted_plain_text', cnr_number: 'ODHC010611802025' }, signal);
  await service.courtImports.capture('session', { text: 'labelled record', permitted_use_confirmed: true }, signal);
  await service.courtImports.preview('session', signal);
  await service.courtImports.cancel('session', signal);
  assert.deepEqual(calls.map(call => call.init.method), ['OPTIONS', 'POST', 'POST', 'GET', 'POST']);
  assert.deepEqual(calls.map(call => call.url), ['/api/cases/court-imports/search/', '/api/cases/court-imports/search/', '/api/cases/court-imports/session/capture/', '/api/cases/court-imports/session/preview/', '/api/cases/court-imports/session/cancel/']);
  assert.ok(calls.every(call => call.init.cache === 'no-store' && call.init.signal === signal));
  assert.deepEqual(JSON.parse(calls[4].init.body), {});
});

test('permission probe fails closed for backend denials', async () => {
  for (const status of [401, 403, 429, 503]) {
    const service = load(async () => new Response('{}', { status }));
    assert.equal(await service.courtImports.allowed(), false);
  }
});

test('rejected capture exposes diagnostic preview without treating it as success', async () => {
  const service = load(async () => new Response(JSON.stringify({ code: 'capture_rejected', preview: { accepted: false, conflicts: [] } }), { status: 422 }));
  await assert.rejects(service.courtImports.capture('session', { text: 'wrong record', permitted_use_confirmed: true }), error =>
    error instanceof service.CourtImportApiError && error.status === 422 && error.preview.accepted === false);
});

test('session expiry, access loss and provider failure have distinct messages', async () => {
  for (const [status, pattern] of [[410, /expired or was cancelled/], [403, /role, firm or subscription/], [503, /pasted court record/]]) {
    const service = load(async () => new Response('{}', { status }));
    await assert.rejects(service.courtImports.preview('session'), error => error.status === status && pattern.test(error.message));
  }
});

test('non-JSON errors never render server HTML', async () => {
  const service = load(async () => new Response('<html>private debug page</html>', { status: 500 }));
  await assert.rejects(service.courtImports.preview('session'), error => !error.message.includes('private debug page'));
});

test('provider candidates use the same capture contract', async () => {
  let body;
  const service = load(async (url, init) => { body = JSON.parse(init.body); return new Response('{}'); });
  await service.courtImports.capture('session', { candidate_id: 'opaque-id', permitted_use_confirmed: true });
  assert.deepEqual(body, { candidate_id: 'opaque-id', permitted_use_confirmed: true });
});

test('date-only values remain on the same date and absent dates remain absent', () => {
  const service = load();
  assert.equal(service.courtDate(null), 'Not provided');
  assert.match(service.courtDate('2027-01-20'), /20 Jan 2027/);
});

test('conflicts and parser notices are readable without discarding uncertainty', () => {
  const service = load();
  assert.match(service.conflictMessage({ code: 'identifier_mismatch', field: 'cnr_number' }), /CNR number does not match/);
  const warnings = service.previewWarnings({ warnings: ['User-pasted text is unverified; no court lookup or database write was performed.', 'Missing hearing dates remain null; no deadline or calendar event is inferred.'] });
  assert.match(warnings[0], /not been independently verified/);
  assert.match(warnings[1], /No hearing date has been inferred/);
});

test('confirmation sends immutable version and selections to the centralized confirm endpoint', async () => {
  const calls = [];
  const service = load(async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ state: 'confirmed', case_id: 'case', replayed: false })); });
  const payload = { preview_version: 'version', reviewed: true, client_id: 'client', representing: 'petitioner',
    assigned_advocate_id: null, assigned_paralegal_id: null, branch_id: null, internal_reference: '' };
  await service.courtImports.confirm('session', payload);
  await service.courtImports.selections('branch');
  assert.equal(calls[0].url, '/api/cases/court-imports/session/confirm/');
  assert.deepEqual(JSON.parse(calls[0].init.body), payload);
  assert.equal(calls[1].url, '/api/cases/court-imports/selections/?branch_id=branch');
  assert.equal(calls[1].init.method, 'GET');
});

test('duplicate conflicts and retryable confirmations have actionable messages', async () => {
  for (const [status, code, message] of [[409, 'duplicate_cnr', /already exists/], [503, 'confirmation_retryable', /Retry the same/]]) {
    const service = load(async () => new Response(JSON.stringify({ code }), { status }));
    await assert.rejects(service.courtImports.confirm('session', {}), error => error.status === status && message.test(error.message));
  }
});

test('refresh search binds the existing case and apply sends only the reviewed version', async () => {
  const calls = [];
  const service = load(async (url, init) => { calls.push({ url, init }); return new Response('{}'); });
  await service.courtImports.search({ method: 'cnr', source_mode: 'pasted_plain_text', cnr_number: 'ODHC010611802025', refresh_case_id: 'existing-case' });
  await service.courtImports.applyRefresh('session', { preview_version: 'version', reviewed: true });
  assert.equal(JSON.parse(calls[0].init.body).refresh_case_id, 'existing-case');
  assert.equal(calls[1].url, '/api/cases/court-imports/session/apply-refresh/');
  assert.deepEqual(JSON.parse(calls[1].init.body), { preview_version: 'version', reviewed: true });
  assert.equal(calls[1].init.cache, 'no-store');
});

test('all-day court dates display the date and never a made-up appointment time', () => {
  const exports = {};
  const source = ts.transpileModule(fs.readFileSync(__dirname + '/calendar-utils.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 },
  }).outputText;
  vm.runInNewContext(source, { exports, Date });
  const event = exports.mapApiEventToCalendarEvent({ id: 'synthetic', title: 'Court date', event_type: 'hearing',
    all_day: true, start_datetime: '2027-02-01T00:00:00Z', end_datetime: '2027-02-02T00:00:00Z' });
  assert.equal(event.date.getFullYear(), 2027);
  assert.equal(event.date.getMonth(), 1);
  assert.equal(event.date.getDate(), 1);
  assert.equal(event.time, 'All day · time not provided');
});

test('disposed cases and past provider dates never appear as upcoming hearings', () => {
  const service = load();
  assert.equal(service.upcomingCourtDate({ status: 'disposed', court_next_hearing_date: '2099-01-01' }, '2026-12-22'), null);
  assert.equal(service.upcomingCourtDate({ status: 'pending', court_next_hearing_date: '2026-12-15' }, '2026-12-22'), null);
  assert.equal(service.upcomingCourtDate({ status: 'pending', court_next_hearing_date: '2027-01-01' }, '2026-12-22'), '2027-01-01');
  assert.equal(service.upcomingCourtDate({ status: 'open', court_next_hearing_date: '2027-01-01',
    court_import_details: { latest_court_fields: { status: { case_status: 'DISPOSED' } } } }, '2026-12-22'), null);
});
test('provider billing and authentication failures provide actionable fallback messages', async () => {
  for (const code of ['provider_insufficient_credits', 'provider_authentication_failed', 'provider_timeout']) {
    const service = load(async () => new Response(JSON.stringify({ code }), { status: 503 }));
    await assert.rejects(service.courtImports.search({ method: 'cnr', cnr_number: 'ODHC010611802025', source_mode: 'provider' }),
      error => error.code === code && !error.message.includes('The connected provider is unavailable.'));
  }
});

test('review-only confirmation omits client and team assignments', async () => {
  let sent;
  const service = load(async (url, init) => { sent = JSON.parse(init.body); return new Response(JSON.stringify({ state: 'confirmed' })); });
  await service.courtImports.confirm('session', { preview_version: 'version', reviewed: true });
  assert.deepEqual(sent, { preview_version: 'version', reviewed: true });
});
