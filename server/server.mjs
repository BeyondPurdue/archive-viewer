// Lab prototype tag viewer. Read-only: serves decoded Parquet files through DuckDB.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.resolve(process.env.DATA_DIR || path.join(root, 'data'));
const port = Number(process.env.PORT || 8080);
async function openBrowser(u) {
  const { spawn } = await import('node:child_process');
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', u]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [u]];
  spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true }).on('error', () => console.log(`open ${u} in your browser`)).unref();
}
const walk = (d) => (fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.parquet') ? [path.join(d, e.name)] : []) : []);
// One plant at a time: archive addresses are only unique within a plant, so names must never be joined across plants.
const plants = fs.existsSync(dataDir) ? fs.readdirSync(dataDir, { withFileTypes: true }).filter((e) => e.isDirectory()
  && walk(path.join(dataDir, e.name)).some((f) => !path.basename(f).startsWith('_'))).map((e) => e.name) : [];
const newest = (pl) => Math.max(...walk(path.join(dataDir, pl)).map((f) => fs.statSync(f).mtimeMs));
const plant = process.env.PLANT || [...plants].sort((a, b) => (a === 'demo') - (b === 'demo') || newest(b) - newest(a))[0];
if (plant && !plants.includes(plant)) { console.error(`plant '${plant}' not found under ${dataDir} (have: ${plants.join(', ') || 'none'})`); process.exit(1); }
if (plants.length > 1) console.log(`plants found: ${plants.join(', ')}; showing '${plant}' (set PLANT=<name> to choose)`);
const all = plant ? walk(path.join(dataDir, plant)) : [];
const dataFiles = all.filter((f) => !path.basename(f).startsWith('_'));
const nameFiles = all.filter((f) => path.basename(f) === '_tags.parquet');
if (!dataFiles.length) { console.error(`no decoded archive files under ${dataDir}; run bin/decode.mjs first`); process.exit(1); }
const list = (fs_) => '[' + fs_.map((f) => `'${f.replace(/'/g, "''")}'`).join(',') + ']';

const t0 = Date.now();
const db = await DuckDBInstance.create(':memory:');
const con = await db.connect();
await con.run(`CREATE VIEW ev AS SELECT * FROM read_parquet(${list(dataFiles)})`);
await con.run(nameFiles.length
  ? `CREATE TABLE names AS SELECT DISTINCT ON (fb, ap, inst, ea) * FROM read_parquet(${list(nameFiles)})`
  : `CREATE TABLE names (fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, kks VARCHAR, sig VARCHAR, descr VARCHAR, unit VARCHAR, range VARCHAR)`);
await con.run(`CREATE TABLE tags AS
  SELECT a.*, n.kks, n.sig, n.descr, n.unit, n.range FROM (
    SELECT fb, ap, inst, ea, any_value(k0) k0, any_value(fbtype) fbtype, any_value(sigtype) sigtype,
           count(*) n, min(val) vmin, max(val) vmax FROM ev GROUP BY ALL) a
  LEFT JOIN names n USING (fb, ap, inst, ea)`);
// archive windows from the file headers (records older than a window are last values carried in)
const kv = (await con.runAndReadAll(`SELECT decode(key), decode(value) FROM parquet_kv_metadata(${list(dataFiles)})`)).getRows();
const ws = kv.filter(([k]) => k === 'window_start_unix').map(([, v]) => Number(v) * 1000);
const we = kv.filter(([k]) => k === 'window_end_unix').map(([, v]) => Number(v) * 1000 + 999);
const counts = (await con.runAndReadAll(`SELECT count(*), (SELECT count(*) FROM tags), (SELECT count(kks) FROM tags) FROM ev`)).getRows()[0].map(Number);
const win = [Math.min(...ws), Math.max(...we), counts[0]];
console.log(`loaded ${dataFiles.length} archive file(s), ${counts[0]} values, ${counts[1]} tags (${counts[2]} named) in ${Date.now() - t0} ms`);

const tagRe = /^(-?\d+)\.(-?\d+)\.(-?\d+)\.(-?\d+)$/;
const num = (v) => (typeof v === 'bigint' ? Number(v) : v);
const rowsOf = (r) => r.getRows().map((row) => row.map(num));
const bind = (p, v, i) => (typeof v === 'string' ? p.bindVarchar(i, v) : Number.isInteger(v) ? p.bindBigInt(i, BigInt(v)) : p.bindDouble(i, v));

async function q(sql, params) {
  const p = await con.prepare(sql);
  params.forEach((v, i) => bind(p, v, i + 1));
  return rowsOf(await p.runAndReadAll());
}

async function api(url) {
  const s = url.searchParams;
  if (url.pathname === '/api/info') return { plant, rows: num(win[2]), from: num(win[0]), to: num(win[1]), files: dataFiles.length, tags: counts[1], named: counts[2] };
  if (url.pathname === '/api/tags') {
    const term = (s.get('q') || '').trim();
    const sel = `SELECT fb, ap, inst, ea, k0, fbtype, sigtype, n, vmin, vmax, kks, sig, descr, unit, range FROM tags`;
    const sort = s.get('sort') === 'key' ? 'fb, ap, inst, ea' : s.get('sort') === 'kks' ? 'kks NULLS LAST, sig' : 'n DESC';
    let where = 'TRUE', params = [];
    if (/^[-\d.\s/]+$/.test(term)) {
      params = term.split(/[.\s/]+/).filter(Boolean).map(Number).slice(0, 4);
      where = params.map((_, i) => `${['fb', 'ap', 'inst', 'ea'][i]} = ?`).join(' AND ') || 'TRUE';
    } else if (term) {
      params = term.split(/\s+/).slice(0, 4).map((w) => `%${w}%`);
      where = params.map(() => `(kks || ' ' || coalesce(sig, '') || ' ' || coalesce(descr, '')) ILIKE ?`).join(' AND ');
    }
    const named = s.get('named') === '1' ? ' AND kks IS NOT NULL' : '';
    const rows = await q(`${sel} WHERE ${where}${named} ORDER BY ${sort} LIMIT 300`, params);
    const total = (await q(`SELECT count(*) FROM tags WHERE ${where}${named}`, params))[0][0];
    return { total, rows };
  }
  if (url.pathname === '/api/tag') {
    const m2 = tagRe.exec(s.get('tag') || ''); if (!m2) throw new Error('tag must be fb.ap.inst.ea');
    const r = await q(`SELECT kks, sig, descr, unit, range, n FROM tags WHERE fb = ? AND ap = ? AND inst = ? AND ea = ?`, m2.slice(1, 5).map(Number));
    return r[0] ? { kks: r[0][0], sig: r[0][1], descr: r[0][2], unit: r[0][3], range: r[0][4], n: r[0][5] } : {};
  }
  const m = tagRe.exec(s.get('tag') || '');
  if (!m) throw new Error('tag must be fb.ap.inst.ea');
  const key = m.slice(1, 5).map(Number);
  const from = Number(s.get('from') || win[0]), to = Number(s.get('to') || win[1]);
  const cond = `fb = ? AND ap = ? AND inst = ? AND ea = ? AND ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000)`;
  if (url.pathname === '/api/series') {
    const px = Math.min(Math.max(Number(s.get('px') || 1200), 100), 4000);
    const n = (await q(`SELECT count(*) FROM ev WHERE ${cond}`, [...key, from, to]))[0][0];
    if (n <= px * 2) {
      const rows = await q(`SELECT epoch_ms(ts), val FROM ev WHERE ${cond} ORDER BY ts`, [...key, from, to]);
      return { mode: 'raw', n, t: rows.map((r) => r[0]), v: rows.map((r) => r[1]) };
    }
    // min/max per time bucket keeps spikes visible
    const bucket = Math.max(1, Math.ceil((to - from) / px));
    const rows = await q(`SELECT (epoch_ms(ts) // ?) * ? b, min(val), max(val) FROM ev WHERE ${cond} GROUP BY b ORDER BY b`, [bucket, bucket, ...key, from, to]);
    const t = [], v = [];
    for (const [b, lo, hi] of rows) { t.push(b, b + bucket / 2); v.push(lo, hi); }
    return { mode: 'minmax', n, bucketMs: bucket, t, v };
  }
  if (url.pathname === '/api/raw') {
    const limit = Math.min(Number(s.get('limit') || 200), 2000);
    const rows = await q(`SELECT strftime(ts, '%Y-%m-%d %H:%M:%S.%g'), val, printf('%08x', cause), q, printf('%06x', fl), part, source
      FROM ev WHERE ${cond} ORDER BY ts LIMIT ${limit}`, [...key, from, to]);
    return { rows };
  }
  throw new Error('unknown endpoint');
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const files = {
  '/': path.join(root, 'web', 'index.html'),
  '/app.js': path.join(root, 'web', 'app.js'),
  '/uPlot.min.css': path.join(root, 'node_modules', 'uplot', 'dist', 'uPlot.min.css'),
  '/uPlot.iife.min.js': path.join(root, 'node_modules', 'uplot', 'dist', 'uPlot.iife.min.js'),
};

// Only this computer: refuse requests addressed to any other host name (blocks DNS rebinding from web pages).
const okHost = (h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(h || '');
http.createServer(async (req, res) => {
  if (!okHost(req.headers.host)) { res.writeHead(403); return res.end('forbidden'); }
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      const t0 = Date.now(); const body = await api(url);
      res.writeHead(200, { 'content-type': 'application/json', 'x-query-ms': String(Date.now() - t0) });
      return res.end(JSON.stringify(body));
    }
    const f = files[url.pathname];
    if (!f) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': types[path.extname(f)] || 'text/html' });
    fs.createReadStream(f).pipe(res);
  } catch (e) {
    res.writeHead(400, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: e.message }));
  }
}).listen(port, '127.0.0.1', () => {
  console.log(`viewer on http://127.0.0.1:${port}`);
  if (process.env.OPEN_BROWSER) openBrowser(`http://127.0.0.1:${port}`);
});
