/* Offline UI check: synthetic records only; all API requests are mocked. */
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
const origin = 'http://localhost:3000';

async function main() {
  const browser = await chromium.launch({ headless: true,
    ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  try {
    for (const [role, portal] of [['advocate', 'advocate'], ['super_admin', 'super-admin'], ['admin', 'firm-admin']]) {
      const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
      const user = { id: '00000000-0000-4000-8000-000000000011', firm: '00000000-0000-4000-8000-000000000010',
        user_type: role, first_name: 'Synthetic', last_name: 'Reviewer', is_active: true, available_firms: [] };
      const cases = Array.from({ length: 23 }, (_, i) => ({ id: `synthetic-${i}`, case_title: i >= 21 ? `Synthetic Imported ${i}` : `Synthetic Manual ${i}`,
        category: i === 0 ? 'pre_litigation' : 'court_case', court_imported: i >= 21,
        case_type: 'SYNTHETIC', case_number: String(i), cnr_number: i === 1 ? 'ODHC010000012025' : null,
        created_at: '2026-12-21T00:00:00Z', status: 'open', client_name: 'Synthetic Client', advocate_name: 'Synthetic Reviewer' }));
      await context.addInitScript(user => { localStorage.setItem('auth_token', 'SYNTHETIC-OFFLINE-TOKEN'); localStorage.setItem('user_details', JSON.stringify(user)); }, user);
      const page = await context.newPage(), errors = [], requests = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const request = route.request(), url = new URL(request.url());
        if (url.pathname.startsWith('/api/')) {
          assert.ok(['GET', 'OPTIONS', 'HEAD'].includes(request.method()), 'No writes expected');
          const reply = data => route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
          if (url.pathname === '/api/users/me/') return reply(user);
          if (url.pathname === '/api/cases/cases/') {
            requests.push(url);
            const second = url.searchParams.get('page') === '2';
            return reply({ count: cases.length, next: second ? null : origin + '/api/cases/cases/?page=2', results: second ? cases.slice(20) : cases.slice(0, 20) });
          }
          if (/\/api\/firms\/[\w-]+\/$/.test(url.pathname)) return reply({ id: user.firm, firm_name: 'Synthetic Firm', is_active: true, subscription_type: 'enterprise', subscription_status: { can_access: true, status: 'active' } });
          return reply({ count: 0, results: [], next: null, unread_count: 0 });
        }
        return url.origin === origin ? route.continue() : route.abort();
      });
      await page.goto(`${origin}/${portal}/cases`, { waitUntil: 'domcontentloaded' });
      const tabs = page.getByRole('navigation', { name: 'Case categories', exact: true });
      const imported = tabs.getByRole('link', { name: 'Imported Cases 2', exact: true });
      await imported.waitFor({ timeout: 60000 });
      assert.equal(await tabs.getByRole('link', { name: 'All Matters 23', exact: true }).getAttribute('aria-current'), 'page');
      await imported.click();
      await page.waitForURL(`**/${portal}/cases?category=imported`);
      await page.getByRole('cell', { name: /Synthetic Imported 21/ }).waitFor();
      assert.equal(await imported.getAttribute('aria-current'), 'page');
      assert.equal(await page.getByRole('cell', { name: /Synthetic Manual/ }).count(), 0);
      assert.equal(await page.getByRole('cell', { name: /Synthetic Imported/ }).count(), 2);
      await page.reload();
      await page.getByRole('cell', { name: /Synthetic Imported 21/ }).waitFor();
      await tabs.getByRole('link', { name: 'Pre-Litigation 1', exact: true }).click();
      await page.getByRole('cell', { name: /Synthetic Manual 0/ }).waitFor();
      assert.equal(await page.getByRole('cell', { name: /Synthetic Imported/ }).count(), 0);
      await tabs.getByRole('link', { name: 'Court Cases 22', exact: true }).click();
      await page.getByRole('cell', { name: /Synthetic Manual 1\b/ }).waitFor();
      assert.equal(await page.getByRole('cell', { name: /Synthetic Manual 0\b/ }).count(), 0);
      assert.ok(requests.some(url => url.searchParams.get('page') === '2'), 'Counts include later API pages');
      if (role === 'advocate') assert.ok(requests.every(url => url.searchParams.get('assigned_to_me') === 'true'), 'Keep assigned-user scope');
      assert.deepEqual(errors, []);
      console.log(`PASS ${portal}: imported-only toggle, full counts, URL reload and existing categories`);
      await context.close();
    }
  } finally { await browser.close(); }
}
main().catch(error => { console.error(error.stack); process.exitCode = 1; });
