// Export and import. Secrets stay out of an export unless the user asks for them.
import { normalize, newGroup, newRule, newHeader, newId } from './model.js';

const SECRET_NAME = /auth|token|secret|cookie|password|passwd|api-?key|x-key|session|credential/i;
const looksSecret = (name, value) => SECRET_NAME.test(name) || /\beyJ[\w-]+\.[\w-]+/.test(value);

export function exportData(state, { groupIds = null, secrets = false } = {}) {
  const s = structuredClone(state);
  const groups = s.groups.filter((g) => !groupIds || groupIds.includes(g.id));
  let removed = 0;
  if (!secrets) {
    for (const h of groups.flatMap((g) => g.rules).flatMap((r) => r.headers)) {
      if (h.value && !/^[^{]*\{\{[^}]+\}\}$/.test(h.value) && looksSecret(h.name, h.value)) { h.value = ''; removed++; }
    }
    for (const v of s.values) if (v.value) { v.value = ''; removed++; }
  }
  return { data: { app: 'LocalSwitch', version: s.version, groups, values: s.values }, removed };
}

// ModHeader: one profile or a list of profiles, https://modheader.com/docs/advanced/api
const isModHeader = (d) => (Array.isArray(d) ? d : [d]).some((p) => p && typeof p === 'object' && !p.groups && (Array.isArray(p.headers) || Array.isArray(p.respHeaders)));

function fromModHeader(data) {
  const notes = [];
  const groups = (Array.isArray(data) ? data : [data]).filter((p) => p && typeof p === 'object').map((p, i) => {
    const name = p.title || `ModHeader profile ${i + 1}`;
    const list = (items, on) => (items || []).filter((h) => h?.name).map((h) => newHeader({
      enabled: h.enabled !== false, on, name: h.name, value: h.value ?? '', op: h.appendMode === true || h.appendMode === 'append' ? 'append' : 'set' }));
    const headers = () => [...list(p.headers, 'request'), ...list(p.respHeaders, 'response')];
    const filters = [...(p.urlFilters || []), ...(p.filters || []).filter((f) => f.type === 'urls')].filter((f) => f?.urlRegex);
    const plain = { redirect: { enabled: false, to: '' } };
    const rules = filters.length
      ? filters.map((f) => newRule({ ...plain, match: 'regex', url: f.urlRegex, enabled: f.enabled !== false, headers: headers() }))
      : headers().length ? [newRule({ ...plain, match: 'wildcard', url: '*', headers: headers() })] : [];
    for (const r of p.urlReplacements || []) {
      if (r?.name) rules.push(newRule({ match: 'regex', url: r.name, enabled: r.enabled !== false, redirect: { enabled: true, to: r.value ?? '' } }));
    }
    if (!filters.length && headers().length) notes.push(`"${name}" had no address filter, so its headers go to every site. Set an address before you turn it on.`);
    if (p.excludeUrlFilters?.length) notes.push(`"${name}" used exclude filters, which are not supported.`);
    if ((p.urlReplacements || []).length) notes.push(`Check the redirects in "${name}": they were imported as regular expressions.`);
    return newGroup({ name, enabled: false, rules });
  });
  return { groups, values: [], notes };
}

export function importData(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('This file is not valid JSON.'); }
  if (isModHeader(data)) return { ...fromModHeader(data), source: 'ModHeader' };
  if (!data || !Array.isArray(data.groups)) throw new Error('This is not a LocalSwitch or ModHeader export.');
  const s = normalize(data);
  // New ids, and switched off: an imported file never changes requests by itself.
  const groups = s.groups.map((g) => ({ ...g, id: newId(), enabled: false, rules: g.rules.map((r) => ({ ...r, id: newId(), headers: r.headers.map((h) => ({ ...h, id: newId() })) })) }));
  return { groups, values: s.values, notes: [], source: 'LocalSwitch' };
}

export function merge(state, imported) {
  state.groups.push(...imported.groups);
  for (const v of imported.values) {
    const old = state.values.find((x) => x.name === v.name);
    if (!old) state.values.push({ ...v, id: newId() }); else if (!old.value) old.value = v.value;
  }
}
