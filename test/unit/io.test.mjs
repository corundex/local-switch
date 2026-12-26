import test from 'node:test';
import assert from 'node:assert/strict';
import { exportData, importData, merge } from '../../src/io.js';
import { compile } from '../../src/compile.js';
import { checkServer } from '../../src/server-check.js';
import { normalize } from '../../src/model.js';

const state = () => normalize({ groups: [{ id: 'g', name: 'Shop', rules: [{ url: 'https://a.com/', headers: [
  { name: 'Authorization', value: 'Bearer secret' }, { name: 'X-Api-Key', value: '{{key}}' }, { name: 'X-Env', value: 'dev' }] }] }], values: [{ name: 'key', value: 'k1' }] });

test('an export has no secrets unless asked', () => {
  const { data, removed } = exportData(state());
  assert.equal(removed, 2);
  assert.ok(!/secret|k1/.test(JSON.stringify(data)));
  assert.deepEqual(data.groups[0].rules[0].headers.map((h) => h.value), ['', '{{key}}', 'dev']);
  assert.ok(JSON.stringify(exportData(state(), { secrets: true }).data).includes('Bearer secret'));
});
test('importing our own export: switched off, new ids, existing values stay', () => {
  const s = state();
  merge(s, importData(JSON.stringify(exportData(s, { secrets: true }).data)));
  assert.equal(s.groups.length, 2);
  assert.equal(s.groups[1].enabled, false);
  assert.notEqual(s.groups[1].id, s.groups[0].id);
  assert.deepEqual(s.values.map((v) => v.value), ['k1']);
});
test('importing ModHeader profiles', () => {
  const r = importData(JSON.stringify([
    { title: 'A', headers: [{ enabled: true, name: 'X', value: '1' }, { enabled: false, name: 'Y', value: '2' }], respHeaders: [{ enabled: true, name: 'Z', value: '3' }], urlFilters: [{ enabled: true, urlRegex: 'a\\.com' }] },
    { title: 'B', headers: [{ enabled: true, name: 'X', value: '1' }] }]));
  assert.equal(r.source, 'ModHeader');
  assert.deepEqual(r.groups[0].rules[0].headers.map((h) => [h.name, h.on, h.enabled]), [['X', 'request', true], ['Y', 'request', false], ['Z', 'response', true]]);
  assert.match(r.notes[0], /"B" had no address filter/);
  for (const g of r.groups) { assert.equal(g.enabled, false); g.enabled = true; }
  assert.equal(compile(normalize({ groups: r.groups })).problems.filter((p) => p.level === 'error').length, 0);
});
test('wrong files are refused', () => {
  assert.throws(() => importData('nope'), /not valid JSON/);
  assert.throws(() => importData('{"a":1}'), /not a LocalSwitch/);
});
test('server check explains each answer', async () => {
  const ask = async (fetcher) => (await checkServer('http://localhost:1/x', { fetcher })).at(-1);
  assert.equal((await ask(async () => ({ ok: true, status: 204 }))).level, 'good');
  assert.match((await ask(async () => ({ ok: false, status: 404 }))).title, /OPTIONS with 404/);
  assert.match((await ask(async () => ({ type: 'opaqueredirect' }))).title, /redirects OPTIONS/);
  assert.match((await ask(async () => { throw new TypeError('x'); })).title, /Nothing answers/);
});
