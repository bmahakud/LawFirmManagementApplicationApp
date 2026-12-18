/* Offline UI regression: all API requests mocked; no real credentials/records.
 * Uses an existing Playwright installation; installs no packages.
 * Run from frontend: node tests/ecourts-import.browser.cjs
 */
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
let playwright;
try { playwright = require(process.env.PLAYWRIGHT_MODULE || 'playwright'); }
catch { playwright = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright')); }
const baseURL = process.env.ANTLEGAL_UI_URL || 'http://localhost:3000';
const origin = new URL(baseURL).origin;
const artifactDir = path.resolve(__dirname, '../../docs/screenshots/ecourts-phase4');
fs.mkdirSync(artifactDir, { recursive: true });
const completed = [];

function fixturePreview(criteria) {
  return {
    accepted: true, source_mode: 'pasted_plain_text',
    identifiers: { cnr_number: criteria.cnr_number || 'ODHC010611802025', case_type: criteria.case_type || 'WA',
      case_number: criteria.case_number || '1502', case_year: criteria.year || '2025', filing_number: 'SYNTHETIC-001',
      filing_date: null, registration_number: null, registration_date: null, diary_number: null },
    parties: { petitioners: ['Synthetic Applicant A', 'Synthetic Applicant B'], respondents: ['Synthetic Authority'],
      petitioner_advocates: ['Synthetic Counsel'], respondent_advocates: null },
    court: { court_name: 'High Court of Orissa', bench: criteria.bench || 'Offline synthetic bench', judges: null },
    status: { case_status: 'Synthetic pending status', stage: 'Synthetic review stage' },
    hearing_dates: { previous_hearing_date: '2026-12-17', next_hearing_date: null, listing_date: '2027-01-21' },
    provisions: { acts: null, sections: null },
    missing_fields: ['identifiers.registration_number', 'identifiers.registration_date', 'hearing_dates.next_hearing_date', 'court.judges'],
    conflicts: [], warnings: ['User-pasted text is unverified; no court lookup or database write was performed.', 'Listing date is retained separately and never used as the next hearing date.'],
  };
}

async function main() {
  const browser = await playwright.chromium.launch({ headless: true,
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } :
      process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  async function setup(role = 'advocate', scenario = 'manual', viewport = { width: 1440, height: 1040 }) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const calls = [], pageErrors = [];
    const firm = '00000000-0000-4000-8000-000000000010';
    const user = { id: '00000000-0000-4000-8000-000000000011', user_type: role, first_name: 'Offline', last_name: 'Reviewer',
      username: 'offline@example.invalid', email: 'offline@example.invalid', firm, firm_name: 'Offline test firm', is_active: true,
      available_firms: [{ firm, firm_name: 'Offline test firm', user_type: role, is_active: true, is_last_active: true, branch: null }] };
    let current, cancelled = false, cancelledAttempts = 0, confirmations = 0;
    page.on('pageerror', error => pageErrors.push(error.message));
    await page.addInitScript(user => {
      localStorage.setItem('auth_token', 'OFFLINE-MOCK-TOKEN-NOT-A-CREDENTIAL');
      localStorage.setItem('user_details', JSON.stringify(user));
    }, user);
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        const method = request.method(), pathname = url.pathname;
        const reply = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
        calls.push({ pathname, method, body: request.postDataJSON() });
        if (pathname.includes('/court-imports/')) {
          if (method === 'OPTIONS') return reply(scenario === 'denied' ? { detail: 'Denied' } : {}, scenario === 'denied' ? 403 : 200);
          if (pathname.endsWith('/selections/')) return reply({
            clients: [{ id: '00000000-0000-4000-8000-000000000031', label: 'Synthetic Existing Client' }],
            advocates: [{ id: user.id, label: 'Offline Reviewer' }], paralegals: [], branches: [],
            branch_locked: role !== 'super_admin', branch_id: null,
            advocate_locked: role === 'advocate', default_advocate_id: role === 'advocate' ? user.id : null,
          });
          if (pathname.endsWith('/search/')) {
            const criteria = request.postDataJSON();
            if (scenario === 'slow') await new Promise(resolve => setTimeout(resolve, 350));
            if (scenario === 'unavailable' && criteria.source_mode !== 'pasted_plain_text') return reply({ code: 'provider_unavailable', fallback: 'pasted_plain_text' }, 503);
            cancelled = false;
            current = { id: '00000000-0000-4000-8000-000000000012', state: 'awaiting_capture', expires_at: new Date(Date.now() + 1800000).toISOString(), criteria,
              duplicate_cnr: scenario === 'duplicate', duplicate_check_complete: criteria.method === 'cnr', persistence_enabled: scenario.startsWith('confirm-'), preview: null,
              search: scenario === 'provider' ? { mode: 'candidates', candidates: [{ id: 'offline-candidate', label: 'OFFLINE SYNTHETIC CASE — TEST ONLY', cnr_number: 'ODHC010611802025' }] }
                : { mode: 'manual_capture_required', candidates: [] } };
            return reply(current, 201);
          }
          if (pathname.endsWith('/capture/')) {
            const body = request.postDataJSON();
            if (body.text?.includes('REJECT')) return reply({ code: 'capture_rejected', preview: { ...fixturePreview(current.criteria), accepted: false, conflicts: [{ code: 'identifier_mismatch', field: 'cnr_number' }] } }, 422);
            current = { ...current, state: 'preview_ready', preview: fixturePreview(current.criteria),
              preview_version: '00000000-0000-4000-8000-000000000041', captured_at: new Date().toISOString(), confirmation_blockers: [] };
            if (scenario.startsWith('confirm-')) current.preview.hearing_dates.next_hearing_date = '2027-01-20';
            if (body.candidate_id) current.preview.source_mode = 'configured_provider';
            return reply({ ...current, search: undefined });
          }
          if (pathname.endsWith('/preview/')) {
            if (scenario === 'expired') return reply({ code: 'import_expired' }, 410);
            return reply({ ...current, search: undefined });
          }
          if (pathname.endsWith('/confirm/')) {
            confirmations += 1;
            if (scenario === 'confirm-retry' && confirmations === 1) return reply({ code: 'confirmation_retryable' }, 503);
            if (scenario === 'confirm-stale') return reply({ code: 'preview_version_changed' }, 409);
            if (scenario === 'confirm-duplicate') return reply({ code: 'duplicate_cnr' }, 409);
            if (scenario === 'confirm-forbidden') return reply({ detail: 'Permission changed' }, 403);
            return reply({ state: 'confirmed', case_id: '00000000-0000-4000-8000-000000000021', replayed: confirmations > 1 }, confirmations > 1 ? 200 : 201);
          }
          if (pathname.endsWith('/cancel/')) {
            cancelledAttempts += 1;
            if (scenario === 'cancel-failure' && cancelledAttempts === 1) return reply({ code: 'temporary_error' }, 500);
            cancelled = true; return reply({ id: current.id, state: 'cancelled' });
          }
          return reply({}, 404);
        }
        assert.ok(['GET', 'OPTIONS', 'HEAD'].includes(method), 'Unexpected non-import write in offline UI tests');
        if (pathname === '/api/users/me/') return reply(user);
        if (pathname === '/api/cases/cases/00000000-0000-4000-8000-000000000021/') return reply({
          id: '00000000-0000-4000-8000-000000000021', case_title: 'WA/1502/2025', case_number: 'WA/1502/2025',
          case_type: 'WA', category: 'court_case', filing_stage: 'registered', is_registered: true,
          registered_case_no: 'WA/1502/2025', advocate_ref_no: null, case_no: '1502', case_year: '2025',
          status: 'pending', stage: 'initial_consultation', priority: 'medium', cnr_number: 'ODHC010611802025',
          court_name: 'High Court of Orissa', petitioner_name: 'Synthetic Applicant A', respondent_name: 'Synthetic Authority',
          client_name: 'Synthetic Existing Client', client: '00000000-0000-4000-8000-000000000031',
          assigned_advocate: user.id, advocate_name: 'Offline Reviewer', court_imported: true,
          court_next_hearing_date: current.preview.hearing_dates.next_hearing_date,
          court_import_details: { source_mode: 'pasted_plain_text', captured_at: new Date().toISOString(),
            imported_at: new Date().toISOString(), original_court_fields: fixturePreview(current.criteria) },
          activities: [], hearings: [], drafts: [], service_attempts: [],
        });
        if (/\/api\/firms\/[\w-]+\/$/.test(pathname)) return reply({ id: firm, firm_name: 'Offline test firm', is_active: true, is_suspended: false, subscription_type: 'enterprise', subscription_status: { status: 'active', can_access: true } });
        return reply({ results: [], count: 0, next: null, unread_count: 0 });
      }
      if (url.origin === origin) return route.continue();
      return route.abort(); // Never contact court sites or other external origins.
    });
    const portal = { admin: 'firm-admin', super_admin: 'super-admin', advocate: 'advocate', client: 'client', paralegal: 'paralegal', platform_owner: 'platform-owner' }[role];
    await page.goto(baseURL + '/' + portal + (role === 'platform_owner' ? '/dashboard' : '/cases'), { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.locator('body').waitFor();
    await page.evaluate(() => {
      const banner = document.createElement('div');
      banner.dataset.offlineUiBanner = 'true';
      banner.textContent = 'SYNTHETIC OFFLINE UI TEST — NO LIVE COURT DATA';
      banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#fff0c2;color:#633a00;text-align:center;font:600 11px system-ui;padding:5px;pointer-events:none';
      document.body.appendChild(banner);
    });
    return { context, page, calls, pageErrors, isCancelled: () => cancelled };
  }
  async function open(test) {
    await test.page.getByRole('button', { name: 'Import from eCourts', exact: true }).click();
    await test.page.getByRole('dialog').waitFor();
    await test.page.evaluate(() => {
      const banner = document.querySelector('[data-offline-ui-banner]');
      if (banner) { banner.style.position = 'static'; document.querySelector('dialog .eci-shell').prepend(banner); }
    });
  }
  async function searchCnr(test) {
    await open(test);
    await test.page.getByRole('textbox', { name: 'CNR number', exact: true }).fill('odhc-01 0611802025');
    await test.page.getByRole('button', { name: 'Find case', exact: true }).click();
    await test.page.getByRole('heading', { name: 'Capture the selected record' }).waitFor();
  }
  async function captureManual(test) {
    await test.page.getByRole('textbox', { name: 'Court record text', exact: true }).fill('CNR: ODHC010611802025\nCase Number: WA/1502/2025\nPetitioner: Synthetic test input');
    await test.page.getByRole('checkbox').check();
    await test.page.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    await test.page.getByRole('region', { name: 'Accepted case preview', exact: true }).waitFor();
  }
  async function finish(test, name) {
    assert.deepEqual(test.pageErrors, [], 'Browser runtime errors');
    await test.context.close(); completed.push(name); console.log('PASS:', name);
  }
  async function readyToConfirm(test) {
    await searchCnr(test); await captureManual(test);
    await test.page.getByRole('combobox', { name: 'Existing client', exact: true }).selectOption('00000000-0000-4000-8000-000000000031');
    await test.page.getByRole('combobox', { name: 'Representing party', exact: true }).selectOption('petitioner');
    assert.equal(await test.page.getByRole('button', { name: 'Import case', exact: true }).isDisabled(), true);
    await test.page.getByRole('checkbox', { name: 'I reviewed this case preview and its assignments', exact: true }).check();
    await test.page.waitForFunction(() => Array.from(document.querySelectorAll('button')).some(button => button.textContent?.trim() === 'Import case' && !button.disabled));
  }
  try {
    for (const role of ['advocate', 'admin', 'super_admin']) {
      const test = await setup(role);
      if (role === 'advocate') {
        await test.page.getByRole('button', { name: 'Import from eCourts', exact: true }).waitFor();
        await test.page.screenshot({ path: path.join(artifactDir, '00-cases-actions.png') });
      }
      await open(test);
      assert.equal(await test.page.getByRole('button', { name: 'Import case', exact: true }).isDisabled(), true);
      if (role === 'advocate') await test.page.screenshot({ path: path.join(artifactDir, '01-search-desktop.png') });
      await test.page.getByRole('button', { name: 'Close import wizard' }).click();
      await test.page.getByRole('dialog').waitFor({ state: 'detached' });
      await test.page.waitForFunction(() => document.activeElement?.tagName === 'BUTTON' && document.activeElement?.textContent?.includes('Import from eCourts'));
      assert.equal(await test.page.getByRole('button', { name: 'Import from eCourts', exact: true }).evaluate(element => element === document.activeElement), true);
      await finish(test, role + ' role launcher and disabled save');
    }
    for (const role of ['client', 'paralegal', 'platform_owner']) {
      const test = await setup(role);
      await test.page.waitForTimeout(600);
      assert.equal(await test.page.getByRole('button', { name: 'Import from eCourts', exact: true }).count(), 0);
      assert.equal(test.calls.some(call => call.pathname.includes('court-imports')), false);
      await finish(test, role + ' has no import feature');
    }
    {
      const test = await setup('advocate', 'denied');
      await test.page.waitForTimeout(800);
      assert.equal(await test.page.getByRole('button', { name: 'Import from eCourts', exact: true }).count(), 0);
      await finish(test, 'backend permission denial hides launcher');
    }
    {
      const test = await setup('advocate', 'duplicate');
      await searchCnr(test);
      assert.equal(await test.page.getByRole('link', { name: 'Official eCourts site' }).getAttribute('href'), 'https://hcservices.ecourts.gov.in/hcservices/');
      await captureManual(test);
      await test.page.getByText('This CNR already exists', { exact: false }).waitFor();
      await test.page.getByRole('region', { name: 'Accepted case preview', exact: true }).scrollIntoViewIfNeeded();
      await test.page.screenshot({ path: path.join(artifactDir, '02-preview-desktop.png') });
      await test.page.getByRole('button', { name: 'Refresh preview', exact: true }).click();
      await test.page.getByText('Accepted preview refreshed.', { exact: true }).waitFor();
      await test.page.getByRole('textbox', { name: 'Court record text', exact: true }).fill('REJECT: wrong case');
      await test.page.getByRole('button', { name: 'Replace preview', exact: true }).click();
      await test.page.getByRole('heading', { name: 'Rejected capture · not applied' }).waitFor();
      await test.page.getByRole('region', { name: 'Previous accepted preview', exact: true }).waitFor();
      await test.page.getByText('Rejected capture · not applied', { exact: true }).scrollIntoViewIfNeeded();
      await test.page.screenshot({ path: path.join(artifactDir, '03-rejected-replacement.png') });
      await test.page.getByRole('button', { name: 'Cancel import', exact: true }).click();
      await test.page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(test.isCancelled(), true);
      await finish(test, 'manual capture, duplicate, refresh, rejected replacement and cancel');
    }
    {
      const test = await setup('super_admin', 'manual', { width: 390, height: 844 });
      await open(test);
      await test.page.getByRole('button', { name: 'Case number', exact: true }).click();
      await test.page.getByLabel('Bench', { exact: true }).fill('Offline synthetic bench');
      await test.page.getByLabel('Case type', { exact: true }).fill('WP(C)');
      await test.page.getByRole('textbox', { name: 'Case number', exact: true }).fill('00007');
      await test.page.getByLabel('Year', { exact: true }).fill('2025');
      await test.page.locator('.eci-body').evaluate(element => { element.scrollTop = 0; });
      await test.page.screenshot({ path: path.join(artifactDir, '04-case-number-mobile.png') });
      await test.page.getByRole('button', { name: 'Find case', exact: true }).click();
      await test.page.getByRole('heading', { name: 'Capture the selected record' }).waitFor();
      const search = test.calls.find(call => call.pathname.endsWith('/court-imports/search/') && call.method === 'POST');
      assert.equal(search.body.high_court, 'High Court of Orissa');
      assert.equal(search.body.case_number, '00007');
      assert.equal('court_code' in search.body, false);
      assert.equal(await test.page.evaluate(() => document.querySelector('dialog').scrollWidth <= window.innerWidth), true);
      await finish(test, 'mobile composite search preserves zeroes without invented codes');
    }
    {
      const test = await setup('admin', 'provider');
      await searchCnr(test);
      await test.page.screenshot({ path: path.join(artifactDir, '06-provider-candidates.png') });
      await test.page.getByRole('radio', { name: /OFFLINE SYNTHETIC CASE/ }).check();
      await test.page.getByRole('checkbox').check();
      await test.page.getByRole('button', { name: 'Prepare preview', exact: true }).click();
      await test.page.getByRole('region', { name: 'Accepted case preview', exact: true }).waitFor();
      await test.page.getByRole('button', { name: 'Paste record instead', exact: true }).click();
      await test.page.getByRole('textbox', { name: 'Court record text', exact: true }).waitFor();
      assert.equal(test.calls.some(call => call.body?.candidate_id === 'offline-candidate'), true);
      await test.page.screenshot({ path: path.join(artifactDir, '05-provider-capture.png') });
      await finish(test, 'provider candidate capture and pasted replacement remain available');
    }
    {
      const test = await setup('advocate', 'unavailable');
      await open(test);
      await test.page.getByRole('textbox', { name: 'CNR number', exact: true }).fill('ODHC010611802025');
      await test.page.getByRole('button', { name: 'Find case', exact: true }).click();
      await test.page.getByText('The connected provider is unavailable.', { exact: false }).waitFor();
      await test.page.getByRole('button', { name: 'Continue with pasted record' }).click();
      await test.page.getByRole('textbox', { name: 'Court record text', exact: true }).waitFor();
      await finish(test, 'provider unavailable supports explicit free fallback');
    }
    {
      const test = await setup('advocate', 'expired');
      await searchCnr(test); await captureManual(test);
      await test.page.getByRole('button', { name: 'Refresh preview', exact: true }).click();
      await test.page.getByText('Session no longer active', { exact: true }).waitFor();
      assert.equal(await test.page.getByRole('button', { name: 'Refresh preview', exact: true }).isDisabled(), true);
      await test.page.getByRole('button', { name: 'Start new search', exact: true }).click();
      await test.page.getByRole('button', { name: 'Find case', exact: true }).waitFor();
      await finish(test, 'expired session is disabled and can restart after cancellation');
    }
    {
      const test = await setup('advocate', 'cancel-failure');
      await searchCnr(test);
      await test.page.getByRole('button', { name: 'Cancel import', exact: true }).click();
      await test.page.getByRole('alert').waitFor();
      assert.equal(await test.page.getByRole('dialog').isVisible(), true);
      await test.page.getByRole('button', { name: 'Cancel import', exact: true }).click();
      await test.page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(test.isCancelled(), true);
      await finish(test, 'failed cancellation remains visible until successful retry');
    }
    {
      const test = await setup('advocate', 'slow');
      await open(test);
      await test.page.getByRole('textbox', { name: 'CNR number', exact: true }).fill('short');
      await test.page.getByRole('button', { name: 'Find case', exact: true }).click();
      await test.page.getByText('The CNR must contain 16 letters and numbers.', { exact: true }).waitFor();
      assert.equal(test.calls.some(call => call.method === 'POST'), false);
      await test.page.getByRole('textbox', { name: 'CNR number', exact: true }).fill('ODHC010611802025');
      await test.page.getByRole('button', { name: 'Find case', exact: true }).click();
      await test.page.getByText('Searching court records…', { exact: true }).waitFor();
      assert.equal(await test.page.getByRole('button', { name: 'Close import wizard' }).isDisabled(), true);
      await test.page.getByRole('heading', { name: 'Capture the selected record' }).waitFor();
      await finish(test, 'invalid input is blocked before requests and loading disables conflicting actions');
    }
    {
      const test = await setup('advocate', 'manual');
      await searchCnr(test);
      await test.page.getByRole('textbox', { name: 'Court record text', exact: true }).fill('REJECT: wrong case');
      await test.page.getByRole('checkbox').check();
      await test.page.getByRole('button', { name: 'Prepare preview', exact: true }).click();
      await test.page.getByRole('heading', { name: 'Rejected capture · not applied' }).waitFor();
      assert.equal(await test.page.getByRole('region', { name: 'Accepted case preview', exact: true }).count(), 0);
      await captureManual(test);
      assert.equal(await test.page.getByRole('heading', { name: 'Rejected capture · not applied' }).count(), 0);
      await test.page.keyboard.press('Escape');
      await test.page.getByRole('dialog').waitFor({ state: 'detached' });
      assert.equal(test.isCancelled(), true);
      await finish(test, 'initial rejection stays separate, valid retry succeeds and Escape cancels');
    }
    for (const role of ['advocate', 'admin', 'super_admin']) {
      const test = await setup(role, 'confirm-success');
      await readyToConfirm(test);
      if (role === 'advocate') {
        await test.page.getByRole('region', { name: 'Import client and assignments', exact: true }).scrollIntoViewIfNeeded();
        await test.page.screenshot({ path: path.join(artifactDir, '07-reviewed-confirmation.png') });
      }
      await test.page.getByRole('button', { name: 'Import case', exact: true }).click();
      await test.page.waitForURL('**/cases/00000000-0000-4000-8000-000000000021', { timeout: 90000 });
      await test.page.getByText('Imported court record · original source details', { exact: true }).waitFor();
      await test.page.getByText('20 Jan 2027 (court date only)', { exact: true }).first().waitFor();
      const requests = test.calls.filter(call => call.pathname.endsWith('/confirm/'));
      assert.equal(requests.length, 1);
      assert.equal(requests[0].body.reviewed, true);
      assert.equal(requests[0].body.preview_version, '00000000-0000-4000-8000-000000000041');
      assert.equal(requests[0].body.client_id, '00000000-0000-4000-8000-000000000031');
      if (role === 'advocate') {
        await test.page.evaluate(() => {
          const banner = document.createElement('div');
          banner.textContent = 'SYNTHETIC OFFLINE UI TEST — NO LIVE COURT DATA';
          banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#fff0c2;color:#633a00;text-align:center;font:600 11px system-ui;padding:5px';
          document.body.appendChild(banner);
        });
        await test.page.getByText('Imported court record · original source details', { exact: true }).scrollIntoViewIfNeeded();
        await test.page.screenshot({ path: path.join(artifactDir, '08-imported-case-source.png') });
        await test.page.getByRole('button', { name: 'Update Lifecycle / Numbers', exact: true }).click();
        assert.equal(await test.page.getByPlaceholder('e.g. ADV/2026/832', { exact: true }).inputValue(), '');
      }
      await finish(test, role + ' reviewed import redirects to its case details with source information');
    }
    {
      const test = await setup('advocate', 'confirm-retry');
      await readyToConfirm(test);
      await test.page.getByRole('button', { name: 'Import case', exact: true }).click();
      await test.page.getByText('Confirmation is busy. Retry the same import request.', { exact: true }).waitFor();
      assert.equal(await test.page.getByRole('combobox', { name: 'Existing client', exact: true }).isDisabled(), true);
      await test.page.screenshot({ path: path.join(artifactDir, '09-safe-confirmation-retry.png') });
      await test.page.getByRole('button', { name: 'Retry import', exact: true }).click();
      await test.page.waitForURL('**/cases/00000000-0000-4000-8000-000000000021', { timeout: 90000 });
      const bodies = test.calls.filter(call => call.pathname.endsWith('/confirm/')).map(call => call.body);
      assert.equal(bodies.length, 2); assert.deepEqual(bodies[0], bodies[1]);
      await finish(test, 'confirmation retry preserves exact version and selections without duplicate writes');
    }
    for (const scenario of ['confirm-stale', 'confirm-duplicate']) {
      const test = await setup('advocate', scenario);
      await readyToConfirm(test);
      await test.page.getByRole('button', { name: 'Import case', exact: true }).click();
      await test.page.getByText(scenario === 'confirm-stale' ? 'The preview or confirmation changed. Refresh and review before importing.' : 'This CNR already exists in your case register. No additional case was created.', { exact: true }).waitFor();
      assert.equal(await test.page.getByRole('button', { name: 'Import case', exact: true }).isDisabled(), true);
      assert.equal(await test.page.getByRole('checkbox', { name: 'I reviewed this case preview and its assignments', exact: true }).isChecked(), false);
      await finish(test, scenario + ' stops import and requires renewed review');
    }
    {
      const test = await setup('advocate', 'confirm-forbidden');
      await readyToConfirm(test);
      await test.page.getByRole('button', { name: 'Import case', exact: true }).click();
      await test.page.getByText('Court import is not available in your current role, firm or subscription context.', { exact: true }).waitFor();
      assert.equal(await test.page.getByRole('region', { name: 'Accepted case preview', exact: true }).count(), 0);
      await test.page.getByRole('button', { name: 'Close', exact: true }).click();
      await test.page.getByRole('dialog').waitFor({ state: 'detached' });
      await finish(test, 'permission loss during confirmation removes preview and releases the dialog');
    }
    console.log('Offline browser scenarios passed:', completed.length);
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
