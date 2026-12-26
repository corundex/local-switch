// Turns groups and rules into Chrome's declarativeNetRequest rules.
// Every special case here was measured in Chrome, see test/lab.
export const TYPES = ['main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest',
  'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other'];
const NOT_PAGE = TYPES.filter((t) => t !== 'main_frame');

// Request headers Chrome allows to append to. All others can only be set or removed.
export const APPENDABLE = ['accept', 'accept-encoding', 'accept-language', 'access-control-request-headers', 'cache-control',
  'connection', 'content-language', 'cookie', 'forwarded', 'if-match', 'if-none-match', 'keep-alive', 'range', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'user-agent', 'via', 'want-digest', 'x-forwarded-for'];

const CORS_HEADERS = ['authorization', 'content-type', 'accept', 'accept-language', 'cache-control', 'pragma', 'expires', 'if-match',
  'if-none-match', 'if-modified-since', 'range', 'x-requested-with', 'x-csrf-token', 'x-xsrf-token', 'x-request-id', 'x-correlation-id',
  'x-api-key', 'x-key', 'x-client-id', 'x-client-version', 'x-user-id', 'x-tenant-id', 'x-session-id', 'x-trace-id', 'traceparent',
  'tracestate', 'baggage', 'sentry-trace', 'idempotency-key', 'apollographql-client-name', 'apollographql-client-version',
  'x-apollo-operation-name', 'apollo-require-preflight', 'rsc', 'next-action', 'next-router-state-tree', 'next-router-prefetch', 'next-url'];

const LOOPBACK = ['localhost', '127.0.0.1', '[::1]'];
const ALLOW = 900_000; // above redirects, below headers
const HEADERS = 1_000_000;

export const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
export const wildcardToRegex = (s) => '^' + s.split('*').map(escapeRegex).join('(.*)') + '$';

export function fillValues(text, values) {
  const missing = [];
  const out = text.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (all, name) => {
    const v = values.find((x) => x.name === name);
    if (!v) { missing.push(name); return all; }
    return v.value;
  });
  return { text: out, missing };
}

