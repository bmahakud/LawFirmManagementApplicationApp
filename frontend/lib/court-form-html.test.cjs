const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function load(fetcher) {
  const exports = {};
  const api = { API_BASE_URL: 'https://backend.example.invalid', API: { DOCUMENTS: { FILLED_COURT_FORMS: { DOCX_HTML: id => `/api/documents/filled-court-forms/${id}/docx_html/` } } } };
  vm.runInNewContext(ts.transpileModule(fs.readFileSync(__dirname + '/court-form-html.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports, URL, Error, require: name => name === './api' ? api : { customFetch: fetcher } });
  return exports;
}
test('loads protected HTML through authenticated client and preserves backend assets', async () => {
  const signal = new AbortController().signal;
  let called = false;
  const service = load(async (url, options) => {
    called = true;
    assert.equal(url, '/api/documents/filled-court-forms/test/docx_html/');
    assert.equal(options.signal, signal);
    assert.equal(options.cache, 'no-store');
    assert.equal(options.headers.Accept, 'text/html');
    return new Response('<html><head></head><body><img src="/media/signature.png"></body></html>', { headers: { 'content-type': 'text/html' } });
  });
  const html = await service.loadCourtFormHtml('test', 'https://frontend.example.invalid', signal);
  assert.equal(called, true);
  assert.match(html, /<head><base href="https:\/\/backend.example.invalid\/api\/documents\/filled-court-forms\/test\/docx_html\/">/);
});
for (const [status, message] of [[401, /session has expired/], [403, /permission/], [404, /unavailable/], [500, /try again/]]) {
  test(`HTTP ${status} produces an actionable error`, async () => {
    await assert.rejects(load(async () => new Response('', { status })).loadCourtFormHtml('test', 'http://localhost'), message);
  });
}
test('rejects non-HTML success responses and propagates cancellation', async () => {
  await assert.rejects(load(async () => new Response('{}')).loadCourtFormHtml('test', 'http://localhost'), /did not return a court form/);
  const error = new DOMException('Cancelled', 'AbortError');
  await assert.rejects(load(async () => { throw error; }).loadCourtFormHtml('test', 'http://localhost'), value => value === error);
});
test('base URL is escaped and executable URL schemes are rejected', () => {
  const service = load();
  assert.match(service.courtFormHtmlDocument('<p>Form</p>', 'https://court.invalid/?a=1&b=2'), /a=1&amp;b=2/);
  assert.throws(() => service.courtFormHtmlDocument('', 'javascript:alert(1)'), /Invalid court form source/);
});
