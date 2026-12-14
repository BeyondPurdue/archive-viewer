#!/usr/bin/env node
// Stage a self-contained package for the platform this runs on: the app, its production node_modules
// (native DuckDB for this platform) and this Node.js runtime. Run after `npm ci --omit=dev`.
// usage: node tools/package.mjs <stage folder>
// Layout: <stage>/app/..., <stage>/runtime/node[.exe], <stage>/<launchers>, README.txt, LICENSE, NOTICE
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stage = path.resolve(process.argv[2] || 'dist/stage');
const win = process.platform === 'win32';
fs.rmSync(stage, { recursive: true, force: true });
const cp = (a, b) => fs.cpSync(path.join(root, a), path.join(stage, b), { recursive: true, dereference: true });
for (const d of ['bin', 'lib', 'server', 'web', 'node_modules']) cp(d, `app/${d}`);
for (const f of ['package.json', 'README.md', 'tools/make-demo.mjs']) cp(f, `app/${f}`);
for (const f of ['LICENSE', 'NOTICE']) cp(f, f);
fs.mkdirSync(path.join(stage, 'runtime'), { recursive: true });
fs.copyFileSync(process.execPath, path.join(stage, 'runtime', win ? 'node.exe' : 'node'));
if (!win) fs.chmodSync(path.join(stage, 'runtime', 'node'), 0o755);
for (const lic of [path.join(path.dirname(process.execPath), 'LICENSE'), path.join(path.dirname(process.execPath), '..', 'LICENSE')])
  if (fs.existsSync(lic)) { fs.copyFileSync(lic, path.join(stage, 'runtime', 'NODE-LICENSE.txt')); break; }
const dir = { win32: 'windows', darwin: 'mac', linux: 'linux' }[process.platform];
for (const f of fs.readdirSync(path.join(root, 'packaging', dir))) {
  if (f.endsWith('.iss') || f.endsWith('.ico')) continue;
  fs.copyFileSync(path.join(root, 'packaging', dir, f), path.join(stage, f));
  if (!win) fs.chmodSync(path.join(stage, f), 0o755);
}
const v = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const how = {
  win32: ['Start "Archive Viewer" from the Start menu or the desktop.', 'To read your own archive: in the browser, tab "Plants and import", choose a copy of an archive disk folder.'],
  darwin: ['Copy this folder to your computer first (for example Applications or Downloads), not into a cloud drive folder.',
    'Double-click "Archive Viewer.command". To read your own archive: in the browser, tab "Plants and import".',
    'If macOS refuses to open it: System Settings, Privacy & Security, "Open Anyway".',
    'Or in Terminal, in this folder: xattr -dr com.apple.quarantine . and then ./"Archive Viewer.command"'],
  linux: ['Run ./archive-viewer in this folder. To read your own archive: in the browser, tab "Plants and import".'],
}[process.platform];
fs.writeFileSync(path.join(stage, 'README.txt'), [`Archive Viewer ${v} - Beyond Purdue (https://www.beyondpurdue.com/archive-viewer/)`, '', ...how, '',
  'The browser opens at http://127.0.0.1:8080 (or the next free port). Keep the window open while you use it; close it to stop.',
  'The first start shows a synthetic demo plant. Your decoded data is kept in Documents/Archive Viewer.',
  'Archive sources are only read. Nothing is sent anywhere. Node.js and DuckDB are included.',
  'Licence: Apache 2.0 (LICENSE). Node.js licence: runtime/NODE-LICENSE.txt.', ''].join(win ? '\r\n' : '\n'));
console.log(`staged ${v} for ${process.platform}-${process.arch} in ${stage}`);
