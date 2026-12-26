import test from 'node:test';
import assert from 'node:assert/strict';
import { compile, simulate, pageHost, parseOrigin, wildcardToRegex } from '../../src/compile.js';
import { normalize, newRule, newHeader, newGroup, copyGroup, onlyGroup } from '../../src/model.js';
import { jwtInfo } from '../../src/jwt.js';

const make = (rule, group = {}, values = []) => normalize({ groups: [newGroup({ rules: [newRule(rule)], ...group })], values });
const redirects = (c) => c.rules.filter((r) => r.action.type === 'redirect');
const headers = (c) => c.rules.filter((r) => r.action.requestHeaders);
const codes = (c, level) => c.problems.filter((p) => p.level === level).map((p) => p.code);
const API = 'https://prod.com/api/', LOCAL = 'http://localhost/api2/';

test("the user's example: the start of the address is replaced", () => {
  const s = make({ url: API, redirect: { enabled: true, to: LOCAL } });
  assert.equal(simulate(s, 'https://prod.com/api/method').winner.final, 'http://localhost/api2/method');
  assert.equal(simulate(s, 'https://prod.com/other').winner, null);
  const [r] = redirects(compile(s));
  assert.equal(r.action.redirect.regexSubstitution, 'http://localhost/api2/\\1');
  assert.ok(new RegExp(r.condition.regexFilter).test('https://prod.com/api/method'));
  assert.ok(!new RegExp(r.condition.regexFilter).test('https://prodXcom/api/method'));
});

test('headers go to the target when redirecting, to the address when not', () => {
  const h = [newHeader({ name: 'Authorization', value: 'Bearer x' })];
  const on = headers(compile(make({ url: API, redirect: { enabled: true, to: LOCAL }, headers: h })));
  assert.deepEqual(on.map((r) => r.condition.urlFilter), ['|' + LOCAL]);
  const off = headers(compile(make({ url: API, redirect: { enabled: false, to: LOCAL }, headers: h })));
  assert.deepEqual(off.map((r) => r.condition.urlFilter), ['|' + API]);
});

test('switches: main, group, rule, header', () => {
  const s = make({ url: API, redirect: { enabled: false, to: '' }, headers: [newHeader({ name: 'A', value: '1' }), newHeader({ name: 'B', value: '2', enabled: false })] });
  assert.deepEqual(headers(compile(s))[0].action.requestHeaders.map((h) => h.header), ['a']);
  for (const off of [(x) => { x.enabled = false; }, (x) => { x.groups[0].enabled = false; }, (x) => { x.groups[0].rules[0].enabled = false; }]) {
    const c = structuredClone(s); off(c);
    assert.equal(compile(c).rules.length, 0);
    assert.equal(compile(c).origins.length, 0);
  }
});

test('wildcard and regular expression', () => {
  const w = make({ match: 'wildcard', url: 'https://cdn.com/*/main.*.js', redirect: { enabled: true, to: 'http://localhost:3000/main.js' } });
  assert.equal(simulate(w, 'https://cdn.com/v1/main.abc.js').winner.final, 'http://localhost:3000/main.js');
  const w2 = make({ match: 'wildcard', url: 'https://cdn.com/*/js/*', redirect: { enabled: true, to: 'http://localhost/*/*' } });
  assert.equal(simulate(w2, 'https://cdn.com/v1/js/a.js?x=1').winner.final, 'http://localhost/v1/a.js?x=1');
  const r = make({ match: 'regex', url: '^https://prod\\.com/v(\\d)/(.*)', redirect: { enabled: true, to: 'http://localhost/$2?v=$1' } });
  assert.equal(simulate(r, 'https://prod.com/v2/me').winner.final, 'http://localhost/me?v=2');
  assert.deepEqual(compile(r).origins, ['*://prod.com/*', '*://localhost/*']);
  assert.equal(compile(make({ match: 'regex', url: 'https?://.*', redirect: { enabled: true, to: LOCAL } })).needsAllSites, true);
});

test('special characters in addresses are taken literally', () => {
  assert.ok(new RegExp(wildcardToRegex('https://a.com/x?y=(1)&z=*')).test('https://a.com/x?y=(1)&z=5'));
  const s = make({ url: 'https://a.com/x?q=', redirect: { enabled: true, to: 'http://localhost/$1?q=' } });
  assert.equal(simulate(s, 'https://a.com/x?q=7').winner.final, 'http://localhost/$1?q=7');
});

test('the first rule in the list wins', () => {
  const s = normalize({ groups: [newGroup({ rules: [newRule({ url: API + 'users/', redirect: { enabled: true, to: 'http://localhost:1/' } }), newRule({ url: API, redirect: { enabled: true, to: 'http://localhost:2/' } })] })] });
  const [a, b] = redirects(compile(s));
  assert.ok(a.priority > b.priority);
  assert.equal(simulate(s, API + 'users/5').winner.final, 'http://localhost:1/5');
});

test('a target inside its own address does not loop', () => {
  const c = compile(make({ url: API, redirect: { enabled: true, to: API + 'v2/' }, headers: [newHeader({ name: 'x', value: '1' })] }));
  const allow = c.rules.find((r) => r.action.type === 'allow');
  assert.ok(allow.priority > redirects(c)[0].priority && allow.priority < headers(c)[0].priority);
});

