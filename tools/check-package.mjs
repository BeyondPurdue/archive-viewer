#!/usr/bin/env node
// Check a staged or installed package end to end with its own runtime: first start creates the demo plant,
// the viewer answers, a tag series is served and other host names are refused. Exit 1 on failure.
// usage: node tools/check-package.mjs <package folder>
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const pkg = path.resolve(process.argv[2]);
const node = path.join(pkg, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'avpkg-'));
const port = 18500 + Math.floor(Math.random() * 400);
const srv = spawn(node, [path.join(pkg, 'app', 'bin', 'launch.mjs')], { env: { ...process.env, AV_HOME: tmp, PORT: String(port) } });
let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const raw = (host) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port, path: '/api/info', headers: { host } }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no));
try {
  for (let i = 0; !/viewer on/.test(log); i++) { if (i > 480) throw new Error('viewer did not start'); await wait(250); }
  const base = `http://127.0.0.1:${port}`;
  const get = async (u) => (await fetch(base + u)).json();
  await get('/api/soe?limit=1'); // waits until the event table is built
  const info = await get('/api/info');
  assert.equal(info.plant, 'demo'); assert.equal(info.files, 30); assert.equal(info.named, 22); assert.ok(info.rows > 100000); assert.ok(info.events > 1000);
  const t = await get('/api/tags?q=steam%20pressure'); const [fb, ap, inst, ea] = t.rows.find((r) => r[6] === -1);
  const s = await get(`/api/series?tag=${fb}.${ap}.${inst}.${ea}&px=2000`); assert.ok(s.n > 1000);
  assert.match(await (await fetch(base + '/')).text(), /Archive Viewer/);
  assert.match(await (await fetch(base + '/events.js')).text(), /api\/soe/);
  assert.match(await (await fetch(base + '/explorer.js')).text(), /classhist/);
  assert.match(await (await fetch(base + '/stats.js')).text(), /soe\/stats/);
  assert.match(await (await fetch(base + '/import.js')).text(), /api\/import/);
  assert.match(await (await fetch(base + '/reports.js')).text(), /api\/report/);
  assert.match(await (await fetch(base + '/range.js')).text(), /api\/coverage/);
  assert.match(await (await fetch(base + '/nav.js')).text(), /av-tab/);
  assert.match(await (await fetch(base + '/manual.html')).text(), /User Manual/);
  assert.equal((await get('/api/coverage')).files.length, 30);
  const pl = await get('/api/plants'); assert.equal(pl.plants.length, 1); assert.equal(pl.job.state, 'idle');
  assert.equal(await raw('evil.example:' + port), 403);
  assert.ok(fs.existsSync(path.join(tmp, 'data', 'demo', '_tags.parquet')));
  console.log(`package OK on ${process.platform}-${process.arch}: ${info.rows} values, ${info.files} files, runtime ${node}`);
} catch (e) { console.error(log); throw e; } finally { srv.kill(); await wait(500); fs.rmSync(tmp, { recursive: true, force: true }); }
