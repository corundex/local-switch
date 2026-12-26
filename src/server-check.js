// Asks the target server what Chrome will ask before a request with JSON or a token.
// Only OPTIONS is sent, so nothing on the server changes.
export async function checkServer(url, { fetcher = fetch, timeout = 5000 } = {}) {
  const origin = new URL(url).origin;
  let res;
  try {
    res = await fetcher(url, { method: 'OPTIONS', cache: 'no-store', credentials: 'omit', redirect: 'manual', signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    if (e?.name === 'TimeoutError') return [{ level: 'error', title: `${origin} did not answer within ${timeout / 1000} seconds.` }];
    return [{ level: 'error', title: `Nothing answers at ${origin}.`, text: 'Is your server running, on this port, and with http or https as in the rule?' }];
  }
  if (res.type === 'opaqueredirect') return [{ level: 'warning', title: 'Your server redirects OPTIONS requests.', text: 'Chrome refuses that before requests with JSON or a token. Check the path, for example a missing "/" at the end.' }];
  if (!res.ok) {
    return [{ level: 'good', title: `Your server answers at ${origin}.` },
      { level: 'warning', title: `It answers OPTIONS with ${res.status}.`, text: 'Simple GET requests work. Before requests with JSON or special headers, Chrome sends OPTIONS first and stops on an error. No extension can change that: turn on CORS in your server.' }];
  }
  return [{ level: 'good', title: `Your server answers at ${origin}, also to OPTIONS (${res.status}).` }];
}
