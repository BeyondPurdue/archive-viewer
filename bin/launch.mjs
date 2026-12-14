#!/usr/bin/env node
// Start Archive Viewer from a downloaded package.
//   launch.mjs           open the viewer (first start without data: synthetic demo)
//   launch.mjs decode    choose an archive disk folder, a plant name and optionally a signal database extract, decode, then open the viewer
// Data folder: AV_HOME if set, otherwise "Archive Viewer" in the user's Documents folder. Archive sources are only read.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const app = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const win = process.platform === 'win32', mac = process.platform === 'darwin';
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

// Native dialogs: macOS AppleScript, Windows PowerShell, Linux zenity or kdialog, otherwise the terminal.
// Terminal fallback: one line reader for all questions, so typed or piped answers are never lost.
let rlShared = null, lines = null;
async function line(prompt) {
  if (!rlShared) { rlShared = readline.createInterface({ input: process.stdin, terminal: false }); lines = rlShared[Symbol.asyncIterator](); }
  process.stdout.write(prompt); const r = await lines.next(); if (!r.done) process.stdout.write('\n'); return r.done ? '' : r.value.trim();
}
async function chooseFolder(prompt) {
  if (mac) return sh('osascript', ['-e', `POSIX path of (choose folder with prompt ${JSON.stringify(prompt)})`]);
  if (win) return ps(`Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = ${JSON.stringify(prompt).replace(/"/g, "'")}; $d.ShowNewFolderButton = $false; if ($d.ShowDialog() -eq 'OK') { $d.SelectedPath }`);
  for (const [c, a] of [['zenity', ['--file-selection', '--directory', `--title=${prompt}`]], ['kdialog', ['--getexistingdirectory', os.homedir(), '--title', prompt]]]) {
    const r = spawnSync(c, a, { encoding: 'utf8' }); if (!r.error) return r.status === 0 ? r.stdout.trim() : null;
  }
  return (await line(`${prompt} (path, empty to skip): `)) || null;
}
async function ask(prompt, def) {
  if (mac) return sh('osascript', ['-e', `text returned of (display dialog ${JSON.stringify(prompt)} default answer ${JSON.stringify(def)})`]);
  if (win) return ps(`Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.Interaction]::InputBox(${JSON.stringify(prompt).replace(/"/g, "'")}, 'Archive Viewer', '${def}')`);
  for (const [c, a] of [['zenity', ['--entry', `--text=${prompt}`, `--entry-text=${def}`]], ['kdialog', ['--inputbox', prompt, def]]]) {
    const r = spawnSync(c, a, { encoding: 'utf8' }); if (!r.error) return r.status === 0 ? r.stdout.trim() : null;
  }
  return (await line(`${prompt} [${def}]: `)) || def;
}

if (process.argv[2] === 'decode') {
  const src = await chooseFolder('Choose a copy of an archive disk folder (or one TAV folder)');
  if (!src) process.exit(0);
  const plant = ((await ask('Short plant name (letters and digits):', 'plant')) || 'plant').replace(/[^A-Za-z0-9_-]/g, '') || 'plant';
  run('bin/decode.mjs', [src, '--out', dataDir, '--plant', plant]);
  const names = await chooseFolder('Optional: choose the signal database extract folder (bpr_signal.dat, bpr_kennz.dat). Cancel to skip');
  if (names) run('bin/bdm.mjs', [names, '--out', path.join(dataDir, plant, '_tags.parquet')]);
  process.env.PLANT = plant;
} else if (!hasData(dataDir)) {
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
if (rlShared) rlShared.close();
await import('../server/server.mjs');
