// The real extension in Chrome for Testing: npm run e2e (all parts at once) or node test/e2e.mjs editor|network|scripts|access [--shots]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { startServers, PROD_PORT, LOCAL_PORT } from './lab/servers.mjs';
import { launch } from './lab/launch.mjs';

const part = process.argv[2];
const root = path.resolve(import.meta.dirname, '..');
const shots = process.argv.includes('--shots') ? path.join(root, 'test/.tmp/shots') : null;
if (shots) fs.mkdirSync(shots, { recursive: true });

// Tests cannot click Chrome's permission prompt, so this copy gets site access at install.
function build(allSites) {
  const dir = path.join(root, 'test/.tmp', 'ext-' + part);
  fs.rmSync(dir, { recursive: true, force: true });
  for (const d of ['src', 'icons']) fs.cpSync(path.join(root, d), path.join(dir, d), { recursive: true });
  const m = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
  if (allSites) { m.host_permissions = ['*://*/*']; delete m.optional_host_permissions; }
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(m));
  return dir;
}

const servers = await startServers();
let failed = 0, passed = 0;
const check = async (name, fn) => {
  try { await fn(); passed++; console.log('ok   ' + name); } catch (e) { failed++; console.log(`FAIL ${name}\n     ${String(e.stack || e).split('\n').slice(0, 6).join('\n     ')}`); }
};
const PROD = `https://prod.test:${PROD_PORT}`, APIHOST = `https://api.prod.test:${PROD_PORT}`;

async function session(allSites) {
  const b = await launch(build(allSites));
  const errors = [];
  const editor = await b.context.newPage();
  editor.on('pageerror', (e) => errors.push(e.message));
  editor.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await editor.goto(`chrome-extension://${b.id}/src/editor.html`);
  await editor.setViewportSize({ width: 1280, height: 860 });
  for (const p of ['local-network-access', 'loopback-network', 'local-network']) await b.context.grantPermissions([p], { origin: PROD }).catch(() => {});
  const status = () => b.worker.evaluate(async () => (await chrome.storage.session.get('status')).status);
  // Waits until the background worker has applied the saved state.
  const settle = async (action) => {
    await new Promise((r) => setTimeout(r, 400)); // let earlier typing be saved first
    const before = (await status())?.at || 0;
    await action();
    let last = null;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 200));
      const now = await status();
      if (now?.at > before && now.at === last) return now;
      last = now?.at;
    }
    throw new Error('rules were not applied');
  };
  const setState = async (state) => { const s = await settle(() => b.worker.evaluate((state) => chrome.storage.local.set({ state }), state)); assert.equal(s.error, null); return s; };
  const visit = async (page = PROD + '/', call = null) => {
    servers.clear();
    const tab = await b.context.newPage();
    await tab.goto(page, { waitUntil: 'load' });
    const log = []; tab.on('console', (m) => log.push(m.text()));
    const result = call ? await tab.evaluate(async ([url, init]) => { try { const r = await fetch(url, init); return await r.json(); } catch (e) { return { failed: e.message }; } }, call) : await tab.evaluate(() => window.bundle);
    if (result?.failed) console.log('     ' + log.join('\n     '));
    await tab.close();
    return result;
  };
  return { ...b, editor, errors, status, settle, setState, visit };
}

