/* Actual local Django responses only. No mocked API payloads, no paid requests.
 * Launched by Django's isolated LiveServerTestCase; test credentials use stdin.
 */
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
    const context = await browser.newContext({ viewport: { width: 1440, height: 1100 }, timezoneId: 'Asia/Kolkata' });
    await context.addInitScript(({ user, token }) => {
      localStorage.setItem('user_details', JSON.stringify(user));
      localStorage.setItem('auth_token', token);
    }, { user: input.user, token: input.token });
    const page = await context.newPage();
    const runtimeErrors = [];
    page.on('pageerror', error => runtimeErrors.push(error.message));
    const mutations = [];
    let lastApply;
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        // Transport proxy to the disposable Django LiveServer, never a fixture reply.
        const response = await route.fetch({ url: input.api_url + url.pathname + url.search,
          headers: { ...request.headers(), host: new URL(input.api_url).host } });
        if (request.method() === 'POST') mutations.push(url.pathname);
        if (url.pathname.endsWith('/apply-refresh/')) lastApply = { url: url.pathname, body: request.postDataJSON() };
        return route.fulfill({ response });
      }
      if (url.origin === new URL(input.ui_url).origin) return route.continue();
      return route.abort();
    });
    await page.goto(input.ui_url + '/advocate/cases/' + input.case_id, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.getByRole('button', { name: 'Refresh from eCourts', exact: true }).click({ timeout: 60000 });
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Record source', { exact: true }).selectOption('pasted_plain_text');
    await dialog.getByRole('button', { name: 'Find case', exact: true }).click();
    await dialog.getByLabel('Court record text', { exact: true }).fill(input.text);
    await dialog.getByRole('checkbox', { name: 'I have permission' }).check();
    await dialog.getByRole('button', { name: 'Prepare preview', exact: true }).click();
    const changes = dialog.getByRole('region', { name: 'Court changes' });
    await changes.getByText('disposed', { exact: true }).waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Apply changes', exact: true }).isEnabled(), false);
    assert.equal(await dialog.getByLabel('Existing client', { exact: true }).count(), 0);
    await dialog.getByRole('checkbox', { name: 'I reviewed this case preview and its assignments' }).check();
    const artifacts = path.resolve(__dirname, '../../docs/screenshots/ecourts-phase5');
    fs.mkdirSync(artifacts, { recursive: true });
    await page.evaluate(() => {
      const banner = document.createElement('div');
      banner.textContent = 'SYNTHETIC TEST RECORD — REAL LOCAL DJANGO API — ISOLATED TEST DATABASE';
      banner.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#fff0c2;text-align:center;font:600 11px system-ui;padding:5px;pointer-events:none';
      document.body.appendChild(banner);
    });
    await changes.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifacts, '01-reviewed-changes.png') });
    await dialog.getByRole('button', { name: 'Apply changes', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.getByText('Synthetic Refreshed Judge', { exact: true }).first().waitFor();
    await page.getByText('2026-12-17 — Synthetic hearing', { exact: true }).waitFor();
    await page.getByText('2026-12-17 — Synthetic order (no document supplied)', { exact: true }).waitFor();
    const http = context.request;
    const replay = await http.post(input.api_url + lastApply.url, { data: lastApply.body,
      headers: { Authorization: 'Token ' + input.token } });
    assert.equal(replay.status(), 200);
    assert.equal((await replay.json()).replayed, true);
    const events = await http.get(input.api_url + '/api/calendar/events/', { headers: { Authorization: 'Token ' + input.token } });
    const data = await events.json();
    const rows = Array.isArray(data) ? data : data.results;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].all_day, true);
    await page.getByText('Imported court record · source details', { exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(artifacts, '02-refreshed-source.png') });
    await page.goto(input.ui_url + '/advocate/calendar', { waitUntil: 'domcontentloaded' });
    // Set the calendar month directly; no dependency on the execution date.
    await page.locator('input[type="date"]').fill('2027-02-20');
    const courtEvent = page.getByText('Court date: WA/1502/2025', { exact: true });
    await courtEvent.first().waitFor();
    await page.getByText('All day · time not provided', { exact: true }).first().waitFor();
    await courtEvent.first().click();
    await page.getByText('Time Window', { exact: true }).waitFor();
    await page.getByText('All day · time not provided', { exact: true }).last().waitFor();
    await page.waitForFunction(() => {
      const modal = document.querySelector('div.fixed.max-w-2xl');
      return modal && getComputedStyle(modal).opacity === '1';
    });
    await page.screenshot({ path: path.join(artifacts, '03-calendar-date-only.png') });
    assert.equal(mutations.filter(p => p.endsWith('/apply-refresh/')).length, 1);
    assert.ok(mutations.every(p => p.includes('/court-imports/')));
    assert.deepEqual(runtimeErrors, []);
    await context.close();
    process.stdout.write('PASS: real Next -> Django refresh, reviewed diff, source history/orders, calendar and replay\n');
  } finally { await browser.close(); }
}
main().catch(error => { process.stderr.write(String(error.stack || error)); process.exitCode = 1; });
