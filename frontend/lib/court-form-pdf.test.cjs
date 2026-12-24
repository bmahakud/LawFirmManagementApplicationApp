const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(network, token = 'synthetic-test-token') {
 const options = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 };
 const api = {};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/api.ts', 'utf8'), { compilerOptions: options }).outputText, { exports: api, process: { env: {} } });
 const fetchModule = {};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/fetch.ts', 'utf8'), { compilerOptions: options }).outputText, {
  exports: fetchModule, require: () => api, Headers, FormData, window: {}, localStorage: { getItem: () => token }, fetch: network, console
 });
 const exports = {};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/court-form-pdf.ts', 'utf8'), { compilerOptions: options }).outputText, { exports, Error, require: name => name === './api' ? api : fetchModule });
 return exports;
}
test('real authenticated client sends token, revision and cancellation signal; returns PDF bytes', async () => {
 const signal = new AbortController().signal;
 const service = load(async (url, init) => {
  assert.ok(url.endsWith('/api/documents/filled-court-forms/synthetic/pdf/?revision=2026-12-24T08%3A32%3A17Z'));
  assert.equal(init.headers.get('Authorization'), 'Token synthetic-test-token');
  assert.equal(init.headers.get('Accept'), '*/*');
  assert.equal(init.cache, 'no-store');
  assert.equal(init.signal, signal);
  return new Response('%PDF-1.4\nsynthetic', { headers: { 'Content-Type': 'application/pdf' } });
 });
 assert.equal(await (await service.loadCourtFormPdf('synthetic', '2026-12-24T08:32:17Z', signal)).text(), '%PDF-1.4\nsynthetic');
});
for (const [status, message] of [[401, /session has expired/], [403, /permission/], [404, /unavailable/], [500, /try again/]]) {
 test(`HTTP ${status} produces actionable preview error`, async () => {
  await assert.rejects(load(async () => new Response('{}', { status, headers: { 'content-type': 'application/json' } })).loadCourtFormPdf('synthetic', ''), message);
 });
}
test('rejects login/error HTML returned as success', async () => {
 await assert.rejects(load(async () => new Response('<html>Login</html>', { headers: { 'Content-Type': 'text/html' } })).loadCourtFormPdf('synthetic', ''), /did not return a PDF/);
});
test('aborted PDF requests propagate without becoming document data', async () => {
 const signal = new AbortController().signal;
 const error = new DOMException('Cancelled', 'AbortError');
 await assert.rejects(load(async () => { throw error; }).loadCourtFormPdf('synthetic', '', signal), value => value === error);
});
