// Shape of the saved data. No Chrome APIs here, so it can be tested in Node.
export const STATE_VERSION = 1;

export const newId = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const newHeader = (patch = {}) => ({ id: newId(), enabled: true, on: 'request', op: 'set', name: '', value: '', ...patch });

export const newRule = (patch = {}) => ({
  id: newId(), enabled: true, name: '', match: 'prefix', url: '',
  redirect: { enabled: true, to: '' }, cors: true, headers: [], ...patch,
});

export const newGroup = (patch = {}) => ({ id: newId(), enabled: true, name: 'New group', pages: [], relaxCsp: false, rules: [], ...patch });

export const emptyState = () => ({ version: STATE_VERSION, enabled: true, groups: [], values: [] });

const str = (v, fallback = '') => (typeof v === 'string' ? v : fallback);
const oneOf = (v, list) => (list.includes(v) ? v : list[0]);
const arr = (v) => (Array.isArray(v) ? v : []).filter((x) => x && typeof x === 'object');

// Accepts anything (old versions, hand-edited files) and returns a valid state.
export function normalize(input) {
  const s = input && typeof input === 'object' ? input : {};
  const used = new Set();
  const id = (v) => { const out = str(v) && !used.has(v) ? v : newId(); used.add(out); return out; };
  return {
    version: STATE_VERSION,
    enabled: s.enabled !== false,
    groups: arr(s.groups).map((g) => ({
      id: id(g.id), enabled: g.enabled !== false, name: str(g.name, 'Group'),
      pages: (Array.isArray(g.pages) ? g.pages : []).filter((p) => typeof p === 'string'),
      relaxCsp: g.relaxCsp === true,
      rules: arr(g.rules).map((r) => ({
        id: id(r.id), enabled: r.enabled !== false, name: str(r.name),
        match: oneOf(r.match, ['prefix', 'wildcard', 'regex']), url: str(r.url),
        redirect: { enabled: r.redirect?.enabled !== false && !!r.redirect, to: str(r.redirect?.to) },
        cors: r.cors !== false,
        headers: arr(r.headers).map((h) => ({
          id: id(h.id), enabled: h.enabled !== false, on: oneOf(h.on, ['request', 'response']),
          op: oneOf(h.op, ['set', 'append', 'remove']), name: str(h.name), value: str(h.value),
        })),
      })),
    })),
    values: arr(s.values).map((v) => ({ id: id(v.id), name: str(v.name), value: str(v.value) })),
  };
}

export const copyRule = (r) => normalize({ groups: [{ rules: [{ ...structuredClone(r), id: '', headers: r.headers.map((h) => ({ ...h, id: '' })) }] }] }).groups[0].rules[0];

export const copyGroup = (g) => ({ ...structuredClone(g), id: newId(), name: `${g.name} (copy)`, enabled: false, rules: g.rules.map(copyRule) });

// "Only this": one group on, all others off. The rules keep their own switches.
export function onlyGroup(state, id) {
  for (const g of state.groups) g.enabled = g.id === id;
  state.enabled = true;
}
