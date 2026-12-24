/* Real local Next.js and Django. Only upstream provider HTTP is mocked by Django. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright')); }

async function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const browser = await playwright.chromium.launch({ headless: true,
    ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 } });
    await context.addInitScript(({ user, token }) => {
      localStorage.setItem('user_details', JSON.stringify(user));
      localStorage.setItem('auth_token', token);
    }, input);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let caseId;
    const searches = [];
    const casePatches = [];
    const setupResults = [];
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        if (request.method() === 'PATCH' && /^\/api\/cases\/cases\/[^/]+\/$/.test(url.pathname)) casePatches.push(request.postDataJSON());
        const response = await route.fetch({ url: input.api_url + url.pathname + url.search,
          headers: { ...request.headers(), host: new URL(input.api_url).host } });
        if (request.method() === 'PATCH' && /^\/api\/cases\/cases\/[^/]+\/$/.test(url.pathname) && response.ok()) setupResults.push((await response.json()).import_setup_complete);
        if (url.pathname.endsWith('/confirm/') && response.status() === 201) caseId = (await response.json()).case_id;
        if (request.method() === 'POST' && url.pathname === '/api/cases/court-imports/search/') searches.push(request.postDataJSON());
        return route.fulfill({ response });
      }
      if (url.origin === new URL(input.ui_url).origin) return route.continue();
      return route.abort();
    });
    await page.goto(input.ui_url + input.portal + '/cases', { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('button', { name: 'Import from eCourts', exact: true }).click({ timeout: 60000 });
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel('CNR number', { exact: true }).fill(input.cnr);

    async function capture() {
      await dialog.getByRole('button', { name: 'Find case', exact: true }).click();
      await dialog.getByRole('region', { name: 'Accepted case preview' }).waitFor();
      assert.equal(await dialog.getByText('212600414782026', { exact: true }).count(), 0);
      await dialog.getByText('Additional information').click();
      await dialog.getByText('Filed document metadata', { exact: true }).waitFor();
      await dialog.getByText('Interlocutory applications', { exact: true }).waitFor();
    }
    await capture();
    assert.equal(await dialog.getByLabel('Existing client', { exact: true }).count(), 0);
    assert.equal(await dialog.getByRole('button', { name: 'Import case', exact: true }).isEnabled(), false);
    await dialog.getByRole('checkbox', { name: 'I reviewed this case preview' }).check();
    await dialog.getByRole('button', { name: 'Import case', exact: true }).click();
    await page.waitForURL('**' + input.portal + '/cases?category=imported');
    assert.ok(caseId);
    await page.goto(input.ui_url + input.portal + '/cases/' + caseId, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Edit Case', exact: true }).click();
    const edit = page.getByRole('dialog', { name: 'Edit imported case' });
    await edit.getByLabel('Representing party', { exact: true }).selectOption('petitioner:0');
    if (input.role === 'advocate') assert.equal(await edit.getByLabel('Assigned advocate', { exact: true }).isDisabled(), true);
    else {
      await edit.getByLabel('Assigned advocate', { exact: true }).selectOption(input.advocate_id);
      await edit.getByLabel('Branch', { exact: true }).getByRole('option', { name: 'Synthetic Browser Branch' }).waitFor({ state: 'attached' });
    }
    await edit.getByLabel('Internal notes', { exact: true }).fill('Synthetic browser notes');
    await page.waitForFunction(() => !document.querySelector('button[form="imported-case-edit"]')?.disabled);
    assert.equal(await edit.getByLabel('Assigned advocate', { exact: true }).inputValue(), input.advocate_id);
    if (input.role !== 'advocate') {
      assert.equal(await edit.getByLabel('Branch', { exact: true }).isDisabled(), true);
      assert.notEqual(await edit.getByLabel('Branch', { exact: true }).inputValue(), '');
    }
    const screenshotDir = path.resolve(__dirname, '../../docs/screenshots/imported-case-edit');
    fs.mkdirSync(screenshotDir, { recursive: true });
    await page.screenshot({ path: path.join(screenshotDir, input.role + '-edit.png') });
    if (input.role === 'advocate') {
      await page.setViewportSize({ width: 390, height: 844 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await page.screenshot({ path: path.join(screenshotDir, 'advocate-mobile-edit.png') });
      await page.setViewportSize({ width: 1440, height: 1100 });
    }
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    let confirmation = page.getByRole('dialog', { name: 'Confirm case settings' });
    await confirmation.getByRole('button', { name: 'Confirm and save' }).waitFor();
    assert.equal(casePatches.length, 0, 'opening confirmation must not save');
    await confirmation.getByRole('button', { name: 'Back to settings' }).click();
    assert.equal(casePatches.length, 0, 'returning to settings must not save');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    confirmation = page.getByRole('dialog', { name: 'Confirm case settings' });
    await page.screenshot({ path: path.join(screenshotDir, input.role + '-confirm.png') });
    await confirmation.getByRole('button', { name: 'Confirm and save' }).click();
    await page.getByText('Case details saved successfully!', { exact: true }).waitFor();
    assert.ok(caseId);
    assert.equal(casePatches.length, 1);
    assert.equal(setupResults[0], true, 'saved setup must be complete in the PATCH response');
    await page.getByRole('button', { name: 'Client & team settings', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit Case', exact: true }).click();
    await page.waitForURL(url => url.pathname === input.portal + '/cases/' + caseId + '/edit', { waitUntil: 'domcontentloaded' }).catch(() => { throw new Error('Full editor did not open; actual path: ' + new URL(page.url()).pathname); });
    await page.getByLabel('Remarks (Case Title)', { exact: true }).fill('Synthetic reviewed imported case');
    await page.getByLabel('Court Name', { exact: true }).fill('Synthetic Reviewed Court');
    await page.getByLabel('Process Stage', { exact: true }).selectOption('evidence');
    await page.getByLabel('Total Fee (₹)', { exact: true }).fill('1200');
    assert.equal(await page.getByLabel('Client', { exact: true }).isDisabled(), true);
    await page.screenshot({ path: path.join(screenshotDir, input.role + '-full-edit.png') });
    await page.getByRole('button', { name: 'Save Changes', exact: true }).click();
    await page.waitForURL(url => url.pathname === input.portal + '/cases/' + caseId, { waitUntil: 'domcontentloaded' });
    assert.equal(casePatches.length, 2);
    for (const key of ['client', 'assigned_advocate', 'assigned_paralegal', 'branch', 'next_hearing_date', 'cnr_number']) assert.ok(!(key in casePatches[1]));
    await page.getByRole('button', { name: 'Client & team settings', exact: true }).click();
    await page.getByRole('dialog', { name: 'Edit imported case' }).getByRole('button', { name: 'Close edit case' }).click();
    await page.getByRole('button', { name: 'Refresh from eCourts', exact: true }).click({ timeout: 60000 });
    dialog = page.getByRole('dialog');
    await capture();
    await dialog.getByRole('region', { name: 'Court changes' }).getByText('Synthetic Updated Judge', { exact: true }).waitFor();
    await dialog.getByRole('checkbox', { name: 'I reviewed this case preview' }).check();
    await dialog.getByRole('button', { name: 'Apply changes', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Synthetic Updated Judge', { exact: true }).first().waitFor();
    assert.equal(searches.length, 2);
    assert.equal(searches[1].refresh_case_id, caseId);
    assert.ok(searches.every(search => search.source_mode === 'provider'));
    assert.deepEqual(errors, []);
    await page.unrouteAll({ behavior: 'wait' });
    await context.close();
    process.stdout.write('PASS: provider CNR import, representation/client edit and reviewed refresh via real local UI/API\n');
  } finally {
    await browser.close();
  }
}
main().catch(error => { process.stderr.write(String(error.stack || error)); process.exitCode = 1; });
