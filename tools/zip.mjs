// Packs only what the extension needs: npm run zip
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json')));
const out = path.join(root, 'dist', `localswitch-${version}.zip`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.rmSync(out, { force: true });
execFileSync('zip', ['-qr', out, 'manifest.json', 'src', 'icons', '-x', '*.DS_Store', 'icons/*.svg'], { cwd: root });
console.log(out, fs.statSync(out).size, 'bytes');