const LOCAL = `http://localhost:${LOCAL_PORT}`;
const h = (name, value, more = {}) => ({ name, value, enabled: true, on: 'request', op: 'set', ...more });
const rule = (url, to, more = {}) => ({ enabled: true, match: 'prefix', url, redirect: { enabled: !!to, to: to || '' }, headers: [], ...more });
const st = (rules, group = {}, values = []) => ({ enabled: true, groups: [{ id: 'g', name: 'Shop local', enabled: true, pages: [], rules, ...group }], values });
const post = { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': 'page' }, body: '{}', credentials: 'include' };

const s = part === 'access' ? null : await session(true);

if (part === 'editor') {

await check('editor: create a group and a rule by typing, then the call reaches the local server', async () => {
  const e = s.editor;
  await e.getByRole('button', { name: 'Create the first group' }).click();
  await e.getByLabel('Group name').fill('Shop local');
  await e.getByRole('button', { name: 'Empty rule' }).click();
  await e.getByLabel('Address', { exact: true }).fill(PROD + '/api/');
  await e.getByLabel('Target address').fill(LOCAL + '/open/');
  await e.getByRole('button', { name: '+ Header' }).click();
  await e.getByLabel('Header name').fill('Authorization');
  await s.settle(() => e.getByLabel('Header value').fill('Bearer from-extension'));
  await new Promise((r) => setTimeout(r, 400));
  const r = await s.visit(undefined, [PROD + '/api/users?x=1', { headers: { authorization: 'Bearer page' } }]);
  assert.equal(r.from, 'local'); assert.equal(r.url, '/open/users?x=1'); assert.equal(r.headers.authorization, 'Bearer from-extension');
});
await check('editor: "Try an address" explains, "Check server" asks the server', async () => {
  const e = s.editor, box = e.locator('#try-result');
  await e.locator('#try').fill(PROD + '/api/users');
  await box.getByText(LOCAL + '/open/users').waitFor();
  await e.getByRole('button', { name: 'Check server' }).click();
  await box.getByText('also to OPTIONS (204)').waitFor();
  if (shots) await e.screenshot({ path: shots + '/editor-light.png' });
  await e.getByLabel('Target address').fill(LOCAL + '/api2/');
  await e.getByRole('button', { name: 'Check server' }).click();
  await box.getByText('It answers OPTIONS with 404').waitFor();
  await e.getByLabel('Target address').fill('http://localhost:4999/');
  await e.getByRole('button', { name: 'Check server' }).click();
  await box.getByText('Nothing answers at http://localhost:4999').waitFor();
  await e.locator('#try').fill(`http://prod.test:${PROD_PORT}/api/users`);
  await box.getByText('Your rule starts with https://').waitFor();
});
await check('editor: delete and undo', async () => {
  const e = s.editor;
  await e.locator('.rule-head').getByRole('button', { name: 'Delete' }).click();
  assert.equal(await e.locator('.rule').count(), 0);
  await e.getByRole('button', { name: 'Undo' }).click();
  assert.equal(await e.locator('.rule').count(), 1);
});

}
if (part === 'network') {
await check('cross-origin API, POST with credentials (Origin: null)', async () => {
  await s.setState(st([rule(APIHOST + '/v1/', LOCAL + '/open/')]));
  const r = await s.visit(undefined, [APIHOST + '/v1/me', post]);
  assert.equal(r.from, 'local'); assert.equal(r.method, 'POST');
});
await check('same with "Only on these pages"', async () => {
  await s.setState(st([rule(APIHOST + '/v1/', LOCAL + '/open/', { headers: [h('X-User-Id', '7')] })], { pages: ['prod.test'] }));
  const r = await s.visit(undefined, [APIHOST + '/v1/me', post]);
  assert.equal(r.from, 'local'); assert.equal(r.headers['x-user-id'], '7');
});
await check('a page outside the group is not touched', async () => {
  await s.setState(st([rule(PROD + '/api/', LOCAL + '/open/')], { pages: ['other.test'] }));
  assert.equal((await s.visit(undefined, [PROD + '/api/me', {}])).from, 'prod');
});
await check('headers without redirect, shared value, disabled header', async () => {
  await s.setState(st([rule(PROD + '/api/', null, { headers: [h('Authorization', 'Bearer {{token}}'), h('X-Off', '1', { enabled: false }), h('User-Agent', '', { op: 'remove' })] })], {}, [{ name: 'token', value: 'abc' }]));
  const r = await s.visit(undefined, [PROD + '/api/me', {}]);
  assert.equal(r.from, 'prod'); assert.equal(r.headers.authorization, 'Bearer abc'); assert.equal(r.headers['x-off'], undefined); assert.equal(r.headers['user-agent'], undefined);
});
}
if (part === 'scripts') {
await check('one script by wildcard', async () => {
  await s.setState(st([rule(PROD + '/static/*.js', LOCAL + '/dev/*.js', { match: 'wildcard' })]));
  assert.equal(await s.visit(), 'local');
});
await check('script on a page with CSP: blocked, then allowed by the group setting', async () => {
  const r = [rule(PROD + '/static/', LOCAL + '/static/')];
  await s.setState(st(r, { pages: ['prod.test'] }));
  assert.equal(await s.visit(PROD + '/csp'), undefined);
  await s.setState(st(r, { pages: ['prod.test'], relaxCsp: true }));
  assert.equal(await s.visit(PROD + '/csp'), 'local');
});
await check('regular expression with groups', async () => {
  await s.setState(st([rule(`^https://prod\\.test:${PROD_PORT}/api/v(\\d)/(.*)`, LOCAL + '/open/$2?v=$1', { match: 'regex' })]));
  assert.equal((await s.visit(undefined, [PROD + '/api/v2/me', {}])).url, '/open/me?v=2');
});
await check('target inside the same address: no endless redirect, header still set', async () => {
  await s.setState(st([rule(PROD + '/api/', PROD + '/api/v2/', { headers: [h('X-A', '1')] })]));
  const r = await s.visit(undefined, [PROD + '/api/me', {}]);
  assert.equal(r.url, '/api/v2/me'); assert.equal(r.headers['x-a'], '1');
});
await check('first rule wins, in Chrome too', async () => {
  await s.setState(st([rule(PROD + '/api/users/', LOCAL + '/open/first/'), rule(PROD + '/api/', LOCAL + '/open/second/')]));
  assert.equal((await s.visit(undefined, [PROD + '/api/users/5', {}])).url, '/open/first/5');
  assert.equal((await s.visit(undefined, [PROD + '/api/x', {}])).url, '/open/second/x');
});
await check('an unsupported expression is reported and does not stop the other rules', async () => {
  const status = await s.setState(st([rule(`^https://prod\\.test:${PROD_PORT}/(?!x)`, LOCAL + '/', { match: 'regex' }), rule(PROD + '/api/', LOCAL + '/open/')]));
  assert.equal(status.refused.length, 1);
  assert.equal((await s.visit(undefined, [PROD + '/api/me', {}])).from, 'local');
});
}
if (part === 'editor') {
await check('switching projects: "Only this" in the popup', async () => {
  const two = st([rule(PROD + '/api/', LOCAL + '/open/one/')]);
  two.groups.push({ id: 'h', name: 'Blog local', enabled: false, pages: [], rules: [rule(PROD + '/api/', LOCAL + '/open/two/')] });
  await s.setState(two);
  const popup = await s.context.newPage();
  popup.on('pageerror', (e) => s.errors.push('popup: ' + e.message));
  await popup.setViewportSize({ width: 340, height: 200 });
  await popup.goto(`chrome-extension://${s.id}/src/popup.html`);
  if (shots) await popup.screenshot({ path: shots + '/popup-light.png' });
  await s.settle(() => popup.locator('.group').nth(1).getByRole('button', { name: 'Only this' }).click());
  assert.equal((await s.visit(undefined, [PROD + '/api/me', {}])).url, '/open/two/me');
  await s.settle(() => popup.locator('#main input').click());
  assert.equal((await s.visit(undefined, [PROD + '/api/me', {}])).from, 'prod');
  assert.equal((await s.status()).count, 0);
  await s.setState(st([rule(PROD + '/api/', LOCAL + '/open/new/')], { name: 'Changed elsewhere' }));
  await popup.getByText('Changed elsewhere').waitFor();
  await s.settle(() => popup.locator('.group input').first().click());
  assert.equal(await s.worker.evaluate(async () => (await chrome.storage.local.get('state')).state.groups[0].name), 'Changed elsewhere');
  await popup.close();
});
await check('import ModHeader through the page', async () => {
  const file = path.join(root, 'test/.tmp/modheader.json');
  fs.writeFileSync(file, JSON.stringify([{ title: 'Staging', headers: [{ enabled: true, name: 'X-Env', value: 'staging' }], respHeaders: [], urlFilters: [{ enabled: true, urlRegex: `https://prod\\.test:${PROD_PORT}/api/.*` }], version: 2 }]));
  await s.setState(st([]));
  await s.editor.bringToFront();
  await s.editor.getByRole('button', { name: 'Import and export' }).click();
  await s.editor.locator('#import-file').setInputFiles(file);
  await s.editor.getByText('Imported 1 group from ModHeader').waitFor();
  await s.settle(() => s.editor.locator('.group-item', { hasText: 'Staging' }).locator('input').click());
  assert.equal((await s.visit(undefined, [PROD + '/api/me', {}])).headers['x-env'], 'staging');
});
if (shots) {
  await s.setState({ ...st([
    { ...rule(PROD + '/api/', LOCAL + '/open/', { headers: [h('Authorization', 'Bearer {{token}}'), h('X-User-Id', '1042')] }), name: 'API' },
    { ...rule(PROD + '/static/*.js', LOCAL + '/dev/*.js', { match: 'wildcard', enabled: false }), name: 'Main script' }], { pages: ['prod.test'] }, [{ name: 'token', value: 'abc' }]) });
  await s.editor.emulateMedia({ colorScheme: 'dark' });
  await s.editor.reload(); await new Promise((r) => setTimeout(r, 300));
  await s.editor.screenshot({ path: shots + '/editor-dark.png' });
  await s.editor.setViewportSize({ width: 600, height: 900 }); await s.editor.screenshot({ path: shots + '/editor-narrow.png' });
}
}
if (s) {
await check('no errors in the editor and popup', async () => assert.deepEqual(s.errors.filter((e) => !e.startsWith('Failed to load resource')), []));
await s.close();
}
if (part === 'access') {

const real = await session(false);
await check('without site access: nothing is redirected and the editor says so', async () => {
  await real.setState(st([rule(PROD + '/api/', LOCAL + '/open/')]));
  await real.editor.getByText('The active rules need access to prod.test, localhost').waitFor();
  if (shots) await real.editor.screenshot({ path: shots + '/access.png' });
  assert.equal((await real.visit(undefined, [PROD + '/api/me', {}])).from, 'prod');
});
await real.close();
}
servers.stop();
console.log(`${part}: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
