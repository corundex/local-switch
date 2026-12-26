// Finds a JWT in a text ("Bearer eyJ...") and reads when it expires. Nothing is verified or sent anywhere.
export function jwtInfo(text, now = Date.now()) {
  const m = /\beyJ[\w-]+\.([\w-]+)\.[\w-]*/.exec(text || '');
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const data = JSON.parse(decodeURIComponent([...atob(b64)].map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')));
    if (typeof data.exp !== 'number') return { expired: false, text: 'Token without an end date' };
    const left = data.exp * 1000 - now;
    const minutes = Math.round(Math.abs(left) / 60000);
    const span = minutes < 1 ? 'less than a minute' : minutes < 60 ? `${minutes} min` : minutes < 2880 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} days`;
    return { expired: left <= 0, soon: left > 0 && left < 5 * 60000, text: left <= 0 ? `Token expired ${span} ago` : `Token valid for ${span}` };
  } catch { return null; }
}
