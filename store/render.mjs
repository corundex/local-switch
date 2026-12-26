// Draws the store pictures from the real extension with invented data: node store/render.mjs
import fs from 'node:fs';
import path from 'node:path';
import { openDemo, root } from '../tools/demo.mjs';

const b = await openDemo('ext-store');
const base = `chrome-extension://${b.id}`;
const wait = (page) => page.waitForTimeout(400);
// Playwright takes these pages at normal size, so ask Chrome itself for double size: sharp when scaled
const size = async (page, width, height) => {
  page.cdp ??= await b.context.newCDPSession(page);
  await page.cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false }); await wait(page);
};
const shot = async (page, clip) => {
  const { data } = await page.cdp.send('Page.captureScreenshot', { format: 'png', ...(clip && { clip: { ...clip, scale: 1 } }) });
  return `data:image/png;base64,${data}`;
};
const box = (locator) => locator.evaluate((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return { x: x + scrollX, y: y + scrollY, width, height }; });
const open = async (file, width, height, colorScheme = 'light') => {
  const page = await b.context.newPage();
  await page.emulateMedia({ colorScheme });
  await size(page, width, height);
  await page.goto(`${base}/src/${file}`); await wait(page);
  return page;
};
const popupShot = async (scheme) => {
  const page = await open('popup.html', 340, 400, scheme);
  const height = await page.evaluate(() => Math.ceil(document.querySelector('.links').getBoundingClientRect().bottom));
  return shot(page, { x: 0, y: 0, width: 340, height });
};

const popup = await popupShot('light');
const page = await open('editor.html', 1100, 700);
const editor = await shot(page);
const tryPanel = page.locator('.panel', { has: page.locator('#try') });
const tryAddress = async (address) => { await page.locator('#try').fill(address); await wait(page); await page.evaluate(() => document.activeElement.blur()); return shot(page, await box(tryPanel)); };
await size(page, 900, 1500); // high enough to need no scrollbar
const good = await tryAddress('https://shop.example/api/orders?page=2');
const bad = await tryAddress('https://www.shop.example/api/orders?page=2');
await page.getByRole('button', { name: 'Shared values' }).click(); await wait(page);
const value = await shot(page, await box(page.locator('.panel.value').first()));
const dark = await shot(await open('editor.html', 1100, 700, 'dark'));

const icon = `data:image/svg+xml;base64,${fs.readFileSync(path.join(root, 'icons/icon.svg')).toString('base64')}`;
const style = `<style>
  * { box-sizing: border-box; margin: 0; }
  body { width: 100vw; height: 100vh; overflow: hidden; font-family: system-ui, sans-serif; color: #f2f7f6;
    background: radial-gradient(circle at 90% 0, #0f766e, transparent 60%), radial-gradient(circle at 0 100%, #134e4a, transparent 55%), #0b1716; }
  h1 { font-size: 54px; line-height: 1.12; letter-spacing: -1px; } b { color: #5eead4; }
  p { font-size: 25px; line-height: 1.45; color: #c5d6d3; }
  img { display: block; } .ui { border-radius: 12px; box-shadow: 0 20px 60px #0009; }
  .side { height: 100%; padding: 0 70px; display: flex; gap: 60px; align-items: center; } .side > div { flex: 1; display: grid; gap: 26px; }
  .top { height: 100%; padding: 46px 70px 0; display: flex; flex-direction: column; align-items: center; text-align: center; gap: 14px; } .top .ui { margin-top: 16px; }
  .route { font: 21px/1.5 ui-monospace, Menlo, monospace; color: #c5d6d3; } .route b { font-weight: 400; }
</style>`;
const pictures = {
  'screenshot-1.png': [1280, 800, `<main class="side"><div><h1>The real site.<br><b>Your local API.</b></h1>
    <p>Redirect API calls and scripts to localhost, and set the headers your server expects.</p>
    <p class="route">https://shop.example/api/<br><b>→ http://localhost:3000/api/</b></p></div><img class="ui" width="510" src="${popup}"></main>`],
  'screenshot-2.png': [1280, 800, `<main class="top"><h1>One group, <b>one switch</b> per project</h1>
    <p>Every rule and every header has its own switch too.</p><img class="ui" width="1040" src="${editor}"></main>`],
  'screenshot-3.png': [1280, 800, `<main class="top"><h1>See <b>why</b> a rule works, or does not</h1>
    <p>Paste an address from the Network tab.</p><img class="ui" width="800" src="${good}"><img class="ui" width="800" src="${bad}"></main>`],
  'screenshot-4.png': [1280, 800, `<main class="top" style="justify-content:center;padding-top:0;gap:26px"><h1>Paste a new token <b>once</b></h1>
    <p>Every rule uses it as <b>{{token}}</b>, and you see when a JWT expires.</p><img class="ui" width="1100" src="${value}"></main>`],
  'screenshot-5.png': [1280, 800, `<main class="top"><h1>Light or dark. <b>Open source.</b></h1>
    <p>No account, no ads, no tracking. It works only on the sites you allow.</p><img class="ui" width="1040" src="${dark}"></main>`],
  'promo-440x280.png': [440, 280, `<main class="side" style="padding:0 34px;gap:24px"><img width="104" src="${icon}">
    <div style="gap:8px"><h1 style="font-size:36px">LocalSwitch</h1><p style="font-size:18px">Test local code<br>on the real site</p></div></main>`],
};
const canvas = await b.context.newPage();
for (const [name, [width, height, html]] of Object.entries(pictures)) {
  await canvas.setViewportSize({ width, height });
  await canvas.setContent(`<!doctype html><meta charset="utf-8">${style}${html}`); await wait(canvas);
  await canvas.screenshot({ path: path.join(root, 'store', name), scale: 'css' });
}
await b.close();
