import { compile, simulate, parseOrigin, pageHost } from './compile.js';
import { newGroup, newRule, newHeader, copyRule, copyGroup, onlyGroup, newId, normalize } from './model.js';
import { h, toggle, load, save, missingAccess, siteName, plural } from './common.js';
import { exportData, importData, merge } from './io.js';
import { checkServer } from './server-check.js';
import { jwtInfo } from './jwt.js';

const $ = (id) => document.getElementById(id);
let state = await load();
let view = 'group'; // group, values, io, help, search
let currentId = state.groups.find((g) => g.enabled)?.id || state.groups[0]?.id || null;
let status = (await chrome.storage.session.get('status')).status || {};
let lastSaved = JSON.stringify(state);

// ---------- saving ----------
let timer;
function flush() {
  clearTimeout(timer); timer = null;
  const text = JSON.stringify(state);
  if (text === lastSaved) return;
  lastSaved = text;
  save(state);
}
// Typing saves after a short pause; the notes under the rules are refreshed at once.
function changed({ redraw = false, now = false } = {}) {
  clearTimeout(timer);
  timer = setTimeout(flush, now ? 0 : 300);
  if (redraw) render(); else refresh();
}
window.addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'session' && changes.status) { status = changes.status.newValue || {}; refresh(); }
  if (area !== 'local' || !changes.state) return;
  const text = JSON.stringify(normalize(changes.state.newValue));
  if (text === lastSaved || timer) return; // our own change, or the user is typing here
  lastSaved = text; state = JSON.parse(text);
  render();
});
for (const event of ['onAdded', 'onRemoved']) chrome.permissions[event].addListener(() => refresh());

// ---------- helpers ----------
const current = () => state.groups.find((g) => g.id === currentId) || null;
const move = (list, from, to) => { if (from < 0 || to < 0 || to >= list.length) return; list.splice(to, 0, ...list.splice(from, 1)); };

let toastTimer;
function toast(text, undo) {
  $('toast').replaceChildren(text, ...(undo ? [h('button', { onclick: () => { $('toast').hidden = true; undo(); } }, 'Undo')] : []));
  $('toast').hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
}
// Deleting needs no question, because it can be undone.
function removeWithUndo(list, item, text) {
  const at = list.indexOf(item);
  list.splice(at, 1);
  changed({ redraw: true, now: true });
  toast(text, () => { list.splice(at, 0, item); changed({ redraw: true, now: true }); });
}

