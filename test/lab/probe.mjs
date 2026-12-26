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

await run('1 same-origin GET, no CORS on local', { rules: [redirect(SAME, L)], call: [SAME + 'me', {}] });
await run('2 same-origin GET, local has CORS', { rules: [redirect(SAME, LC)], call: [SAME + 'me', {}] });
await run('3 same-origin GET + page sends Authorization, local has CORS', { rules: [redirect(SAME, LC)], call: [SAME + 'me', auth] });
await run('4 header rule on ORIGINAL address only', { rules: [redirect(SAME, LC), req(SAME, 'authorization', 'Bearer ext', 2)], call: [SAME + 'me', {}] });
await run('5 header rule on TARGET address', { rules: [redirect(SAME, LC), req(LC, 'authorization', 'Bearer ext', 2)], call: [SAME + 'me', {}] });
await run('6 = 5, local without CORS, response headers added', { rules: [redirect(SAME, L), req(L, 'authorization', 'Bearer ext', 2), fix(L, 3)], call: [SAME + 'me', {}] });
await run('7 same-origin POST json, response headers added', { rules: [redirect(SAME, L), fix(L, 3)], call: [SAME + 'me', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }] });
await run('8 cross-origin API, preflighted, local has CORS', { rules: [redirect(API, LC)], call: [API + 'me', auth] });
await run('9 cross-origin API, preflighted, no CORS, response headers added', { rules: [redirect(API, L), fix(L, 3)], call: [API + 'me', auth] });
await run('9b = 9 with credentials', { rules: [redirect(API, L), fix(L, 3)], call: [API + 'me', { ...auth, credentials: 'include' }] });
await run('9c cross-origin, simple GET, ACAO=*', { rules: [redirect(API, L), resp(L, [['access-control-allow-origin', '*']], 3)], call: [API + 'me', {}] });
await run('9d = 9 but redirect skips OPTIONS', { rules: [{ ...redirect(API, L), condition: { ...redirect(API, L).condition, excludedRequestMethods: ['options'] } }, fix(L, 3)], call: [API + 'me', auth] });
await run('9e = 9d with credentials', { rules: [{ ...redirect(API, L), condition: { ...redirect(API, L).condition, excludedRequestMethods: ['options'] } }, fix(L, 3)], call: [API + 'me', { ...auth, credentials: 'include' }] });
await run('10 script to local', { rules: [redirect('https://prod.test:8443/static/', 'http://localhost:4010/static/')] });
await run('11 script to local, page has CSP', { rules: [redirect('https://prod.test:8443/static/', 'http://localhost:4010/static/')], page: 'https://prod.test:8443/csp' });
await run('12 = 11, CSP header removed', { rules: [redirect('https://prod.test:8443/static/', 'http://localhost:4010/static/'), resp('https://prod.test:8443/', [['content-security-policy', null]], 3)], page: 'https://prod.test:8443/csp' });
await run('13 script with integrity', { rules: [redirect('https://prod.test:8443/static/', 'http://localhost:4010/static/'), fix('http://localhost:4010/static/', 3)], page: 'https://prod.test:8443/sri' });
await run('14 no localhost permission granted', { rules: [redirect(SAME, LC)], call: [SAME + 'me', {}], grant: false });
await b.close(); servers.stop();
