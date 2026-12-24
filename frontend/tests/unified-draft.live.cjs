/* Actual local AntLegal + DocuMind + isolated Django API; synthetic records only. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const browser = await chromium.launch({ headless: true,
    ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  try {
    const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
    await context.addInitScript(actor => { localStorage.setItem('auth_token', actor.token); localStorage.setItem('user_details', JSON.stringify(actor.user)); }, input.actor);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', error => errors.push(error.message));
    let draftId;
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        const response = await route.fetch({ url: input.api_url + url.pathname + url.search,
          headers: { ...request.headers(), host: new URL(input.api_url).host } });
        if (url.pathname.endsWith('/ensure-case-draft/') && response.ok()) draftId = (await response.json()).id;
        return route.fulfill({ response });
      }
      if (['http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:3000', 'http://127.0.0.1:3001'].includes(url.origin)) return route.continue();
      return route.abort();
    });
    const target = 'http://localhost:3000/advocate/cases/' + input.case_id + '?tab=Drafting';
    await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 90000 });
    const frame = page.frameLocator('iframe[title="DocuMind shared draft"]');
    const note = frame.locator('[data-node-id="unified-note"] [data-node-editor="true"]');
    await note.waitFor({ timeout: 90000 });
    assert.match(await note.textContent(), /Synthetic saved work before sharing/);
    assert.equal(await page.locator('iframe[title="Docu Mind Editor"]').count(), 0);
    const initialSrc = await page.locator('iframe[title="DocuMind shared draft"]').getAttribute('src');
    const api = async (suffix = '', options = {}) => context.request.fetch(input.api_url + '/api/documents/annotation-shares/' + draftId + '/' + suffix,
      { ...options, headers: { Authorization: 'Token ' + input.actor.token } });
    const initial = await (await api()).json();
    assert.equal(initial.recipients.length, 0);
    await frame.getByRole('button', { name: 'Version History', exact: true }).click();
    const panel = frame.getByRole('complementary', { name: 'Version history', exact: true });
    await panel.getByRole('button', { name: 'Refresh history', exact: true }).waitFor();
    await panel.getByText('Previous saved case workspace', { exact: true }).waitFor();
    const directory = path.resolve(__dirname, '../../docs/screenshots/unified-draft');
    fs.mkdirSync(directory, { recursive: true });
    await page.screenshot({ path: path.join(directory, '01-first-open-shared-history.png') });
    await panel.getByRole('button', { name: 'Close version history' }).click();
    // Recover an older browser-only workspace explicitly, retaining the server baseline.
    process.stderr.write('CHECK: seeding old browser workspace\n');
    await frame.locator('body').evaluate(async (_body, { snapshot, caseId }) => {
      await new Promise((resolve, reject) => {
        const deadline = setTimeout(() => reject(new Error('Browser workspace seed timed out')), 5000);
        const opened = indexedDB.open('document-intelligence-mobile', 3);
        opened.onerror = () => reject(opened.error);
        opened.onupgradeneeded = () => { if (!opened.result.objectStoreNames.contains('workspaces')) opened.result.createObjectStore('workspaces', { keyPath: 'workspaceId' }); };
        opened.onsuccess = () => {
          const database = opened.result;
          const transaction = database.transaction('workspaces', 'readwrite');
          transaction.objectStore('workspaces').put({ ...snapshot, workspaceId: 'workspace-case-' + caseId,
            updatedAt: new Date(Date.now() + 1000).toISOString(),
            nodes: snapshot.nodes.map(node => ({ ...node, text: 'Synthetic recovered browser work' })) });
          transaction.oncomplete = () => { clearTimeout(deadline); database.close(); resolve(); };
          transaction.onerror = () => { database.close(); reject(transaction.error); };
        };
      });
    }, { snapshot: initial.workspace_snapshot, caseId: input.case_id });
    await page.reload({ waitUntil: 'domcontentloaded' });
    process.stderr.write('CHECK: waiting for recovery action\n');
    await frame.getByRole('button', { name: 'Recover previous workspace', exact: true }).click({ timeout: 60000 });
    process.stderr.write('CHECK: waiting for recovered text\n');
    await note.filter({ hasText: 'Synthetic recovered browser work' }).waitFor({ timeout: 30000 });
    const recoveredHistory = await (await api('versions/')).json();
    assert.ok(recoveredHistory.results.length >= 2, 'recovery preserves the earlier server version');
    await frame.getByRole('button', { name: /^Share/ }).first().click();
    await page.getByRole('dialog').getByRole('button', { name: /close/i }).click();
    const detail = await (await api()).json();
    const granted = await api('recipients/', { method: 'PUT', data: { revision: detail.revision,
      recipients: [{ user_id: input.viewer_id, access: 'view' }] } });
    assert.equal(granted.status(), 200);
    assert.equal(await page.locator('iframe[title="DocuMind shared draft"]').getAttribute('src'), initialSrc);
    await note.fill('Synthetic edit saved after sharing');
    let saved = false;
    for (let i = 0; i < 100; i++) {
      const current = await (await api()).json();
      if (current.workspace_snapshot.nodes.some(node => String(node.text).includes('saved after sharing'))) { saved = true; break; }
      await delay(150);
    }
    assert.ok(saved, 'changes save without clicking Share again');
    const oldId = draftId;
    await page.reload({ waitUntil: 'domcontentloaded' });
    await note.waitFor({ timeout: 60000 });
    assert.match(await note.textContent(), /saved after sharing/);
    assert.equal(draftId, oldId);
    assert.equal(await page.locator('iframe[title="DocuMind shared draft"]').getAttribute('src'), initialSrc);
    assert.deepEqual(errors, []);
    await context.close();
    process.stdout.write('PASS: first opening, sharing, autosave and reopening use one viewer and history\n');
  } finally { await browser.close(); }
}
main().catch(error => { process.stderr.write(String(error.stack || error)); process.exitCode = 1; });
