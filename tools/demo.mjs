// The extension with invented data, for pictures
import fs from 'node:fs';
import path from 'node:path';
import { launch } from '../test/lab/launch.mjs';
export const root = path.resolve(import.meta.dirname, '..');

export async function openDemo(name, options) {
  const dir = path.join(root, 'test/.tmp', name);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ['src', 'icons']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  m.host_permissions = ['*://*/*']; delete m.optional_host_permissions; // no permission prompt in the pictures
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));

  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = `${enc({ alg: 'none' })}.${enc({ sub: 'demo', exp: Math.floor(Date.now() / 1000) + 45 * 60 + 20 })}.demo`;
  const h = (name, value, enabled = true) => ({ name, value, enabled, on: 'request', op: 'set' });
  const group = (name, enabled, pages, rules) => ({ id: name, name, enabled, pages, rules });
  const api = { name: 'API', enabled: true, match: 'prefix', url: 'https://shop.example/api/', redirect: { enabled: true, to: 'http://localhost:3000/api/' }, headers: [h('Authorization', 'Bearer {{token}}'), h('X-User-Id', '1042'), h('X-Debug', '1', false)] };
  const script = { name: 'Main script', enabled: true, match: 'wildcard', url: 'https://shop.example/static/main.*.js', redirect: { enabled: true, to: 'http://localhost:3000/main.js' }, headers: [] };
  const state = { enabled: true, values: [{ name: 'token', value: jwt }, { name: 'api-key', value: 'demo-key' }],
    groups: [group('Shop, local', true, ['shop.example'], [api, script]), group('Shop, staging', false, [], [{ ...api, name: 'Staging API', redirect: { enabled: true, to: 'https://staging.shop.example/api/' } }]), group('Admin panel', false, [], [api, script, { ...script, name: 'Styles' }])] };

  const b = await launch(dir, options);
  await b.worker.evaluate((state) => chrome.storage.local.set({ state }), state);
  return b;
}
