// Real frontend fetch service against disposable local Django HTTP server.
// Only synthetic test credentials arrive on stdin and are never printed.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
(async () => {
 const input = JSON.parse(fs.readFileSync(0, 'utf8'));
 assert.ok(['localhost', '127.0.0.1'].includes(new URL(input.api_url).hostname));
 const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 };
 const api = {};
 const compile = file => ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '../lib', file), 'utf8'), { compilerOptions: options }).outputText;
 vm.runInNewContext(compile('api.ts'), { exports: api, process: { env: { NEXT_PUBLIC_API_BASE_URL: input.api_url } } });
 const fetchModule = {};
 let token = input.token;
 let requests = 0;
 vm.runInNewContext(compile('fetch.ts'), {
  exports: fetchModule, require: () => api, Headers, FormData, window: {}, localStorage: { getItem: () => token }, console,
  fetch: async (url, config) => {
   assert.equal(new URL(url).origin, new URL(input.api_url).origin);
   assert.equal(config.headers.get('Accept'), '*/*');
   requests++;
   return fetch(url, config);
  }
 });
 const exports = {};
 vm.runInNewContext(compile('court-form-pdf.ts'), { exports, Error, require: name => name === './api' ? api : fetchModule });
 const blob = await exports.loadCourtFormPdf(input.id, '2026-12-24T08:32:17.746303Z');
 const bytes = Buffer.from(await blob.arrayBuffer());
 assert.equal(bytes.subarray(0, 5).toString(), '%PDF-');
 assert.ok(bytes.length > 100);
 token = null;
 await assert.rejects(exports.loadCourtFormPdf(input.id, ''), /session has expired/);
 assert.equal(requests, 2);
 // Feed the actual HTTP response bytes into the existing local browser rendering test.
 const { spawnSync } = require('node:child_process');
 const browser = spawnSync(process.execPath, ['tests/court-form-pdf.browser.cjs'], { cwd: path.resolve(__dirname, '..'), input: bytes, encoding: 'utf8', timeout: 60000 });
 assert.equal(browser.status, 0, browser.stderr);
 console.log('PASS: real authenticated frontend fetch to Django, PDF bytes, browser render/download, and anonymous rejection.');
})().catch(error => { console.error(error.message); process.exit(1); });
