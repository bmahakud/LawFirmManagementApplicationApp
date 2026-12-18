const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');

function load(fetcher) {
  const source = fs.readFileSync(__dirname + '/fetch-all-pages.ts', 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const exports = {};
  vm.runInNewContext(code, { exports, URL, Set, Error, require: () => ({ customFetch: fetcher }) });
  return exports.fetchAllPages;
}

test('loads all 33 users despite a fixed 20-row API page and an internal-host next URL', async () => {
  const requested = [];
  const fetchAll = load(async path => {
    requested.push(path);
    return { ok: true, json: async () => path.includes('page=2')
      ? { count: 33, results: Array.from({ length: 13 }, (_, i) => ({ id: i + 20 })), next: null }
      : { count: 33, results: Array.from({ length: 20 }, (_, i) => ({ id: i })), next: 'http://127.0.0.1:8000/api/users/?page=2&user_type=super_admin' } };
  });
  const records = await fetchAll('/api/users/?user_type=super_admin');
  assert.equal(records.length, 33);
  assert.equal(records[32].id, 32);
  assert.equal(requested[1], '/api/users/?page=2&user_type=super_admin');
});

test('supports unpaginated endpoints and rejects failed or looping pages', async () => {
  assert.equal((await load(async () => ({ ok: true, json: async () => [{ id: 1 }] }))('/users/')).length, 1);
  await assert.rejects(load(async () => ({ ok: false }))('/users/'), /complete directory/);
  await assert.rejects(load(async () => ({ ok: true, json: async () => ({ results: [], next: '/users/' }) }))('/users/'), /repeated/);
});
