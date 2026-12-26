// Pictures for the docs, with invented data: node tools/screenshots.mjs
import path from 'node:path';
import { openDemo, root } from './demo.mjs';
const out = path.join(root, 'docs/images');

const b = await openDemo('ext-shots');
const page = await b.context.newPage();
const cdp = await b.context.newCDPSession(page);
const size = (width, height) => cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: false });
const wait = () => new Promise((r) => setTimeout(r, 400));
await size(1180, 700);
await page.goto(`chrome-extension://${b.id}/src/editor.html`); await wait();
await page.screenshot({ path: `${out}/editor.png` });
await page.locator('#try').fill('https://shop.example/api/orders?page=2'); await wait();
await page.locator('.panel', { has: page.locator('#try') }).screenshot({ path: `${out}/try.png` });
await page.getByRole('button', { name: 'Shared values' }).click(); await wait();
await size(1180, 330); await page.screenshot({ path: `${out}/values.png` });
await size(340, 400);
await page.goto(`chrome-extension://${b.id}/src/popup.html`); await wait();
await page.screenshot({ path: `${out}/popup.png`, clip: { x: 0, y: 0, width: 340, height: await page.evaluate(() => Math.ceil(document.querySelector('.links').getBoundingClientRect().bottom)) } });
await b.close();
