import { compile } from './compile.js';
import { onlyGroup } from './model.js';
import { h, toggle, load, save, missingAccess, siteName, plural } from './common.js';

const app = document.getElementById('app');
let state = await load();
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

const pageSite = (() => { try { const u = new URL(tab.url); return /^https?:$/.test(u.protocol) ? u.hostname : null; } catch { return null; } })();

// Opening the popup allows reading which rules worked on this tab, without an extra permission.
async function hits() {
  const { status } = await chrome.storage.session.get('status');
  if (!tab || !status?.owners) return {};
  try {
    const { rulesMatchedInfo } = await chrome.declarativeNetRequest.getMatchedRules({ tabId: tab.id, minTimeStamp: status.at });
    const count = {};
    for (const m of rulesMatchedInfo) { const id = status.owners[m.rule.ruleId]?.groupId; if (id) count[id] = (count[id] || 0) + 1; }
    return count;
  } catch { return {}; }
}

// Read the newest rules first: the editor may have changed them while this popup is open.
async function change(fn) { state = await load(); fn(state); await save(state); await render(); }

async function render() {
  const all = compile(state);
  const [missing, count, pageAllowed] = await Promise.all([missingAccess(all), hits(),
    pageSite ? chrome.permissions.contains({ origins: [`*://${pageSite}/*`] }) : true]);
  document.body.classList.toggle('paused', !state.enabled);
  document.getElementById('main').replaceChildren(toggle(state.enabled, 'All groups', (on) => change((s) => { s.enabled = on; })));

  const parts = [];
  if (!state.groups.length) parts.push(h('div', { class: 'empty' }, h('b', {}, 'No rules yet'), h('span', { class: 'muted' }, 'Create a group for your project, for example "Shop local", and add the addresses to redirect.')));
  if (missing.length) {
    parts.push(h('div', { class: 'notice' }, h('span', {}, `Chrome needs your permission for ${missing.slice(0, 4).map(siteName).join(', ')}${missing.length > 4 ? ` and ${missing.length - 4} more` : ''}.`),
      h('button', { class: 'main', onclick: async () => { if (await chrome.permissions.request({ origins: missing })) render(); } }, 'Allow access')));
  } else if (!pageAllowed && all.rules.length) {
    parts.push(h('div', { class: 'notice' }, h('span', {}, `Rules do not work on ${pageSite} yet. Allow it if this is the page you test.`),
      h('button', { onclick: async () => { if (await chrome.permissions.request({ origins: [`*://${pageSite}/*`] })) render(); } }, `Allow ${pageSite}`)));
  }
  for (const g of state.groups) {
    const errors = all.problems.filter((p) => p.groupId === g.id && p.level === 'error').length;
    const on = g.rules.filter((r) => r.enabled).length;
    const info = errors ? h('span', { class: 'muted bad' }, plural(errors, 'problem'))
      : g.enabled && count[g.id] ? h('span', { class: 'muted hit' }, `Used ${plural(count[g.id], 'time')} on this page`)
      : h('span', { class: 'muted' }, `${on} of ${plural(g.rules.length, 'rule')} on`);
    parts.push(h('div', { class: `group row${g.enabled ? '' : ' off'}` },
      toggle(g.enabled, g.name, (v) => change((s) => { const now = s.groups.find((x) => x.id === g.id); if (now) now.enabled = v; if (v) s.enabled = true; })),
      h('div', { class: 'grow', style: 'min-width:0' }, h('div', { class: 'name', title: g.name }, g.name), info),
      state.groups.length > 1 && h('button', { class: 'only', title: 'Turn this group on and all others off', onclick: () => change((s) => onlyGroup(s, g.id)) }, 'Only this')));
  }
  app.replaceChildren(...parts);
}

document.getElementById('edit').onclick = () => { chrome.runtime.openOptionsPage(); window.close(); };
document.getElementById('reload').onclick = () => { if (tab) chrome.tabs.reload(tab.id, { bypassCache: true }); window.close(); };
document.getElementById('reload').disabled = !pageSite;
chrome.storage.session.onChanged.addListener(async () => { state = await load(); render(); });
render();
