// What does Chrome really do? Raw declarativeNetRequest rules, no product code.
import path from 'node:path';
import { startServers } from './servers.mjs';
import { launch } from './launch.mjs';

const servers = await startServers();
const b = await launch(path.resolve(import.meta.dirname, 'probe'), { publicProd: !process.argv.includes('--loopback') });
console.log(await b.context.browser()?.version?.() ?? await b.worker.evaluate(() => navigator.userAgent));
const TYPES = ['main_frame','sub_frame','stylesheet','script','image','font','object','xmlhttprequest','ping','csp_report','media','websocket','webtransport','webbundle','other'];

const redirect = (from, to, id = 1) => ({ id, priority: 10, condition: { regexFilter: '^' + from.replace(/[.\/?]/g, '\\$&') + '(.*)', resourceTypes: TYPES }, action: { type: 'redirect', redirect: { regexSubstitution: to + '\\1' } } });
const req = (prefix, name, value, id) => ({ id, priority: 5, condition: { urlFilter: '|' + prefix, resourceTypes: TYPES }, action: { type: 'modifyHeaders', requestHeaders: [{ header: name, operation: 'set', value }] } });
const resp = (prefix, headers, id, extra = {}) => ({ id, priority: 5, condition: { urlFilter: '|' + prefix, resourceTypes: TYPES, ...extra }, action: { type: 'modifyHeaders', responseHeaders: headers.map(([header, value]) => value === null ? { header, operation: 'remove' } : { header, operation: 'set', value }) } });

async function run(name, { rules, page = 'https://prod.test:8443/', call, grant = true }) {
  await b.worker.evaluate(async (rules) => {
    const old = await chrome.declarativeNetRequest.getSessionRules();
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: old.map((r) => r.id), addRules: rules });
  }, rules);
  await b.context.clearPermissions();
  if (grant) for (const p of ['local-network-access', 'loopback-network', 'local-network']) await b.context.grantPermissions([p], { origin: 'https://prod.test:8443' }).catch(() => {});
  servers.clear();
  const tab = await b.context.newPage();
  const errors = [];
  tab.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 330)));
  await tab.goto(page, { waitUntil: 'load' }).catch((e) => errors.push('goto ' + e.message.split('\n')[0]));
  let out = await tab.evaluate(() => 'bundle=' + window.bundle).catch((e) => String(e));
  if (call) {
    out = await Promise.race([tab.evaluate(async ([url, init]) => {
      try { const r = await fetch(url, init); return r.status + ' ' + JSON.stringify(await r.json()).slice(0, 90); } catch (e) { return 'FAILED ' + e.message; }
    }, call), new Promise((ok) => setTimeout(() => ok('TIMEOUT (waiting for a permission prompt?)'), 6000))]);
  }
  console.log(`\n# ${name}\n  result: ${out}`);
  for (const l of servers.log.filter((l) => /api|static|cors/.test(l.url))) console.log(`  ${l.where} ${l.method} ${l.host}${l.url} origin=${l.headers.origin} auth=${l.headers.authorization} x-key=${l.headers['x-key']} acrh=${l.headers['access-control-request-headers']}`);
  for (const e of errors) console.log('  ! ' + e);
  await tab.close();
}

const SAME = 'https://prod.test:8443/api/', API = 'https://api.prod.test:8443/v1/', L = 'http://localhost:4010/api2/', LC = 'http://localhost:4010/cors/';
const auth = { headers: { authorization: 'Bearer page' } };
const fix = (p, id) => resp(p, [['access-control-allow-origin', 'https://prod.test:8443'], ['access-control-allow-credentials', 'true'], ['access-control-allow-headers', 'authorization,content-type,x-key'], ['access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS']], id);

const O = 'http://localhost:4010/open/';
const cors = (p, origin, id, priority, extra = {}) => ({ ...resp(p, [['access-control-allow-origin', origin], ['access-control-allow-credentials', 'true'], ['access-control-allow-headers', 'authorization,content-type,x-key'], ['access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS']], id, extra), priority });
const both = (p) => [cors(p, 'https://prod.test:8443', 11, 9, { initiatorDomains: ['prod.test'], excludedInitiatorDomains: ['app.prod.test'] }), cors(p, 'null', 12, 8, { excludedInitiatorDomains: ['localhost'] })];
const bothApi = (p) => [cors(p, 'https://api.prod.test:8443', 11, 9, { initiatorDomains: ['api.prod.test'] }), cors(p, 'null', 12, 8, { excludedInitiatorDomains: ['localhost', '127.0.0.1'] })];
const post = { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': 'page' }, body: '{}' };
await run('20 same-origin POST, OPTIONS answered, no CORS', { rules: [redirect(SAME, O), ...both(O)], call: [SAME + 'me', post] });
await run('21 = 20 with credentials', { rules: [redirect(SAME, O), ...both(O)], call: [SAME + 'me', { ...post, credentials: 'include' }] });
await run('22 cross-origin POST, null origin', { rules: [redirect(API, O), ...bothApi(O)], call: [API + 'me', post] });
await run('23 = 22 with credentials + ext Authorization', { rules: [redirect(API, O), ...bothApi(O), req(O, 'authorization', 'Bearer ext', 5)], call: [API + 'me', { ...post, credentials: 'include' }] });
await run('24 self loop: /api/ -> /api/v2/', { rules: [redirect(SAME, SAME + 'v2/')], call: [SAME + 'me', {}] });
await run('25 = 24 with allow rule on the target, header above it', { rules: [redirect(SAME, SAME + 'v2/'), { id: 7, priority: 50, condition: { urlFilter: '|' + SAME + 'v2/', resourceTypes: TYPES }, action: { type: 'allow' } }, { ...req(SAME + 'v2/', 'x-key', 'ext', 8), priority: 60 }], call: [SAME + 'me', {}] });
await run('26 header on another-origin API without redirect', { rules: [req(API, 'authorization', 'Bearer ext', 2)], call: [API + 'me', {}] });
await run('27 API redirect on a page with CSP', { rules: [redirect(SAME, O), ...both(O)], page: 'https://prod.test:8443/csp', call: [SAME + 'me', {}] });
await b.close(); servers.stop();