let dragged = null;
function dragTarget(el, kind, item, drop) {
  el.addEventListener('dragover', (e) => { if (dragged && dragged.item !== item && (dragged.kind === kind || kind === 'group')) { e.preventDefault(); el.classList.add('drop'); } });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); if (dragged) drop(dragged); dragged = null; });
}
const grip = (kind, item, parent) => h('span', { class: 'grip', draggable: 'true', title: 'Drag to move', 'aria-hidden': 'true',
  ondragstart: (e) => { dragged = { kind, item, parent }; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', item.id); }, ondragend: () => { dragged = null; } }, '⠿');

// ---------- sidebar ----------
function renderSidebar() {
  $('main').replaceChildren(toggle(state.enabled, 'All groups', (on) => { state.enabled = on; changed({ redraw: true, now: true }); }));
  document.body.classList.toggle('paused', !state.enabled);
  $('groups').replaceChildren(...state.groups.map((g) => {
    const el = h('div', { class: `group-item${g.id === currentId && view === 'group' ? ' current' : ''}${g.enabled ? '' : ' off'}`, 'data-group': g.id },
      grip('group', g),
      h('button', { title: g.name, onclick: () => { currentId = g.id; view = 'group'; $('search').value = ''; render(); } }, g.name || 'Group'),
      h('span', { class: 'dot', hidden: true, title: 'This group has a problem' }),
      h('span', { class: 'muted' }, String(g.rules.length)),
      toggle(g.enabled, `Turn on ${g.name}`, (on) => { g.enabled = on; if (on) state.enabled = true; changed({ redraw: true, now: true }); }, { class: 'switch small' }));
    dragTarget(el, 'group', g, (d) => {
      if (d.kind === 'group') move(state.groups, state.groups.indexOf(d.item), state.groups.indexOf(g));
      else { d.parent.rules.splice(d.parent.rules.indexOf(d.item), 1); g.rules.push(d.item); toast(`Moved to ${g.name}`); }
      changed({ redraw: true, now: true });
    });
    return el;
  }));
  for (const [id, name] of [['open-values', 'values'], ['open-io', 'io'], ['open-help', 'help']]) $(id).classList.toggle('current', view === name);
}

// ---------- rule ----------
const MATCH = { prefix: 'Starts with', wildcard: 'Wildcard *', regex: 'Regular exp.' };
const PLACEHOLDER = { prefix: 'https://prod.com/api/', wildcard: 'https://prod.com/static/*/main.*.js', regex: '^https://prod\\.com/v(\\d)/(.*)' };
const TARGET = { prefix: 'http://localhost:3000/api/', wildcard: 'http://localhost:3000/main.js', regex: 'http://localhost:3000/$2' };

const select = (options, value, label, onchange) => h('select', { 'aria-label': label, onchange: (e) => onchange(e.target.value) }, Object.entries(options).map(([v, t]) => h('option', { value: v, selected: v === value }, t)));

function headerLine(rule, header) {
  const line = h('div', { class: `line header${header.enabled ? '' : ' disabled'}` },
    toggle(header.enabled, `Use header ${header.name}`, (on) => { header.enabled = on; line.classList.toggle('disabled', !on); changed({ now: true }); }, { class: 'switch small' }),
    select({ request: 'Request', response: 'Response' }, header.on, 'Request or response', (v) => { header.on = v; changed({ redraw: true }); }),
    select({ set: 'Set', append: 'Append', remove: 'Remove' }, header.op, 'Action', (v) => { header.op = v; changed({ redraw: true }); }),
    h('input', { class: 'mono', value: header.name, placeholder: 'Header', 'aria-label': 'Header name', list: `${header.on}-headers`, spellcheck: 'false', autocomplete: 'off', oninput: (e) => { header.name = e.target.value; changed(); } }),
    h('input', { class: 'mono', value: header.value, placeholder: header.op === 'remove' ? 'No value needed' : 'Value or {{name}}', 'aria-label': 'Header value', disabled: header.op === 'remove', spellcheck: 'false', autocomplete: 'off', oninput: (e) => { header.value = e.target.value; changed(); } }),
    h('button', { class: 'quiet', title: 'Delete header', 'aria-label': `Delete header ${header.name}`, onclick: () => removeWithUndo(rule.headers, header, 'Header deleted') }, '×'));
  return line;
}

function ruleCard(group, rule) {
  const card = h('section', { class: `rule ${rule.enabled ? 'on' : 'off'}`, 'data-rule': rule.id },
    h('div', { class: 'row rule-head' },
      grip('rule', rule, group),
      toggle(rule.enabled, 'Use this rule', (on) => { rule.enabled = on; card.classList.toggle('on', on); card.classList.toggle('off', !on); changed({ now: true }); }),
      h('input', { value: rule.name, placeholder: 'Rule name (optional)', 'aria-label': 'Rule name', oninput: (e) => { rule.name = e.target.value; changed(); } }),
      h('button', { class: 'quiet', onclick: () => { const c = copyRule(rule); c.enabled = false; group.rules.splice(group.rules.indexOf(rule) + 1, 0, c); changed({ redraw: true, now: true }); } }, 'Duplicate'),
      h('button', { class: 'quiet', title: 'Move up. The first matching rule wins.', 'aria-label': 'Move up', onclick: () => { move(group.rules, group.rules.indexOf(rule), group.rules.indexOf(rule) - 1); changed({ redraw: true, now: true }); } }, '↑'),
      h('button', { class: 'quiet', title: 'Move down', 'aria-label': 'Move down', onclick: () => { move(group.rules, group.rules.indexOf(rule), group.rules.indexOf(rule) + 1); changed({ redraw: true, now: true }); } }, '↓'),
      h('button', { class: 'quiet', onclick: () => removeWithUndo(group.rules, rule, 'Rule deleted') }, 'Delete')),
    h('div', { class: 'lines' },
      h('div', { class: 'line' }, h('span', { class: 'label' }, 'If'),
        select(MATCH, rule.match, 'How to compare the address', (v) => { rule.match = v; changed({ redraw: true }); }),
        h('input', { class: 'mono wide', value: rule.url, placeholder: PLACEHOLDER[rule.match], 'aria-label': 'Address', spellcheck: 'false', autocomplete: 'off', oninput: (e) => { rule.url = e.target.value; changed(); } }), h('span')),
      h('div', { class: `line${rule.redirect.enabled ? '' : ' disabled'}` },
        toggle(rule.redirect.enabled, 'Redirect', (on) => { rule.redirect.enabled = on; changed({ redraw: true, now: true }); }, { class: 'switch small' }),
        h('span', { class: 'label' }, 'Redirect to'),
        h('input', { class: 'mono wide', value: rule.redirect.to, placeholder: TARGET[rule.match], 'aria-label': 'Target address', spellcheck: 'false', autocomplete: 'off', oninput: (e) => { rule.redirect.to = e.target.value; changed(); } }),
        h('label', { class: 'check', title: 'Adds the response headers that let the page read answers from another site' },
          h('input', { type: 'checkbox', checked: rule.cors, onchange: (e) => { rule.cors = e.target.checked; changed({ now: true }); } }), 'Fix CORS')),
      rule.headers.map((x) => headerLine(rule, x)),
      h('div', { class: 'row' }, h('span', { style: 'width:32px' }), h('button', { onclick: () => {
        rule.headers.push(newHeader()); changed({ redraw: true });
        [...document.querySelectorAll(`[data-rule="${rule.id}"] input[list]`)].at(-1)?.focus();
      } }, '+ Header'))),
    h('div', { class: 'notes', 'data-notes': rule.id }));
  dragTarget(card, 'rule', rule, (d) => {
    if (d.kind !== 'rule') return;
    const to = group.rules.indexOf(rule);
    d.parent.rules.splice(d.parent.rules.indexOf(d.item), 1);
    group.rules.splice(to, 0, d.item);
    changed({ redraw: true, now: true });
  });
  return card;
}

// ---------- group ----------
const EXAMPLES = {
  'API to localhost': () => newRule({ name: 'API', url: 'https://example.com/api/', redirect: { enabled: true, to: 'http://localhost:3000/api/' } }),
  'Script to localhost': () => newRule({ name: 'Main script', match: 'wildcard', url: 'https://example.com/static/main.*.js', redirect: { enabled: true, to: 'http://localhost:3000/main.js' } }),
  'Only headers': () => newRule({ name: 'Token', url: 'https://example.com/api/', redirect: { enabled: false, to: '' }, headers: [newHeader({ name: 'Authorization', value: 'Bearer ' })] }),
};

function addRule(group, rule = newRule()) {
  group.rules.push(rule);
  changed({ redraw: true });
  const card = document.querySelector(`[data-rule="${rule.id}"]`);
  card?.scrollIntoView({ block: 'center' });
  card?.querySelector('input[aria-label="Address"]')?.focus();
}

let tried = '';
function groupView(group) {
  const at = () => state.groups.indexOf(group);
  return [
    h('div', { class: 'row title' },
      toggle(group.enabled, `Turn on ${group.name}`, (on) => { group.enabled = on; if (on) state.enabled = true; changed({ redraw: true, now: true }); }),
      h('input', { value: group.name, 'aria-label': 'Group name', oninput: (e) => { group.name = e.target.value; const b = document.querySelector(`[data-group="${group.id}"] button`); if (b) b.textContent = group.name || 'Group'; changed(); } }),
      state.groups.length > 1 && h('button', { title: 'Turn this group on and all others off', onclick: () => { onlyGroup(state, group.id); changed({ redraw: true, now: true }); } }, 'Only this'),
      h('button', { onclick: () => { const c = copyGroup(group); state.groups.splice(at() + 1, 0, c); currentId = c.id; changed({ redraw: true, now: true }); } }, 'Duplicate'),
      h('button', { onclick: () => { const i = at(); currentId = (state.groups[i + 1] || state.groups[i - 1])?.id || null; removeWithUndo(state.groups, group, `"${group.name}" deleted`); } }, 'Delete')),
    h('div', { id: 'access' }),
    h('div', { class: 'panel' },
      h('div', { class: 'field' }, h('label', { for: 'pages' }, 'Only on these pages'),
        h('input', { id: 'pages', class: 'mono', value: group.pages.join(', '), placeholder: 'Any page, or for example: www.prod.com, admin.prod.com', spellcheck: 'false', oninput: (e) => { group.pages = e.target.value.split(/[,\s]+/).filter(Boolean); changed(); } }),
        h('span', { class: 'muted' }, 'The sites you test. Other tabs stay untouched. Subdomains are included.')),
      h('div', { class: 'field' }, h('span', {}, 'Local scripts blocked?'),
        h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: group.relaxCsp, onchange: (e) => { group.relaxCsp = e.target.checked; changed({ now: true }); } }), 'Turn off the content security policy (CSP) on these pages while the group is on')),
      h('div', { class: 'notes', 'data-notes': group.id })),
    ...group.rules.map((r) => ruleCard(group, r)),
    group.rules.length
      ? h('div', { class: 'row' }, h('button', { class: 'main', onclick: () => addRule(group) }, '+ Rule'), h('span', { class: 'muted' }, 'If several rules match, the first one wins.'))
      : h('div', { class: 'empty' }, h('b', {}, 'No rules in this group'), h('span', { class: 'muted' }, 'Start from an example or an empty rule.'),
        h('div', { class: 'examples' }, Object.entries(EXAMPLES).map(([name, make]) => h('button', { onclick: () => addRule(group, make()) }, name)), h('button', { class: 'main', onclick: () => addRule(group) }, 'Empty rule'))),
    group.rules.length > 0 && tryPanel(group),
  ];
}

