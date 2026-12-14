#!/usr/bin/env node
// Decode archive files to Parquet, one file per TAV. Sources are only read.
// usage: node bin/decode.mjs <L_PROZ file | TAV folder | disk folder> ... --out data/ [--plant NAME] [--jobs N] [--force]
// An archive file whose content (SHA-256) is already in the plant, decoded by this decoder version, is skipped, whatever
// folder name the copy has. Content decoded by an older version is decoded again into the same Parquet file. --force decodes all.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance, DuckDBDataChunk, SMALLINT, USMALLINT, UTINYINT, UINTEGER, BIGINT, DOUBLE } from '@duckdb/node-api';
import { readLproz, columns, DECODER_VERSION } from '../lib/lproz.mjs';

const sql = (s) => `'${String(s).replace(/'/g, "''")}'`;

async function decodeOne(src, out, sourceId) {
  const t0 = Date.now();
  const file = readLproz(src);
  const { n, c } = columns(file);
  const db = await DuckDBInstance.create(':memory:');
  const con = await db.connect();
  await con.run(`CREATE TABLE r (ts BIGINT, k0 SMALLINT, fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, fbtype SMALLINT, sigtype SMALLINT,
    cause UINTEGER, q UTINYINT, fl UINTEGER, val DOUBLE, tail UINTEGER, part UTINYINT)`);
  const types = [BIGINT, SMALLINT, SMALLINT, SMALLINT, SMALLINT, SMALLINT, SMALLINT, SMALLINT, UINTEGER, UTINYINT, UINTEGER, DOUBLE, UINTEGER, UTINYINT];
  const names = ['ts', 'k0', 'fb', 'ap', 'inst', 'ea', 'fbtype', 'sigtype', 'cause', 'q', 'fl', 'val', 'tail', 'part'];
  const app = await con.createAppender('r');
  const CH = 2048;
  for (let s = 0; s < n; s += CH) {
    const e = Math.min(n, s + CH);
    const chunk = DuckDBDataChunk.create(types, e - s);
    chunk.setColumns(names.map((k) => {
      const a = Array.from(c[k].subarray(s, e));
      return k === 'ts' ? a.map(BigInt) : a;
    }));
    app.appendDataChunk(chunk);
  }
  app.closeSync();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const meta = { decoder: DECODER_VERSION, source_sha256: file.sha256, source_id: sourceId,
    window_start_unix: String(file.windowStart), window_end_unix: String(file.windowEnd), catalogue_records: String(file.catalogue) };
  const kv = Object.entries(meta).map(([k, v]) => `${k}: ${sql(v)}`).join(', ');
  await con.run(`COPY (SELECT make_timestamptz(ts) AS ts, * EXCLUDE (ts), ${sql(sourceId)} AS source FROM r ORDER BY fb, ap, inst, ea, ts)
    TO ${sql(out)} (FORMAT parquet, COMPRESSION zstd, ROW_GROUP_SIZE 100000, KV_METADATA {${kv}})`);
  con.closeSync(); db.closeSync();
  return { src, out, rows: n, ms: Date.now() - t0 };
}

function findArchives(p) {
  const st = fs.statSync(p);
  if (st.isFile()) return [p];
  const hits = [];
  for (const e of fs.readdirSync(p, { withFileTypes: true })) {
    const full = path.join(p, e.name);
    if (e.isDirectory()) hits.push(...findArchives(full));
    else if (/^l_proz$/i.test(e.name)) hits.push(full);
  }
  return hits.sort();
}

if (isMainThread) {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf(k); if (i < 0) return d; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outDir = opt('--out', 'data'), plant = opt('--plant', 'plant'), jobs = Number(opt('--jobs', Math.max(1, os.cpus().length - 1)));
  if (!args.length) { console.error('usage: node bin/decode.mjs <file|folder>... --out data/ [--plant NAME] [--jobs N]'); process.exit(2); }
  const force = args.includes('--force'); if (force) args.splice(args.indexOf('--force'), 1);
  const files = args.flatMap(findArchives);
  const all = files.map((f) => {
    const parts = path.resolve(f).split(path.sep);
    const id = parts.slice(-3, -1).join('/'); // disk/TAV
    return { src: f, sourceId: `${plant}/${id}`, out: path.join(outDir, plant, ...parts.slice(-3, -1)) + '.parquet' };
  });
  // what the plant already holds: content hash and decoder version of every Parquet file
  const have = new Map(), plantDir = path.join(outDir, plant);
  const pq = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? pq(path.join(d, e.name)) : e.name.endsWith('.parquet') && !e.name.startsWith('_') ? [path.join(d, e.name)] : [])) : []);
  const old = pq(plantDir);
  if (old.length) {
    const db = await DuckDBInstance.create(':memory:'), con = await db.connect();
    const kv = (await con.runAndReadAll(`SELECT file_name, decode(key), decode(value) FROM parquet_kv_metadata([${old.map(sql).join(',')}])`)).getRows();
    const m = new Map(); for (const [f, k, v] of kv) { if (!m.has(f)) m.set(f, {}); m.get(f)[k] = v; }
    for (const [f, x] of m) if (x.source_sha256) have.set(x.source_sha256, { file: f, decoder: x.decoder });
    con.closeSync(); db.closeSync();
  }
  const tasks = [], seen = new Map(); let skipped = 0;
  for (const t of all) {
    const sha = crypto.createHash('sha256').update(fs.readFileSync(t.src)).digest('hex');
    const rel = (f) => path.relative(plantDir, f).split(path.sep).join('/');
    if (seen.has(sha)) { skipped++; console.log(`SKIPPED ${t.src}: same content as ${seen.get(sha)} in this import`); continue; }
    const h = have.get(sha);
    if (h && !force && h.decoder === DECODER_VERSION) { skipped++; seen.set(sha, t.src); console.log(`SKIPPED ${t.src}: already imported as ${rel(h.file)} (same content)`); continue; }
    if (h) { t.out = h.file; t.sourceId = `${plant}/${rel(h.file).replace(/\.parquet$/, '')}`; console.log(`AGAIN ${t.src}: decoded before as ${rel(h.file)} by decoder ${h.decoder}, decoding again with ${DECODER_VERSION}`); }
    else if (fs.existsSync(t.out)) console.log(`REPLACE ${t.src}: ${rel(t.out)} held other content and is replaced`);
    seen.set(sha, t.src); tasks.push(t);
  }
  console.log(`${all.length} archive file(s): ${tasks.length} to decode, ${skipped} already imported, ${jobs} worker(s)`);
  const t0 = Date.now(); let next = 0, rows = 0, failed = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, tasks.length) }, () => new Promise((resolve) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: true });
    const feed = () => (next < tasks.length ? w.postMessage(tasks[next++]) : (w.terminate(), resolve()));
    w.on('message', (m) => {
      if (m.error) { failed++; console.error(`FAILED ${m.src}: ${m.error}`); }
      else { rows += m.rows; console.log(`${m.src} -> ${m.out}: ${m.rows} rows, ${m.ms} ms`); }
      feed();
    });
    feed();
  })));
  const s = (Date.now() - t0) / 1000;
  console.log(`done: ${tasks.length - failed} ok, ${failed} failed, ${skipped} already imported, ${rows} rows in ${s.toFixed(1)} s`);
} else {
  parentPort.on('message', async (t) => {
    try { parentPort.postMessage(await decodeOne(t.src, t.out, t.sourceId)); }
    catch (e) { parentPort.postMessage({ src: t.src, error: e.message }); }
  });
}
