// End-to-end check on synthetic data: generate, decode, import names, serve, query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-'));
const node = (...a) => execFileSync(process.execPath, a, { cwd: root, encoding: 'utf8' });

test('demo archive decodes, gets names and is served', async () => {
  node('tools/make-demo.mjs', tmp, '--days', '2');
  const dec = node('bin/decode.mjs', path.join(tmp, 'disk'), '--out', path.join(tmp, 'data'), '--plant', 'demo');
  assert.match(dec, /2 ok, 0 failed/);
  node('bin/bdm.mjs', path.join(tmp, 'bdm'), '--out', path.join(tmp, 'data', 'demo', '_tags.parquet'));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, ['server/server.mjs'], { cwd: root, env: { ...process.env, DATA_DIR: path.join(tmp, 'data'), PORT: String(port) } });
  try {
    await new Promise((ok, bad) => { const to = setTimeout(bad, 30000); srv.stdout.on('data', (d) => /viewer on/.test(d) && (clearTimeout(to), ok())); srv.on('exit', bad); });
    const get = async (u) => (await fetch(`http://127.0.0.1:${port}${u}`)).json();
    const info = await get('/api/info');
    assert.equal(info.files, 2); assert.equal(info.tags, 10); assert.equal(info.named, 10);
    const t = await get('/api/tags?q=steam%20pressure');
    assert.equal(t.total, 2); assert.equal(t.rows[0][10].endsWith('CP001'), true);
    const [fb, ap, inst, ea] = t.rows[0];
    const s = await get(`/api/series?tag=${fb}.${ap}.${inst}.${ea}&px=4000`);
    assert.ok(s.n > 1000); assert.ok(s.v.every((v) => v > 30 && v < 50));
    const r = await get(`/api/raw?tag=${fb}.${ap}.${inst}.${ea}&limit=5`);
    assert.equal(r.rows.length, 5);
  } finally { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
