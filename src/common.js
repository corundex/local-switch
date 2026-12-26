import { normalize } from './model.js';

// h('div', {class: 'x', onclick: fn}, child, ...). Text is always set as text, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'checked' || k === 'value' || k === 'disabled') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(9).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const toggle = (checked, label, onchange, props = {}) => h('input', { type: 'checkbox', class: 'switch', role: 'switch', checked, 'aria-label': label, title: label, onchange: (e) => onchange(e.target.checked), ...props });

export const load = async () => normalize((await chrome.storage.local.get('state')).state);
export const save = (state) => chrome.storage.local.set({ state });

export async function missingAccess({ origins, needsAllSites }) {
  if (needsAllSites) return await chrome.permissions.contains({ origins: ['*://*/*'] }) ? [] : ['*://*/*'];
  const have = await Promise.all(origins.map((o) => chrome.permissions.contains({ origins: [o] })));
  return origins.filter((_, i) => !have[i]);
}
export const siteName = (origin) => (origin === '*://*/*' ? 'all sites' : origin.replace(/^\*:\/\//, '').replace(/\/\*$/, ''));
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
