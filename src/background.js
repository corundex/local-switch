import { compile } from './compile.js';
import { normalize } from './model.js';

const dnr = chrome.declarativeNetRequest;

async function apply() {
  const { state } = await chrome.storage.local.get('state');
  const current = normalize(state);
  const { rules, owners } = compile(current);

  // One unsupported expression would make Chrome refuse all rules, so check each one first.
  const refused = [], good = [];
  for (const rule of rules) {
    if (rule.condition.regexFilter) {
      const check = await dnr.isRegexSupported({ regex: rule.condition.regexFilter, isCaseSensitive: true, requireCapturing: rule.action.type === 'redirect' });
      if (!check.isSupported) {
        refused.push({ ...owners[rule.id], text: check.reason === 'memoryLimitExceeded' ? 'This expression is too complex for Chrome.' : 'Chrome does not support this regular expression (for example lookahead or backreferences).' });
        continue;
      }
    }
    good.push(rule);
  }

  let error = null;
  try {
    const old = await dnr.getDynamicRules();
    await dnr.updateDynamicRules({ removeRuleIds: old.map((r) => r.id), addRules: good });
  } catch (e) {
    error = String(e.message || e); // Chrome keeps the previous rules in this case
  }
  await chrome.storage.session.set({ status: { refused, error, owners, count: error ? null : good.length, at: Date.now() } });
  const active = current.enabled && good.length > 0;
  await chrome.action.setIcon({ path: Object.fromEntries([16, 32].map((n) => [n, `/icons/${active ? '' : 'off-'}${n}.png`])) });
  await chrome.action.setTitle({ title: active ? `LocalSwitch: ${current.groups.filter((g) => g.enabled).map((g) => g.name).join(', ')}` : 'LocalSwitch: off' });
}

// One after another: two quick changes must not mix.
let queue = Promise.resolve();
const schedule = () => (queue = queue.then(apply).catch((e) => console.error(e)));

chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.state) schedule(); });
chrome.runtime.onStartup.addListener(schedule);
chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await dnr.setExtensionActionOptions({ displayActionCountAsBadgeText: true });
  await chrome.action.setBadgeBackgroundColor({ color: '#0f766e' });
  await schedule();
  if (reason === 'install') chrome.runtime.openOptionsPage();
});
