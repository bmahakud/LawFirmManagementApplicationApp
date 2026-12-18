const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');

function load(fetcher) {
  const source = fs.readFileSync(__dirname + '/fetch.ts', 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  const errors = [];
  vm.runInNewContext(code, { exports, Headers, FormData, fetch: fetcher,
    console: { error: (...args) => errors.push(args) },
    require: () => ({ API_BASE_URL: 'http://localhost:8000' }) });
  return { customFetch: exports.customFetch, errors };
}

test('canceled notification requests reject without logging a console error', async () => {
  const controller = new AbortController();
  const { customFetch, errors } = load((url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
  }));
  const pending = customFetch('/api/documents/annotation-shares/notifications/', { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(errors.length, 0);
});

test('custom cancellation reasons propagate without logging', async () => {
  const controller = new AbortController();
  const reason = new Error('Component unmounted');
  controller.abort(reason);
  const { customFetch, errors } = load(async () => { throw reason; });
  await assert.rejects(customFetch('/api/notifications/', { signal: controller.signal }), error => error === reason);
  assert.equal(errors.length, 0);
});

test('real network failures still reject and are logged', async () => {
  const failure = new TypeError('Failed to fetch');
  const { customFetch, errors } = load(async () => { throw failure; });
  await assert.rejects(customFetch('/api/dashboard/'), error => error === failure);
  assert.equal(errors.length, 1);
  assert.match(errors[0].join(' '), /Failed to fetch/);
});
