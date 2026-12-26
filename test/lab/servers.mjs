// Fake "production" over HTTPS and a local dev server, all on this computer.
// The browser maps *.test to 127.0.0.1, see launch.mjs.
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';

// Each test part runs on its own ports.
export const PROD_PORT = Number(process.env.LAB_PROD_PORT || 8443);
export const LOCAL_PORT = Number(process.env.LAB_LOCAL_PORT || 4010);

const TMP = path.resolve(import.meta.dirname, '../.tmp');

function certificate() {
  const key = path.join(TMP, 'key.pem');
  const cert = path.join(TMP, 'cert.pem');
  if (!fs.existsSync(cert)) {
    fs.mkdirSync(TMP, { recursive: true });
    execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert,
      '-days', '3650', '-subj', '/CN=prod.test', '-addext', 'subjectAltName=DNS:*.test,DNS:prod.test'], { stdio: 'ignore' });
  }
  return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
}

export const PROD_JS = 'window.bundle = "production";';
export const LOCAL_JS = 'window.bundle = "local";';
const sri = 'sha256-' + crypto.createHash('sha256').update(PROD_JS).digest('base64');

const pages = {
  '/': { csp: null, script: '<script src="/static/app.js"></script>' },
  '/csp': { csp: `script-src 'self'; connect-src 'self' https://api.prod.test:${PROD_PORT}`, script: '<script src="/static/app.js"></script>' },
  '/sri': { csp: null, script: `<script src="/static/app.js" integrity="${sri}" crossorigin></script>` },
};

const json = (res, status, headers, data) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(data));
};

export async function startServers() {
  const log = [];
  const note = (where, req) => log.push({ where, method: req.method, host: req.headers.host, url: req.url, headers: req.headers });

  const prod = https.createServer(certificate(), (req, res) => {
    note('prod', req);
    const url = new URL(req.url, 'https://x');
    if (url.pathname === '/static/app.js') {
      res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
      return res.end(PROD_JS);
    }
    if (pages[url.pathname] && !req.headers.host.startsWith('api.')) {
      const page = pages[url.pathname];
      res.writeHead(200, { 'content-type': 'text/html', ...(page.csp && { 'content-security-policy': page.csp }) });
      return res.end(`<!doctype html><title>prod</title><body>${page.script}</body>`);
    }
    // A normal production API that allows its own front end.
    const cors = req.headers.origin ? {
      'access-control-allow-origin': req.headers.origin, 'access-control-allow-credentials': 'true',
      'access-control-allow-headers': req.headers['access-control-request-headers'] || '*',
      'access-control-allow-methods': 'GET,POST,PUT,DELETE', vary: 'origin' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    json(res, 200, cors, { from: 'prod', url: req.url, headers: req.headers });
  });

  // /cors/... has CORS turned on; /open/... answers OPTIONS but sends no CORS headers; the rest rejects OPTIONS.
  const local = http.createServer((req, res) => {
    note('local', req);
    const cors = req.url.startsWith('/cors/') && req.headers.origin ? {
      'access-control-allow-origin': req.headers.origin, 'access-control-allow-credentials': 'true',
      'access-control-allow-headers': req.headers['access-control-request-headers'] || '*',
      'access-control-allow-methods': 'GET,POST,PUT,DELETE' } : {};
    if (req.method === 'OPTIONS') { res.writeHead(/^\/(cors|open)\//.test(req.url) ? 204 : 404, cors); return res.end(); }
    if (req.url.endsWith('.js')) { res.writeHead(200, { 'content-type': 'text/javascript', ...cors }); return res.end(LOCAL_JS); }
    json(res, 200, cors, { from: 'local', method: req.method, url: req.url, headers: req.headers });
  });

  await new Promise((ok, no) => prod.on('error', no).listen(PROD_PORT, '127.0.0.1', ok));
  await new Promise((ok, no) => local.on('error', no).listen(LOCAL_PORT, '127.0.0.1', ok));
  return { log, clear: () => { log.length = 0; }, stop: () => { prod.close(); local.close(); prod.closeAllConnections(); local.closeAllConnections(); } };
}