// ---------- "why is it not working" ----------
const step = (level, title, text) => h('div', { class: `step ${level}` }, h('b', {}, { good: '✓', error: '✗', warning: '!' }[level]), h('span', {}, title, text && h('div', { class: 'muted' }, text)));

function tryPanel(group) {
  const out = h('div', { class: 'result', id: 'try-result', 'aria-live': 'polite' });
  const run = async (withServer) => {
    const address = tried.trim();
    if (!address) { out.replaceChildren(); return; }
    if (!parseOrigin(address)) { out.replaceChildren(step('error', 'Enter a full address, starting with https://')); return; }
    const { results } = simulate(state, address);
    const hit = results.find((r) => r.group === group) || results[0];
    if (!hit) { out.replaceChildren(step('error', 'No rule matches this address.', nearMiss(group, address))); return; }
    const steps = [step(hit.on ? 'good' : 'error', `Matches "${hit.rule.name || hit.rule.url}"${hit.group === group ? '' : ` in the group "${hit.group.name}"`}`, hit.off && `${hit.off}, so it is not used.`)];
    const first = results.find((r) => r.on);
    if (hit.on && first !== hit) steps.push(step('error', `"${first.rule.name || first.rule.url}" in "${first.group.name}" comes first and wins.`));
    const c = compile(state, { all: true });
    for (const p of c.problems.filter((x) => x.ruleId === hit.rule.id && x.level === 'error')) steps.push(step('error', p.text));
    for (const p of (status.refused || []).filter((x) => x.ruleId === hit.rule.id)) steps.push(step('error', p.text));
    steps.push(hit.redirected ? h('div', { class: 'step good' }, h('b', {}, '→'), h('span', { class: 'mono' }, hit.final)) : step('good', 'The address stays the same.'));
    for (const x of hit.headers) steps.push(h('div', { class: 'step good' }, h('b', {}, '+'), h('span', { class: 'mono' }, `${x.on === 'response' ? 'response ' : ''}${x.op} ${x.name}${x.op === 'remove' ? '' : `: ${x.value}`}`)));
    const only = { ...state, enabled: true, groups: [{ ...hit.group, enabled: true, rules: [{ ...hit.rule, enabled: true }] }] };
    const missing = await missingAccess(compile(only));
    steps.push(missing.length ? step('error', `No access to ${missing.map(siteName).join(', ')}.`, 'Chrome ignores rules silently without access. Use "Allow access".') : step('good', 'Chrome has access to these sites.'));
    out.replaceChildren(...steps);
    if (withServer && hit.redirected && !missing.length) {
      const waiting = step('warning', 'Asking your server...');
      out.append(waiting);
      waiting.replaceWith(...(await checkServer(hit.final)).map((s) => step(s.level, s.title, s.text)));
    }
  };
  setTimeout(() => run(false));
  return h('div', { class: 'panel' }, h('h3', {}, 'Try an address'),
    h('div', { class: 'row' },
      h('input', { id: 'try', class: 'mono grow', value: tried, placeholder: 'Paste an address from the Network tab', 'aria-label': 'Address to try', spellcheck: 'false', oninput: (e) => { tried = e.target.value; run(false); }, onkeydown: (e) => { if (e.key === 'Enter') run(true); } }),
      h('button', { title: 'Sends one OPTIONS request to the target. Your data is not changed.', onclick: () => run(true) }, 'Check server')), out);
}

