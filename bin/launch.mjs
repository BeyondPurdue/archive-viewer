#!/usr/bin/env node
// Start Archive Viewer from a downloaded package.
//   launch.mjs           open the viewer (first start without data: synthetic demo)
//   import of archive disks and signal database extracts: in the browser, tab "Plants and import"
// Data folder: AV_HOME if set, otherwise "Archive Viewer" in the user's Documents folder. Archive sources are only read.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32';
const sh = (cmd, args, timeout = 600000) => { try { return execFileSync(cmd, args, { encoding: 'utf8', timeout, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
const ps = (script) => sh('powershell.exe', ['-NoProfile', '-STA', '-Command', script]);

function home() {
  if (process.env.AV_HOME) return process.env.AV_HOME;
  let docs = path.join(os.homedir(), 'Documents');
  if (win) docs = ps("[Environment]::GetFolderPath('MyDocuments')") || docs; // also when redirected, for example to OneDrive
  if (process.platform === 'linux') docs = sh('xdg-user-dir', ['DOCUMENTS'], 3000) || docs;
  if (!fs.existsSync(docs)) docs = os.homedir();
  return path.join(docs, 'Archive Viewer');
}
const h = home();
const dataDir = (process.env.DATA_DIR ||= path.join(h, 'data'));
fs.mkdirSync(dataDir, { recursive: true });
const version = JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version;
console.log(`Archive Viewer ${version}\nData folder: ${h}`);

const run = (script, args) => { const r = spawnSync(process.execPath, [path.join(app, script), ...args], { stdio: 'inherit' }); if (r.status) throw new Error(`${script} failed`); };
const hasData = (p) => fs.existsSync(p) && fs.readdirSync(p, { recursive: true }).some((f) => String(f).endsWith('.parquet') && !path.basename(String(f)).startsWith('_'));

// Import of archives happens in the browser (tab "Plants and import"); "decode" is kept for old shortcuts and opens that tab.
if (process.argv[2] === 'decode') process.env.AV_START_VIEW = 'import';
if (!hasData(dataDir)) {
  console.log('First start: no archive data yet, creating the synthetic demo plant "demo".');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-demo-'));
  run('tools/make-demo.mjs', [tmp, '--days', '30']);
  run('bin/decode.mjs', [path.join(tmp, 'disk'), '--out', dataDir, '--plant', 'demo']);
  run('bin/bdm.mjs', [path.join(tmp, 'bdm'), '--out', path.join(dataDir, 'demo', '_tags.parquet')]);
  fs.rmSync(tmp, { recursive: true, force: true });
}

// Next free port from 8080, so a second window (for example another plant) can run next to the first.
const free = (p) => new Promise((ok) => { const s = net.createServer().once('error', () => ok(false)).once('listening', () => s.close(() => ok(true))).listen(p, '127.0.0.1'); });
let port = Number(process.env.PORT || 8080); while (!(await free(port))) port++;
process.env.PORT = String(port);
await import('../server/server.mjs');
