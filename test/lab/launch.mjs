import { chromium } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROD_PORT } from './servers.mjs';

export function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = path.join(os.homedir(), 'Library/Caches/ms-playwright');
  const dirs = fs.readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => b.split('-')[1] - a.split('-')[1]);
  for (const d of dirs) {
    for (const arch of ['chrome-mac-x64', 'chrome-mac-arm64']) {
      const p = path.join(base, d, arch, 'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing');
      if (fs.existsSync(p)) return p;
    }
  }
  throw new Error('Chrome for Testing not found, set CHROME=<path>');
}

// publicProd: Chrome treats the fake production site as a public address, as in real life.
export async function launch(extension, { publicProd = true, headless = true, args = [] } = {}) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'local-switch-'));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: findChrome(), headless: false, ignoreHTTPSErrors: true, viewport: null,
    args: [
      ...(headless ? ['--headless=new'] : []),
      `--disable-extensions-except=${extension}`, `--load-extension=${extension}`,
      '--host-resolver-rules=MAP *.test 127.0.0.1', '--ignore-certificate-errors',
      ...(publicProd ? [`--ip-address-space-overrides=127.0.0.1:${PROD_PORT}=public`] : []), ...args,
    ],
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker', { timeout: 15000 });
  const id = new URL(worker.url()).host;
  return { context, worker, id, close: async () => { await context.close(); fs.rmSync(profile, { recursive: true, force: true }); } };
}
