/* Real AntLegal + DocuMind iframes + Django HTTP. Test credentials arrive on stdin.
 * No API fixture responses, no external service calls, no production records.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright'));
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function main() {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const browser = await chromium.launch({ headless: true,
    ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
  const artifacts = path.resolve(__dirname, '../../docs/screenshots/shared-version-history');
  fs.mkdirSync(artifacts, { recursive: true });
  const contexts = [], errors = [], sessions = [];
  const base = input.api_url + '/api/documents/annotation-shares/' + input.share_id + '/';
  async function poll(fn, label) {
    for (let i = 0; i < 100; i++) { if (await fn()) return; await delay(150); }
    throw new Error('Timed out: ' + label);
  }
  async function setup(role) {
    const actor = input.actors[role];
    const context = await browser.newContext({ viewport: { width: 1700, height: 1100 }, timezoneId: 'Asia/Kolkata' });
    contexts.push(context);
    await context.addInitScript(actor => { localStorage.setItem('auth_token', actor.token); localStorage.setItem('user_details', JSON.stringify(actor.user)); }, actor);
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(role + ': ' + error.message));
    let hold = null;
    const failedRequests = [];
    await page.route('**/*', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname.startsWith('/api/')) {
        if (hold && request.method() === 'PUT' && url.pathname.endsWith('/workspace/')) {
          const gate = hold; hold = null; gate.started(); await gate.wait;
        }
        const response = await route.fetch({ url: input.api_url + url.pathname + url.search,
          headers: { ...request.headers(), host: new URL(input.api_url).host } });
        if (response.status() >= 400) failedRequests.push({ path: url.pathname, status: response.status() });
        return route.fulfill({ response });
      }
      if (['http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:3000', 'http://127.0.0.1:3001'].includes(url.origin)) return route.continue();
      return route.abort();
    });
    const ownerPortal = actor.user.user_type === 'super_admin' ? 'super-admin' : actor.user.user_type === 'admin' ? 'firm-admin' : 'advocate';
    const ownerNeedsRedirect = role === 'owner' && ownerPortal !== 'advocate';
    const url = role === 'owner' && !ownerNeedsRedirect ? `/advocate/cases/${input.case_id}?tab=Drafting&sharedDraft=${input.share_id}` : `/shared-annotations/${input.share_id}`;
    await page.goto('http://localhost:3000' + url, { waitUntil: 'domcontentloaded', timeout: 120000 });
    if (ownerNeedsRedirect) await page.waitForURL(`**/${ownerPortal}/cases/${input.case_id}?tab=Drafting&sharedDraft=${input.share_id}`);
    const iframe = page.frameLocator('iframe[title="DocuMind shared draft"]');
    await iframe.locator('[data-node-id="history-note"]').waitFor({ timeout: 90000 });
    const node = iframe.locator('[data-node-id="history-note"] [data-node-editor="true"]');
    const session = { page, iframe, node, context, role, failedRequests,
      api: async (suffix = '', options = {}) => context.request.fetch(base + suffix, { ...options, headers: { Authorization: 'Token ' + actor.token } }),
      holdNextSave() {
        let release, started;
        const began = new Promise(resolve => { started = resolve; });
        const wait = new Promise(resolve => { release = resolve; });
        hold = { started, wait }; return { began, release };
      },
    };
    sessions.push(session); return session;
  }
  try {
    const owner = await setup('owner');
    const editor = await setup('editor');
    const viewer = await setup('viewer');
    const commenter = await setup('commenter');
    for (const actor of [owner, editor]) await actor.iframe.getByRole('button', { name: 'Version History', exact: true }).waitFor({ timeout: 90000 });
    for (const actor of [viewer, commenter]) assert.equal(await actor.iframe.getByRole('button', { name: 'Version History', exact: true }).count(), 0);
    await owner.iframe.getByRole('button', { name: 'Version History', exact: true }).click();
    let panel = owner.iframe.getByRole('complementary', { name: 'Version history', exact: true });
    async function assertDockHeight(locator) {
      const dock = await locator.boundingBox();
      const body = await owner.iframe.locator('.viewer-content-layout').boundingBox();
      assert.ok(dock && body && Math.abs(dock.y - body.y) < 2 && Math.abs(dock.height - body.height) < 2, 'panel fills content height');
    }
    await assertDockHeight(panel);
    await panel.getByRole('button', { name: 'Load older versions', exact: true }).click();
    await poll(async () => await panel.locator('.sh-version').count() >= 23, 'all pages of history');
    await panel.getByRole('button', { name: 'Close version history' }).click();
    process.stdout.write('PASS: four role controls and history beyond 20 saved versions\n');
    await owner.iframe.getByRole('button', { name: 'Highlight View', exact: true }).click();
    const highlights = owner.iframe.getByRole('complementary', { name: 'Highlight View', exact: true });
    await assertDockHeight(highlights);
    assert.equal(await owner.iframe.locator('.mobile-left-popup-backdrop').count(), 0);
    const columns = await owner.iframe.locator('.viewer-content-layout').evaluate(root => {
      const highlight = root.querySelector('.viewer-highlights-dock').getBoundingClientRect();
      const pdf = root.querySelector('.mobile-pdf-pane').getBoundingClientRect();
      const workspace = root.querySelector('.mobile-workspace-pane').getBoundingClientRect();
      return { ordered: highlight.right <= pdf.left + 2 && pdf.right <= workspace.left + 2,
        usable: pdf.width > 250 && workspace.width > 250,
        blurred: [...root.querySelectorAll('.mobile-pdf-pane,.mobile-workspace-pane')].some(el => getComputedStyle(el).filter !== 'none') };
    });
    assert.ok(columns.ordered && columns.usable && !columns.blurred, 'three usable columns without blur');
    await highlights.getByRole('textbox', { name: 'Search highlights', exact: true }).fill('Synthetic');
    await owner.page.screenshot({ path: path.join(artifacts, '03-docked-highlights.png') });
    await highlights.getByRole('button', { name: 'Close', exact: true }).click();
    await owner.iframe.getByRole('button', { name: 'More Options', exact: true }).click();
    const settings = owner.iframe.getByRole('complementary', { name: 'Workspace settings', exact: true });
    await assertDockHeight(settings);
    assert.equal(await owner.iframe.locator('.mobile-modal-backdrop').count(), 0);
    await owner.page.screenshot({ path: path.join(artifacts, '04-docked-settings.png') });
    await settings.getByRole('button', { name: 'Close settings', exact: true }).click();
    process.stdout.write('PASS: full-height history/settings and docked highlights with usable PDF/workspace\n');


    await owner.node.fill('Synthetic owner accepted edit');
    await poll(async () => String((await (await owner.api()).json()).workspace_snapshot.nodes[0].text).includes('owner accepted edit'), 'owner autosave');
    await poll(async () => (await editor.node.textContent()).includes('owner accepted edit'), 'remote editor sync');
    await editor.node.fill('Synthetic editor accepted edit');
    await poll(async () => String((await (await owner.api()).json()).workspace_snapshot.nodes[0].text).includes('editor accepted edit'), 'editor autosave');
    await poll(async () => (await owner.node.textContent()).includes('editor accepted edit'), 'owner receives collaborator edit');
    await owner.iframe.getByRole('button', { name: 'Version History', exact: true }).click();
    panel = owner.iframe.getByRole('complementary', { name: 'Version history', exact: true });
    await panel.waitFor({ state: 'visible' });
    const edited = panel.locator('.sh-version').filter({ hasText: 'Synthetic Editor' }).first();
    await edited.click();
    const comparison = panel.getByRole('region', { name: 'Saved version comparison' });
    await comparison.locator('.sh-change').first().waitFor();
    assert.match(await comparison.textContent(), /Edited note/);
    assert.match(await comparison.textContent(), /Previous text/);
    assert.match(await comparison.textContent(), /Saved text/);
    assert.doesNotMatch(await comparison.textContent(), /history-note|sourceAnchorId|workspaceId|imageUrl|\{"/);

    const inlineName = panel.locator('.sh-version-entry.is-selected').getByRole('form');
    await inlineName.waitFor();
    assert.equal(await panel.locator('.sh-comparison input[aria-label="Version name"]').count(), 0);
    await inlineName.getByLabel('Version name', { exact: true }).fill('Reviewed milestone');
    await panel.getByRole('button', { name: 'Save name', exact: true }).click();
    await panel.locator('.sh-version').filter({ hasText: 'Reviewed milestone' }).waitFor();
    await owner.page.screenshot({ path: path.join(artifacts, '00-editors-and-named-milestone.png') });
    await panel.getByLabel('Only named versions', { exact: true }).check();
    await poll(async () => await panel.locator('.sh-version').count() === 1, 'named version filter');
    await panel.getByLabel('Only named versions', { exact: true }).uncheck();
    await panel.getByRole('button', { name: 'Load older versions', exact: true }).click();
    await panel.locator('.sh-version').filter({ hasText: /v1 ·/ }).click();
    assert.equal(await owner.node.getAttribute('contenteditable'), null);
    await poll(async () => (await owner.node.textContent()).includes('Synthetic original text'), 'read-only past preview');
    const beforeShortcut = await (await owner.api()).json();
    await owner.page.keyboard.press('Control+z');
    await delay(900);
    const afterShortcut = await (await owner.api()).json();
    assert.equal(afterShortcut.revision, beforeShortcut.revision);
    assert.deepEqual(afterShortcut.workspace_snapshot, beforeShortcut.workspace_snapshot);
    await owner.page.screenshot({ path: path.join(artifacts, '01-owner-history-preview.png') });
    const selectedRow = panel.locator('.sh-version-entry.is-selected');
    assert.equal(await panel.locator('.sh-comparison').getByRole('button', { name: 'Restore this version', exact: true }).count(), 0);
    await selectedRow.getByRole('button', { name: 'Restore this version', exact: true }).click();
    await selectedRow.getByRole('group', { name: 'Confirm version restore', exact: true }).getByRole('button', { name: 'Confirm restore', exact: true }).click();
    await poll(async () => String((await (await owner.api()).json()).workspace_snapshot.nodes[0].text).includes('Synthetic original text'), 'server restoration');
    await panel.getByRole('button', { name: 'Close version history' }).click();
    await poll(async () => (await editor.node.textContent()).includes('Synthetic original text'), 'restoration sync to collaborator');
    process.stdout.write('PASS: real two-user edits, attribution, named filter, read-only preview and non-destructive restore\n');

    const independent = editor.holdNextSave();
    await editor.node.fill('Synthetic editor independent item');
    await independent.began;
    await owner.iframe.locator('[data-node-id="history-note-2"] [data-node-editor="true"]').fill('Synthetic owner other item');
    await poll(async () => (await (await owner.api()).json()).workspace_snapshot.nodes.some(n => n.id === 'history-note-2' && String(n.text).includes('owner other item')), 'owner independent item');
    independent.release();
    await poll(async () => {
      const nodes = (await (await owner.api()).json()).workspace_snapshot.nodes;
      return nodes.some(n => n.id === 'history-note' && String(n.text).includes('editor independent item')) && nodes.some(n => n.id === 'history-note-2' && String(n.text).includes('owner other item'));
    }, 'independent concurrent changes merged');
    assert.equal(await editor.iframe.getByRole('dialog', { name: 'Resolve simultaneous edits' }).count(), 0);
    await poll(async () => (await owner.node.textContent()).includes('editor independent item'), 'owner receives merged baseline');
    await poll(async () => (await editor.iframe.locator('[data-node-id="history-note-2"] [data-node-editor="true"]').textContent()).includes('owner other item'), 'editor receives merged baseline');
    process.stdout.write('PASS: independent concurrent edits merge automatically with both items preserved\n');

    const held = editor.holdNextSave();
    await editor.node.fill('Synthetic editor unsaved conflicting edit');
    await held.began;
    await owner.node.fill('Synthetic owner concurrent saved edit');
    await poll(async () => String((await (await owner.api()).json()).workspace_snapshot.nodes[0].text).includes('owner concurrent saved edit'), 'concurrent owner edit');
    held.release();
    const conflict = editor.iframe.getByRole('dialog', { name: 'Resolve simultaneous edits' });
    await conflict.waitFor({ timeout: 30000 });
    await editor.page.screenshot({ path: path.join(artifacts, '02-explicit-edit-conflict.png') });
    await conflict.getByRole('button', { name: 'Keep my item', exact: true }).first().click();
    // Resolve any secondary timestamp/layout conflict explicitly as well.
    const buttons = conflict.getByRole('button', { name: 'Keep my item', exact: true });
    for (let i = 0; i < await buttons.count(); i++) await buttons.nth(i).click();
    await conflict.getByRole('button', { name: 'Apply choices and resume saving', exact: true }).click();
    await poll(async () => String((await (await owner.api()).json()).workspace_snapshot.nodes[0].text).includes('editor unsaved conflicting edit'), 'resolved save');
    process.stdout.write('PASS: simultaneous same-item editing pauses for explicit resolution without dropping the saved collaborator version\n');

    const history = await (await owner.api('versions/')).json();
    const editorRow = history.results.find(item => item.author_id === String(input.actors.editor.user.id));
    assert.ok(editorRow);
    assert.equal((await viewer.api('versions/')).status(), 403);
    assert.equal((await commenter.api('versions/')).status(), 403);
    await editor.iframe.getByRole('button', { name: 'Version History', exact: true }).click();
    const editorPanel = editor.iframe.getByRole('complementary', { name: 'Version history', exact: true });
    await editorPanel.locator('.sh-version').first().waitFor();
    const detail = await (await owner.api()).json();
    const recipients = detail.recipients.filter(item => String(item.id) !== String(input.actors.editor.user.id)).map(item => ({ user_id: item.id, access: item.access }));
    const revoked = await owner.api('recipients/', { method: 'PUT', data: { revision: detail.revision, recipients } });
    assert.equal(revoked.status(), 200);
    await editorPanel.getByRole('button', { name: 'Refresh history', exact: true }).click();
    await editorPanel.waitFor({ state: 'hidden' });
    assert.equal((await editor.api('versions/' + editorRow.id + '/')).status(), input.actors.owner.user.user_type === 'advocate' ? 403 : 404);
    assert.deepEqual(errors, []);
    process.stdout.write('PASS: viewer/commenter privacy and immediate history removal after revoked access; no runtime errors\n');
  } catch (cause) {
    for (const actor of sessions) {
      try {
        const alerts = await actor.iframe.locator('[role="alert"]').allTextContents();
        process.stderr.write(actor.role + ' alerts: ' + JSON.stringify(alerts) + '\n');
        process.stderr.write(actor.role + ' failed requests: ' + JSON.stringify(actor.failedRequests.slice(-8)) + '\n');
        const present = await actor.iframe.locator('.sh-history').count();
        process.stderr.write(actor.role + ' history panels: ' + present + '\n');
        await actor.page.screenshot({ path: path.join(artifacts, 'failure-' + actor.role + '.png') });
      } catch {}
    }
    throw cause;
  } finally {
    for (const context of contexts) await context.close();
    await browser.close();
  }
}
main().catch(error => { process.stderr.write(String(error.stack || error)); process.exitCode = 1; });
