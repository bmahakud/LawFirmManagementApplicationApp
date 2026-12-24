// Uses only synthetic server-rendered HTML from the isolated Django test.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
let playwright;
try { playwright = require('playwright'); }
catch { playwright = require(path.resolve(__dirname, '../../../Document-Mindmap/node_modules/playwright')); }
(async () => {
 const exports = {};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../lib/court-form-html.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports, URL, Error, require: () => ({}) });
 const html = exports.courtFormHtmlDocument(fs.readFileSync(0, 'utf8'), 'https://backend.example.invalid/api/documents/filled-court-forms/synthetic/docx_html/');
 const browser = await playwright.chromium.launch({ headless: true, ...(process.platform === 'darwin' ? { executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' } : {}) });
 try {
  const page = await browser.newPage();
  page.on('pageerror', error => console.error('Form script:', error.message));
  await page.route('**/*', route => route.abort());
  await page.route('http://court-form-test.invalid/', route => route.fulfill({ contentType: 'text/html', body: '<iframe title="Synthetic court form" sandbox="allow-scripts allow-modals"></iframe>' }));
  await page.goto('http://court-form-test.invalid/');
  await page.evaluate(html => {
   window.received = [];
   const frame = document.querySelector('iframe');
   window.addEventListener('message', event => { if (event.source === frame.contentWindow && event.origin === 'null') window.received.push(event.data); });
   frame.srcdoc = html;
  }, html);
  const frame = page.frameLocator('iframe');
  await frame.locator('[data-field="applicant_name"]').waitFor();
  await frame.locator('body').evaluate(() => new Promise(resolve => { if (document.readyState === 'complete') resolve(); else window.addEventListener('load', resolve, { once: true }); }));
  await frame.locator('[data-field="applicant_name"]').fill('Updated synthetic applicant');
  await page.evaluate(() => document.querySelector('iframe').contentWindow.postMessage({ type: 'GET_COURT_FORM_VALUES', requestId: 'synthetic-save' }, '*'));
  await page.waitForFunction(() => window.received.some(message => message.type === 'COURT_FORM_VALUES' && message.requestId === 'synthetic-save'));
  const snapshot = await page.evaluate(() => window.received.find(message => message.requestId === 'synthetic-save'));
  assert.equal(snapshot.values.applicant_name, 'Updated synthetic applicant');
  assert.equal(await frame.locator('body').evaluate(() => { try { void window.parent.localStorage; return false; } catch { return true; } }), true);
  console.log('PASS: form renders, edits, returns save values and isolates parent credentials.');
 } finally { await browser.close(); }
})().catch(error => { console.error(error.stack); process.exit(1); });