// The most common mistakes: another scheme, www, or a missing part of the path.
function nearMiss(group, address) {
  const a = parseOrigin(address);
  for (const r of group.rules) {
    const b = parseOrigin(r.url);
    if (!a || !b || r.match === 'regex') continue;
    if (a.host === b.host && a.scheme !== b.scheme) return `Your rule starts with ${b.scheme}://, this address with ${a.scheme}://.`;
    if (a.host.replace(/^www\./, '') === b.host.replace(/^www\./, '') && a.host !== b.host) return `Your rule is for ${b.host}, this address is on ${a.host}.`;
    if (a.host === b.host && a.origin !== b.origin) return `The ports are different: ${b.origin} and ${a.origin}.`;
    if (a.origin === b.origin) return `The site is right, but the path is different from ${r.url}`;
  }
  return null;
}

// ---------- other views ----------
function valuesView() {
  return [h('h2', {}, 'Shared values'),
    h('p', { class: 'muted' }, 'Save a token or address once and use it in any rule as {{name}}. When it changes, paste the new one here. Values stay on this computer.'),
    ...state.values.map((v) => {
      const input = h('input', { type: 'password', class: 'mono', value: v.value, placeholder: 'Value', 'aria-label': `Value of ${v.name}`, spellcheck: 'false', autocomplete: 'off', oninput: (e) => { v.value = e.target.value; changed(); } });
      return h('div', { class: 'panel value' },
        h('input', { class: 'mono', value: v.name, placeholder: 'name', 'aria-label': 'Name', spellcheck: 'false', oninput: (e) => { v.name = e.target.value.replace(/[^\w.-]/g, ''); if (e.target.value !== v.name) e.target.value = v.name; changed(); } }),
        input, h('button', { onclick: (e) => { const hidden = input.type === 'password'; input.type = hidden ? 'text' : 'password'; e.target.textContent = hidden ? 'Hide' : 'Show'; } }, 'Show'),
        h('button', { class: 'quiet', 'aria-label': `Delete ${v.name}`, onclick: () => removeWithUndo(state.values, v, 'Value deleted') }, 'Delete'),
        h('span', { class: 'muted', 'data-value': v.id }));
    }),
    h('div', {}, h('button', { class: 'main', onclick: () => {
      let name = 'token', n = 2; while (state.values.some((v) => v.name === name)) name = `token${n++}`;
      state.values.push({ id: newId(), name, value: '' }); changed({ redraw: true }); [...document.querySelectorAll('.value input[type=password]')].at(-1)?.focus();
    } }, '+ Value'))];
}