test('pages limit every rule, and opening the page itself still works', () => {
  const c = compile(make({ url: 'https://api.com/', redirect: { enabled: true, to: LOCAL } }, { pages: ['https://App.prod.com:3000/x', ' '] }));
  const [sub, main] = redirects(c);
  assert.deepEqual(sub.condition.initiatorDomains, ['app.prod.com']);
  assert.ok(!sub.condition.resourceTypes.includes('main_frame'));
  assert.deepEqual(main.condition.requestDomains, ['app.prod.com']);
  assert.ok(c.origins.includes('*://app.prod.com/*'));
  for (const r of c.rules) assert.ok(r.condition.initiatorDomains || r.condition.requestDomains || r.condition.requestMethods?.join() === 'options', 'every rule is limited, except the answer to OPTIONS');
});

test('CORS: page address for the same site, "null" for others, and own headers win', () => {
  const values = (c) => c.rules.flatMap((r) => r.action.responseHeaders || []).filter((h) => h.header === 'access-control-allow-origin').map((h) => h.value);
  assert.deepEqual(values(compile(make({ url: API, redirect: { enabled: true, to: LOCAL } }))), ['https://prod.com', 'null']);
  assert.deepEqual(values(compile(make({ url: 'https://api.com/', redirect: { enabled: true, to: LOCAL } }, { pages: ['prod.com'] }))), ['null', 'null']);
  assert.deepEqual(values(compile(make({ url: API, cors: false, redirect: { enabled: true, to: LOCAL } }))), []);
});

test('mistakes are explained and never reach Chrome', () => {
  const bad = (rule, group, values) => { const c = compile(make(rule, group, values)); assert.equal(c.rules.length, 0); return codes(c, 'error'); };
  assert.deepEqual(bad({ url: '' }), ['url']);
  assert.deepEqual(bad({ url: 'prod.com/api' }), ['url']);
  assert.deepEqual(bad({ url: API, redirect: { enabled: true, to: 'localhost:3000' } }), ['target']);
  assert.deepEqual(bad({ url: API, headers: [newHeader({ name: 'bad name', value: 'x' })] }), ['header']);
  assert.deepEqual(bad({ url: API, headers: [newHeader({ name: 'Authorization', op: 'append', value: 'x' })] }), ['header']);
  assert.deepEqual(bad({ url: API, headers: [newHeader({ name: 'a', value: '{{nope}}' })] }), ['value']);
  assert.deepEqual(bad({ match: 'regex', url: '(' }), ['regex']);
  assert.deepEqual(bad({ url: '' }, { rules: [], relaxCsp: true }), ['csp-pages']);
  assert.ok(codes(compile(make({ url: 'https://prod.com/api', redirect: { enabled: true, to: LOCAL } })), 'warning').includes('slash'));
});

test('shared values are filled in', () => {
  const c = compile(make({ url: '{{prod}}/api/', headers: [newHeader({ name: 'Authorization', value: 'Bearer {{ token }}' })] }, {}, [{ name: 'token', value: 'abc' }, { name: 'prod', value: 'https://prod.com' }]));
  assert.equal(headers(c)[0].action.requestHeaders[0].value, 'Bearer abc');
});

test('CSP is only removed on the pages of the group', () => {
  const c = compile(make({ url: API, redirect: { enabled: true, to: LOCAL } }, { pages: ['prod.com'], relaxCsp: true }));
  assert.deepEqual(c.rules[0].condition.requestDomains, ['prod.com']);
});

test('model: broken data, copies and "only this"', () => {
  assert.deepEqual(normalize(null).groups, []);
  assert.deepEqual(normalize({ groups: [null, { rules: 'x', pages: [1, 'a'] }] }).groups[0].pages, ['a']);
  const twice = normalize({ groups: [{ id: 'a' }, { id: 'a' }] });
  assert.notEqual(twice.groups[0].id, twice.groups[1].id);
  const s = make({ url: API, headers: [newHeader({ name: 'a' })] });
  const copy = copyGroup(s.groups[0]);
  assert.notEqual(copy.rules[0].headers[0].id, s.groups[0].rules[0].headers[0].id);
  s.groups.push(copy); s.enabled = false; onlyGroup(s, copy.id);
  assert.deepEqual([s.enabled, ...s.groups.map((g) => g.enabled)], [true, false, true]);
});

test('helpers', () => {
  assert.equal(pageHost('*.Prod.com'), 'prod.com');
  assert.equal(pageHost('localhost:3000'), 'localhost');
  assert.equal(pageHost('a b'), null);
  assert.equal(parseOrigin('http://localhost:3000/x').origin, 'http://localhost:3000');
  assert.equal(parseOrigin('https://*.a.com/'), null);
  const token = (exp) => `Bearer eyJhbGciOiJIUzI1NiJ9.${btoa(JSON.stringify({ exp })).replace(/=/g, "")}.x`;
  assert.equal(jwtInfo(token(1000), 1000_000 + 7200_000).text, 'Token expired 2 h ago');
  assert.equal(jwtInfo(token(10_000), 1000_000).expired, false);
  assert.equal(jwtInfo('Bearer abc'), null);
});
