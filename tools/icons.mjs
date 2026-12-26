// Renders icons/icon.svg to all PNG sizes; "off-" versions are grey. Usage: node tools/icons.mjs
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { findChrome } from '../test/lab/launch.mjs';

const dir = path.resolve(import.meta.dirname, '../icons');
const svg = fs.readFileSync(path.join(dir, 'icon.svg'), 'utf8');
const browser = await chromium.launch({ executablePath: findChrome() });
const page = await browser.newPage();
for (const [prefix, sizes, filter] of [['', [16, 32, 48, 128], 'none'], ['off-', [16, 32], 'grayscale(1) opacity(.55)']]) {
  for (const n of sizes) {
    await page.setViewportSize({ width: n, height: n });
    await page.setContent(`<style>body{margin:0}svg{display:block;width:${n}px;height:${n}px;filter:${filter}}</style>${svg}`);
    await page.screenshot({ path: path.join(dir, `${prefix}${n}.png`), omitBackground: true });
  }
}
await browser.close();
