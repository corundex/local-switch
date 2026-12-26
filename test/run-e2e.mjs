// Runs the independent parts of the browser test at the same time, each with its own browser and ports.
import { spawn } from 'node:child_process';
import path from 'node:path';
const parts = ['editor', 'network', 'scripts', 'access'];
const results = await Promise.all(parts.map((part, i) => new Promise((done) => {
  const child = spawn(process.execPath, [path.join(import.meta.dirname, 'e2e.mjs'), part, ...process.argv.slice(2)],
    { env: { ...process.env, LAB_PROD_PORT: 8443 + i, LAB_LOCAL_PORT: 4010 + i } });
  let out = '';
  for (const s of [child.stdout, child.stderr]) s.on('data', (d) => { out += d; });
  child.on('close', (code) => { console.log(out.trim() + '\n'); done(code); });
})));
process.exit(results.some(Boolean) ? 1 : 0);