export function parseOrigin(url) {
  const m = /^(https?|wss?):\/\/(\[[0-9a-f:]+\]|[^\/?#:*$\\()]+)(?::(\d+))?(?=[\/?#]|$)/i.exec(url);
  if (!m) return null;
  return { scheme: m[1].toLowerCase(), host: m[2].toLowerCase(), origin: m[0].toLowerCase() };
}

// "https://App.prod.com:3000/x" and "app.prod.com" both become "app.prod.com".
export function pageHost(text) {
  const t = text.trim().toLowerCase().replace(/^\*:\/\//, 'https://');
  if (!t) return null;
  try {
    const host = new URL(/^[a-z]+:\/\//.test(t) ? t : `http://${t}`).hostname.replace(/^\*\./, '');
    return /^[a-z0-9.\-[\]:]+$/.test(host) ? host : null;
  } catch { return null; }
}

const isInside = (host, domain) => host === domain || host.endsWith('.' + domain);

// The matching part of a rule as one regular expression, and how its target is written.
function matcher(rule, url) {
  if (rule.match === 'prefix') return { regex: '^' + escapeRegex(url) + '(.*)$', literal: url };
  if (rule.match === 'wildcard') return { regex: wildcardToRegex(url), literal: url.split('*')[0] };
  return { regex: url, literal: '' };
}

function substitution(rule, to) {
  if (rule.match === 'prefix') return to.replace(/\\/g, '\\\\') + '\\1';
  if (rule.match === 'wildcard') { let n = 0; return to.replace(/\\/g, '\\\\').replace(/\*/g, () => '\\' + ++n); }
  return to.replace(/\$(\d)/g, '\\$1');
}

// The fixed beginning of the target, used to find the redirected request again.
const targetStart = (rule, to) => (rule.match === 'prefix' ? to : to.split(rule.match === 'wildcard' ? /\*/ : /[$\\]\d/)[0]);

const startsWith = (prefix) => (/[*^|]/.test(prefix) ? { regexFilter: '^' + escapeRegex(prefix) } : { urlFilter: '|' + prefix });

function checkHeader(h, value) {
  if (!h.name.trim()) return 'Header name is empty.';
  if (!/^[!#$%&'*+\-.^_`|~0-9a-z]+$/i.test(h.name.trim())) return `"${h.name}" is not a valid header name.`;
  if (h.op !== 'remove' && /[\r\n\0]/.test(value)) return `The value of ${h.name} contains a line break.`;
  if (h.op === 'append' && h.on === 'request' && !APPENDABLE.includes(h.name.trim().toLowerCase())) return `Chrome cannot append to ${h.name}. Use "Set" instead.`;
  return null;
}

/**
 * @returns {{rules: object[], problems: {level: 'error'|'warning'|'info', code: string, groupId: string, ruleId?: string, headerId?: string, text: string}[],
 *   owners: Record<number, {groupId: string, ruleId?: string}>, origins: string[], needsAllSites: boolean}}
 * all: also check groups and rules that are switched off (for the editor); they never end up in `rules`.
 */
export function compile(state, { all = false } = {}) {
  const rules = [], problems = [], owners = {}, origins = new Set();
  let needsAllSites = false, order = 0;
  const targets = [];

  for (const group of state.groups) {
    const groupOn = state.enabled && group.enabled;
    if (!groupOn && !all) continue;
    const say = (level, code, text, extra = {}) => problems.push({ level, code, text, groupId: group.id, ...extra });

    const pages = [];
    for (const p of group.pages) {
      if (!p.trim()) continue;
      const host = pageHost(p);
      if (host) pages.push(host); else say('error', 'page', `"${p}" is not a site address.`);
    }
    const add = (rule, owner) => {
      rule.id = rules.length + 1;
      rules.push(rule);
      owners[rule.id] = owner;
    };
    const need = (host) => { if (groupOn) origins.add(`*://${host}/*`); };

    // With pages set, a rule applies to requests made by those pages, and to opening the pages themselves.
    const emit = (condition, action, priority, owner, extraHosts = []) => {
      if (!pages.length) return add({ priority, action, condition: { ...condition, isUrlFilterCaseSensitive: true, resourceTypes: TYPES } }, owner);
      add({ priority, action, condition: { ...condition, isUrlFilterCaseSensitive: true, resourceTypes: NOT_PAGE, initiatorDomains: [...new Set([...pages, ...extraHosts])] } }, owner);
      add({ priority, action, condition: { ...condition, isUrlFilterCaseSensitive: true, resourceTypes: ['main_frame'], requestDomains: [...new Set([...pages, ...extraHosts])] } }, owner);
    };

    if (group.relaxCsp) {
      if (!pages.length) say('error', 'csp-pages', 'Fill in "Only on these pages" to turn off the content security policy. Without it, every site would lose its protection.');
      else if (groupOn) add({ priority: HEADERS, action: { type: 'modifyHeaders', responseHeaders: ['content-security-policy', 'content-security-policy-report-only'].map((header) => ({ header, operation: 'remove' })) },
        condition: { requestDomains: pages, resourceTypes: ['main_frame', 'sub_frame'] } }, { groupId: group.id });
    }

    for (const rule of group.rules) {
      const on = groupOn && rule.enabled;
      if (!on && !all) continue;
      const tell = (level, code, text, extra) => say(level, code, text, { ruleId: rule.id, ...extra });
      const fill = (text) => {
        const r = fillValues(text, state.values);
        for (const name of r.missing) tell('error', 'value', `There is no shared value called "${name}".`);
        return r.text;
      };
      const rank = 100_000 - order++ * 10; // earlier in the list wins
      const problemsBefore = problems.filter((p) => p.level === 'error').length;

      const url = fill(rule.url.trim());
      if (!url) { tell('error', 'url', 'The address is empty.'); continue; }
      // For a regular expression, read the site from its fixed beginning: ^https:\/\/prod\.com\/ -> prod.com
      const source = parseOrigin(rule.match === 'regex' ? url.replace(/^\^/, '').replace(/\\([.\/-])/g, '$1') : url);
      if (rule.match !== 'regex' && url !== '*' && !/^(https?|wss?|\*):\/\//i.test(url)) { tell('error', 'url', 'The address must start with https:// or http://.'); continue; }
      const { regex, literal } = matcher(rule, url);
      if (rule.match === 'regex') { try { new RegExp(regex); } catch { tell('error', 'regex', 'This regular expression is not valid.'); continue; } }

      const redirecting = rule.redirect.enabled && rule.redirect.to.trim();
      if (rule.redirect.enabled && !rule.redirect.to.trim() && !rule.headers.some((h) => h.enabled)) tell('warning', 'nothing', 'This rule does nothing yet: add a target address or a header.');
      const to = redirecting ? fill(rule.redirect.to.trim()) : '';
      const target = redirecting ? parseOrigin(to) : null;
      if (redirecting && !target) tell('error', 'target', 'The target must start with a full address, for example http://localhost:3000/.');
      if (redirecting && target && /^wss?/.test(target.scheme)) tell('error', 'target', 'Chrome cannot redirect WebSocket connections.');
      if (redirecting && rule.match === 'wildcard' && to.split('*').length > url.split('*').length) tell('error', 'target', 'The target has more * than the address.');
      if (redirecting && rule.match === 'prefix' && url.endsWith('/') !== to.endsWith('/')) {
        tell('warning', 'slash', `One address ends with "/" and the other does not: ${url}users becomes ${to}users.`);
      }

      const requestHeaders = [], responseHeaders = [];
      for (const h of rule.headers) {
        if (!h.enabled && !all) continue;
        const value = fill(h.value);
        const bad = checkHeader(h, value);
        if (bad) { if (h.enabled) tell('error', 'header', bad, { headerId: h.id }); continue; }
        if (!h.enabled) continue;
        const item = { header: h.name.trim().toLowerCase(), operation: h.op };
        if (h.op !== 'remove') item.value = value;
        (h.on === 'request' ? requestHeaders : responseHeaders).push(item);
      }

      if (source) { need(source.host); }
      else {
        const wild = /^(?:https?|wss?|\*):\/\/\*\.([^\/*:]+)/i.exec(url);
        if (rule.match === 'wildcard' && wild) need('*.' + wild[1].toLowerCase());
        else if (on) needsAllSites = true;
      }
      if (target) need(target.host);
      if (on && source && !pages.length && !LOOPBACK.includes(source.host)) {
        tell('info', 'no-pages', `Works for pages on ${source.host}. If the page that calls this address is on another site, add it under "Only on these pages".`);
      }
      if (redirecting && target && source && target.origin !== source.origin && !/\.(m?js|css|map|json|png|jpe?g|svg|webp|gif|woff2?)$/i.test(to)
        && !rule.headers.some((h) => h.enabled && h.on === 'request' && h.name.trim().toLowerCase() === 'authorization')) {
        tell('info', 'authorization', "Chrome removes the page's own Authorization header when it redirects to another site. If your server needs it, add it here.");
      }

      const broken = problems.filter((p) => p.level === 'error').length > problemsBefore;
      if (!on || broken) continue;
      const owner = { groupId: group.id, ruleId: rule.id };

      let headerCondition = rule.match === 'prefix' ? startsWith(url) : { regexFilter: regex };
      let extraHosts = [];
      if (redirecting) {
        emit({ regexFilter: regex }, { type: 'redirect', redirect: { regexSubstitution: substitution(rule, to) } }, rank, owner);
        const start = targetStart(rule, to);
        headerCondition = startsWith(start);
        extraHosts = pages.length ? [target.host] : [];
        // A target that matches its own rule would redirect forever.
        if (new RegExp(regex).test(start) || (literal && start.startsWith(literal))) {
          add({ priority: ALLOW, action: { type: 'allow' }, condition: { ...headerCondition, isUrlFilterCaseSensitive: true, resourceTypes: TYPES } }, owner);
        }
        for (const t of targets) {
          if ((t.start.startsWith(start) || start.startsWith(t.start)) && (t.hasHeaders || requestHeaders.length)) {
            tell('info', 'overlap', `Shares its target with "${t.label}", so headers of both rules apply there.`);
            break;
          }
        }
        targets.push({ start, label: rule.name || rule.url, hasHeaders: requestHeaders.length > 0 });
      }

      const action = { type: 'modifyHeaders' };
      if (requestHeaders.length) action.requestHeaders = requestHeaders;
      if (responseHeaders.length) action.responseHeaders = responseHeaders;
      if (action.requestHeaders || action.responseHeaders) emit(headerCondition, action, HEADERS + rank, owner, extraHosts);

      if (redirecting && rule.cors && target.origin !== source?.origin) {
        const own = responseHeaders.map((h) => h.header);
        const cors = (origin) => ({ type: 'modifyHeaders', responseHeaders: [
          ['access-control-allow-origin', origin], ['access-control-allow-credentials', 'true'],
          ['access-control-allow-methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS'],
          ['access-control-allow-headers', CORS_HEADERS.join(',')], ['access-control-expose-headers', 'content-length,content-disposition,etag,location,x-request-id,x-total-count'],
        ].filter(([header]) => !own.includes(header)).map(([header, value]) => ({ header, operation: 'set', value })) });
        const condition = { ...headerCondition, isUrlFilterCaseSensitive: true, resourceTypes: ['xmlhttprequest', 'script', 'stylesheet', 'font', 'image', 'media', 'other'] };
        // Same site as the original address: the origin stays. Another site: Chrome sends "Origin: null".
        const same = source && (!pages.length || pages.some((p) => isInside(source.host, p) || isInside(p, source.host)));
        const deeper = source ? pages.filter((p) => p !== source.host && isInside(p, source.host)) : [];
        const page = source ? source.origin.replace(/^ws/, 'http') : null;
        if (same) add({ priority: HEADERS + rank - 1, action: cors(page), condition: { ...condition, initiatorDomains: [source.host], ...(deeper.length && { excludedInitiatorDomains: deeper }) } }, owner);
        const others = pages.filter((p) => p !== source?.host);
        if (!pages.length) add({ priority: HEADERS + rank - 2, action: cors('null'), condition: { ...condition, excludedInitiatorDomains: [...new Set([target.host, 'localhost', '127.0.0.1'])] } }, owner);
        else if (others.length) {
          add({ priority: HEADERS + rank - 2, action: cors('null'), condition: { ...condition, initiatorDomains: others } }, owner);
          // The OPTIONS request after a redirect from another site carries no page name, so it cannot be limited to the pages.
          add({ priority: HEADERS + rank - 3, action: cors('null'), condition: { ...condition, requestMethods: ['options'], excludedInitiatorDomains: [...new Set([target.host, 'localhost', '127.0.0.1'])] } }, owner);
        }
      }
    }
    if (groupOn && group.rules.some((r) => r.enabled)) for (const p of pages) need(p);
  }
  return { rules, problems, owners, origins: [...origins], needsAllSites };
}

// What would happen to this address? Used by the "Try an address" field.
export function simulate(state, address, groupId) {
  const results = [];
  for (const group of state.groups) {
    if (groupId && group.id !== groupId) continue;
    for (const rule of group.rules) {
      const url = fillValues(rule.url.trim(), state.values).text;
      if (!url) continue;
      let re;
      try { re = new RegExp(matcher(rule, url).regex); } catch { continue; }
      const m = re.exec(address);
      if (!m) continue;
      const to = fillValues(rule.redirect.to.trim(), state.values).text;
      const redirecting = rule.redirect.enabled && to;
      let final = address;
      if (redirecting) {
        const result = substitution(rule, to).replace(/\\(\\|\d)/g, (_, d) => (d === '\\' ? '\\' : d === '0' ? m[0] : m[d] ?? ''));
        final = rule.match === 'prefix' || rule.match === 'wildcard' ? result : address.slice(0, m.index) + result + address.slice(m.index + m[0].length);
      }
      results.push({ group, rule, final, redirected: !!redirecting, on: state.enabled && group.enabled && rule.enabled,
        off: !state.enabled ? 'The main switch is off' : !group.enabled ? 'The group is off' : !rule.enabled ? 'The rule is off' : null,
        headers: rule.headers.filter((h) => h.enabled && h.name.trim()) });
    }
  }
  return { results, winner: results.find((r) => r.on) || null };
}