function download(data) {
  const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: `localswitch-${new Date().toISOString().slice(0, 10)}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

function ioView() {
  let which = 'all', secrets = false;
  const notes = h('div', { class: 'notes' });
  const read = async (file) => {
    if (!file) return;
    try {
      const data = importData(await file.text());
      merge(state, data); currentId = data.groups[0]?.id || currentId;
      changed({ now: true }); renderSidebar(); refresh();
      notes.replaceChildren(h('div', { class: 'note good' }, `Imported ${plural(data.groups.length, 'group')} from ${data.source}. They are switched off until you turn them on.`), ...data.notes.map((n) => h('div', { class: 'note warning' }, n)));
    } catch (e) { notes.replaceChildren(h('div', { class: 'note error' }, e.message)); }
  };
  return [h('h2', {}, 'Import and export'),
    h('div', { class: 'panel' }, h('h3', {}, 'Import'), h('p', { class: 'muted' }, 'A LocalSwitch or ModHeader export (JSON). Your current groups stay.'),
      h('input', { type: 'file', id: 'import-file', accept: '.json,application/json', 'aria-label': 'File to import', onchange: (e) => read(e.target.files[0]) }), notes),
    h('div', { class: 'panel' }, h('h3', {}, 'Export'),
      h('div', { class: 'field' }, h('span', {}, 'What'), select({ all: 'All groups', ...Object.fromEntries(state.groups.map((g) => [g.id, g.name])) }, 'all', 'What to export', (v) => { which = v; })),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', onchange: (e) => { secrets = e.target.checked; } }), 'Include tokens and shared values. Do not share such a file.'),
      h('div', {}, h('button', { class: 'main', id: 'export', onclick: () => {
        const { data, removed } = exportData(state, { groupIds: which === 'all' ? null : [which], secrets });
        download(data); toast(removed ? `Exported. ${plural(removed, 'secret value')} left empty.` : 'Exported.');
      } }, 'Export')))];
}

const p = (...x) => h('p', {}, ...x), code = (x) => h('code', {}, x);
const helpView = () => [h('div', { class: 'help' }, h('h2', {}, 'Help'),
  h('h3', {}, 'How an address is replaced'),
  p('Starts with: ', code('https://prod.com/api/'), ' to ', code('http://localhost/api2/'), ' turns ', code('https://prod.com/api/method'), ' into ', code('http://localhost/api2/method'), '.'),
  p('Wildcard: ', code('*'), ' stands for any text. The first ', code('*'), ' in the target is filled with the first one in the address.'),
  p('Regular expression: use ', code('$1'), ' to ', code('$9'), ' in the target. Lookahead and backreferences do not work in Chrome.'),
  h('h3', {}, 'My server gets no Authorization header'),
  p('Chrome removes the page\'s own token when it redirects to another site. Add an Authorization header to the rule. Shared values help: paste a new token in one place.'),
  h('h3', {}, 'CORS errors'),
  p('"Fix CORS" adds the response headers. Before some requests (JSON, tokens), Chrome first sends an OPTIONS request. If your server answers it with an error such as 404, no extension can help: turn on CORS in your server. "Check server" tells you.'),
  h('h3', {}, 'Chrome asks to access devices on your local network'),
  p('Since version 142, Chrome asks before a public site may reach localhost. Choose Allow. If you blocked it, change it with the icon to the left of the address.'),
  h('h3', {}, 'A local script does not load'),
  p('The page may forbid it with a content security policy: turn that off for the group. If the script tag has an ', code('integrity'), ' attribute, the replaced file is always refused.'),
  h('h3', {}, 'WebSockets'), p('Chrome does not let extensions redirect them.'),
  h('h3', {}, 'Privacy'), p('LocalSwitch has no account, no tracking and no ads. Your rules stay in this browser. "Check server" contacts only the target address you entered.'),
  h('h3', {}, 'About'), p('Free software under the GPL-3.0 license. ', h('a', { href: 'https://github.com/corundex/local-switch', target: '_blank', rel: 'noopener' }, 'Source code'), ' · ', h('a', { href: 'https://github.com/corundex/local-switch/issues', target: '_blank', rel: 'noopener' }, 'Report a problem'), ' · ', h('a', { href: 'https://www.krakenhub.org/', target: '_blank', rel: 'noopener' }, 'Other tools')))];

function searchView(text) {
  const q = text.toLowerCase();
  const found = state.groups.flatMap((g) => g.rules.filter((r) => [g.name, r.name, r.url, r.redirect.to, ...r.headers.flatMap((x) => [x.name, x.value])].join('\n').toLowerCase().includes(q)).map((r) => [g, r]));
  let last = null;
  return [h('h2', {}, `${plural(found.length, 'rule')} with "${text}"`), h('div', { id: 'access' }), ...found.flatMap(([g, r]) => { const title = g !== last && h('h3', {}, g.name, g.enabled ? '' : ' (off)'); last = g; return [title, ruleCard(g, r)].filter(Boolean); })];
}

const welcome = () => [h('div', { class: 'empty' }, h('h2', {}, 'Switch a site between production and your computer'),
  h('span', { class: 'muted' }, 'A group holds all rules of one project. Turn the whole group on or off with one click.'),
  h('div', { class: 'examples' }, h('button', { class: 'main', onclick: addGroup }, 'Create the first group'), h('button', { onclick: () => { view = 'io'; render(); } }, 'Import from ModHeader')))];

function addGroup() {
  const g = newGroup({ name: state.groups.length ? 'New group' : 'My project' });
  state.groups.push(g); currentId = g.id; view = 'group'; $('search').value = '';
  changed({ redraw: true, now: true });
  document.querySelector('.title input[aria-label="Group name"]')?.select();
}

// ---------- drawing ----------
function render() {
  if (view === 'group' && !current()) currentId = state.groups[0]?.id || null;
  renderSidebar();
  const q = $('search').value.trim();
  const parts = q ? searchView(q) : view === 'values' ? valuesView() : view === 'io' ? ioView() : view === 'help' ? helpView() : current() ? groupView(current()) : welcome();
  $('view').replaceChildren(...parts.filter(Boolean));
  refresh();
}

// Notes, problem dots and access, without touching the fields the user is typing in.
let refreshing = 0;
async function refresh() {
  const c = compile(state, { all: true });
  const live = compile(state);
  for (const el of document.querySelectorAll('[data-notes]')) {
    const id = el.dataset.notes;
    const list = [...c.problems, ...(status.refused || []).map((x) => ({ ...x, level: 'error' }))].filter((x) => (x.ruleId ? x.ruleId === id : x.groupId === id));
    const rule = state.groups.flatMap((g) => g.rules).find((r) => r.id === id);
    const tokens = (rule?.headers || []).filter((x) => x.enabled && x.op !== 'remove').map((x) => jwtInfo(x.value.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (_, n) => state.values.find((v) => v.name === n)?.value || ''))).filter(Boolean);
    el.replaceChildren(...list.map((x) => h('div', { class: `note ${x.level}` }, x.text)), ...tokens.map((t) => h('div', { class: `note ${t.expired ? 'error' : t.soon ? 'warning' : 'info'}` }, t.text)));
  }
  for (const v of state.values) { const el = document.querySelector(`[data-value="${v.id}"]`); if (el) { const t = jwtInfo(v.value); el.textContent = t?.text || ''; el.style.color = t?.expired ? 'var(--error)' : ''; } }
  for (const g of state.groups) { const dot = document.querySelector(`[data-group="${g.id}"] .dot`); if (dot) dot.hidden = !live.problems.some((x) => x.groupId === g.id && x.level === 'error'); }

  const turn = ++refreshing;
  const box = $('access');
  if (!box) return;
  const missing = await missingAccess(live);
  if (turn !== refreshing) return;
  const parts = [];
  if (status.error) parts.push(h('div', { class: 'notice' }, h('b', {}, 'Chrome refused the rules, the previous ones are still used. '), status.error));
  if (missing.length) {
    parts.push(h('div', { class: 'notice row' }, h('span', { class: 'grow' }, `The active rules need access to ${missing.map(siteName).join(', ')}. Without it, Chrome ignores them silently.`),
      h('button', { class: 'main', onclick: () => chrome.permissions.request({ origins: missing }) }, 'Allow access'),
      missing[0] !== '*://*/*' && h('button', { title: 'Then new rules work without asking again', onclick: () => chrome.permissions.request({ origins: ['*://*/*'] }) }, 'Allow all sites')));
  }
  box.replaceChildren(...parts); box.hidden = !parts.length;
}

$('add-group').onclick = addGroup;
$('search').oninput = render;
for (const [id, name] of [['open-values', 'values'], ['open-io', 'io'], ['open-help', 'help']]) $(id).onclick = () => { view = name; $('search').value = ''; render(); };
document.addEventListener('keydown', (e) => { if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { e.preventDefault(); $('search').focus(); } });
render();
