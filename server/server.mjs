// Lab prototype tag viewer. Read-only: serves decoded Parquet files through DuckDB.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';
import { classLetters, classText, causeText, qualityText, classGroup, GROUPS, GROUP_SQL, DATA_TYPE } from '../lib/codes.mjs';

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
// Binary signals: the state is flags bit 8 (files decoded before 0.4.0 carry leftover bytes in val, so derive it here too).
await con.run(`CREATE VIEW ev AS SELECT * REPLACE (CASE WHEN sigtype = -3 THEN ((fl >> 8) & 1)::DOUBLE ELSE val END AS val)
  FROM read_parquet(${list(dataFiles)})`);
await con.run(nameFiles.length
  ? `CREATE TABLE names AS SELECT DISTINCT ON (fb, ap, inst, ea) * FROM read_parquet(${list(nameFiles)})`
  : `CREATE TABLE names (fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, kks VARCHAR, sig VARCHAR, descr VARCHAR, unit VARCHAR, range VARCHAR)`);
// columns added in 0.4.1 (functional area name, cabinet, slot): older name files lack them
for (const c of ['area', 'cabinet', 'slot']) await con.run(`ALTER TABLE names ADD COLUMN IF NOT EXISTS ${c} VARCHAR`);
await con.run(`CREATE TABLE tags AS
  SELECT a.*, n.kks, n.sig, n.descr, n.unit, n.range FROM (
    SELECT fb, ap, inst, ea, any_value(k0) k0, any_value(fbtype) fbtype, any_value(sigtype) sigtype,
           count(*) n, min(val) vmin, max(val) vmax FROM ev GROUP BY ALL) a
  LEFT JOIN names n USING (fb, ap, inst, ea)`);
// archive windows from the file headers (records older than a window are last values carried in)
const kv = (await con.runAndReadAll(`SELECT decode(key), decode(value) FROM parquet_kv_metadata(${list(dataFiles)})`)).getRows();
const ws = kv.filter(([k]) => k === 'window_start_unix').map(([, v]) => Number(v) * 1000);
const we = kv.filter(([k]) => k === 'window_end_unix').map(([, v]) => Number(v) * 1000 + 999);
// Sequence of events: binary state changes from part 3 of each archive file, duplicates between files removed, in time
// order. Part 2 repeats the last known state of every binary signal at the start of each file; records found only there
// are kept as snapshots (snap = true), used for the state carried into a window but never listed as events.
// Built in the background on its own connection so the signal view starts at once; event requests wait for it.
const soeCon = await db.connect();
let nSoe = null;
const soeReady = (async () => {
  // et: event class bit mask (record bytes 0-1); urs: event cause (bytes 16-17; bytes 18-19 are padding);
  // qc: 16-bit quality code (bytes 28-29). See lib/codes.mjs.
  await soeCon.run(`CREATE TABLE soe AS SELECT ts, fb, ap, inst, ea, ((fl >> 8) & 1)::UTINYINT st, (k0::INTEGER & 65535) et,
    (cause & 65535)::INTEGER urs, (q::INTEGER | ((fl & 255)::INTEGER << 8)) qc, min(source) source, max(part) = 2 snap
  FROM read_parquet(${list(dataFiles)}) WHERE sigtype = -3 AND part IN (2, 3) GROUP BY ts, fb, ap, inst, ea, st, et, urs, qc ORDER BY ts`);
  nSoe = Number((await soeCon.runAndReadAll('SELECT count(*) FROM soe WHERE NOT snap')).getRows()[0][0]);
  console.log(`${nSoe} binary events ready after ${Date.now() - t0} ms`);
})();
soeReady.catch((e) => console.error(`binary events not available: ${e.message}`));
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
  if (url.pathname === '/api/info') return { plant, rows: num(win[2]), from: num(win[0]), to: num(win[1]), files: dataFiles.length, tags: counts[1], named: counts[2], events: nSoe };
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
    const rows = (await q(`${sel} WHERE ${where}${named} ORDER BY ${sort} LIMIT 300`, params)).map((r) => [...r, classLetters(r[4])]);
    const total = (await q(`SELECT count(*) FROM tags WHERE ${where}${named}`, params))[0][0];
    return { total, rows };
  }
  if (url.pathname === '/api/tag') {
    const m2 = tagRe.exec(s.get('tag') || ''); if (!m2) throw new Error('tag must be fb.ap.inst.ea');
    const r = await q(`SELECT t.kks, t.sig, t.descr, t.unit, t.range, t.n, t.sigtype, t.k0, t.fbtype, n.area, n.cabinet, n.slot
      FROM tags t LEFT JOIN names n USING (fb, ap, inst, ea) WHERE t.fb = ? AND t.ap = ? AND t.inst = ? AND t.ea = ?`, m2.slice(1, 5).map(Number));
    const [kks, sig, descr, unit, range, n, sigtype, k0, fbtype, area, cabinet, slot] = r[0] || [];
    return r[0] ? { kks, sig, descr, unit, range, n, bin: sigtype === -3, cls: classLetters(k0), clsText: classText(k0), grp: classGroup(k0),
      sigtype, dataType: DATA_TYPE[sigtype] || String(sigtype), blockType: fbtype, area, cabinet, slot } : {};
  }
  if (url.pathname.startsWith('/api/soe')) return soeApi(url.pathname, s);
  const m = tagRe.exec(s.get('tag') || '');
  if (!m) throw new Error('tag must be fb.ap.inst.ea');
  const key = m.slice(1, 5).map(Number);
  const from = Math.round(Number(s.get('from') || win[0])), to = Math.round(Number(s.get('to') || win[1]));
  const cond = `fb = ? AND ap = ? AND inst = ? AND ea = ? AND ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000)`;
  if (url.pathname === '/api/series') {
    const px = Math.min(Math.max(Number(s.get('px') || 1200), 100), 4000);
    const n = (await q(`SELECT count(*) FROM ev WHERE ${cond}`, [...key, from, to]))[0][0];
    const bin = (await q(`SELECT sigtype FROM tags WHERE fb = ? AND ap = ? AND inst = ? AND ea = ?`, key))[0]?.[0] === -3;
    if (bin && n <= px * 4) {
      // binary: one point per state change (the same change can sit in two archive files), the state carried in at the
      // window start and held to the window end, so the stepped line shows the state over the whole window
      const rows = await q(`SELECT DISTINCT epoch_ms(ts) t, val FROM ev WHERE ${cond} ORDER BY t`, [...key, from, to]);
      const prev = await q(`SELECT val FROM ev WHERE fb = ? AND ap = ? AND inst = ? AND ea = ? AND ts < make_timestamp(? * 1000) ORDER BY ts DESC LIMIT 1`, [...key, from]);
      const t = rows.map((r) => r[0]), v = rows.map((r) => r[1]);
      if (prev.length) { t.unshift(from); v.unshift(prev[0][0]); }
      if (v.length) { t.push(to); v.push(v.at(-1)); }
      return { mode: 'raw', n, t, v };
    }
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

// Filters shared by the event endpoints: time window, words (designation, signal, description, state text), state.
function soeWhere(s) {
  const from = Math.round(Number(s.get('from') || win[0])), to = Math.round(Number(s.get('to') || win[1]));
  let where = `NOT e.snap AND e.ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000)`; const params = [from, to];
  let term = (s.get('q') || '').trim();
  const exact = tagRe.exec(term); // an address alone means exactly that signal
  if (exact) { where += ' AND e.fb = ? AND e.ap = ? AND e.inst = ? AND e.ea = ?'; params.push(...exact.slice(1, 5).map(Number)); term = ''; }
  if (term) for (const w of term.split(/\s+/).slice(0, 4)) {
    where += ` AND (coalesce(n.kks, '') || ' ' || coalesce(n.sig, '') || ' ' || coalesce(n.descr, '') || ' ' || coalesce(n.range, '') || ' ' || e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea) ILIKE ?`;
    params.push(`%${w}%`);
  }
  if (s.get('st') === '0' || s.get('st') === '1') { where += ' AND e.st = ?'; params.push(Number(s.get('st'))); }
  const cls = Number(s.get('cls') || 0); // event class bit mask, e.g. 2 = alarms, 6 = alarms and warnings
  if (Number.isInteger(cls) && cls > 0 && cls <= 0xffff) { where += ' AND (e.et & ?) <> 0'; params.push(cls); }
  if (s.get('bad') === '1') where += ' AND e.qc <> 0'; // only events with a quality code set
  const tg = tagRe.exec(s.get('tag') || '');
  if (tg) { where += ' AND e.fb = ? AND e.ap = ? AND e.inst = ? AND e.ea = ?'; params.push(...tg.slice(1, 5).map(Number)); }
  return { where, params, from, to };
}
const soeFrom = 'soe e LEFT JOIN names n USING (fb, ap, inst, ea)';
async function soeApi(p, s) {
  await soeReady;
  const { where, params, from, to } = soeWhere(s);
  if (p === '/api/soe') {
    const limit = Math.min(Math.max(Number(s.get('limit') || 500), 1), 5000), offset = Math.max(Number(s.get('offset') || 0), 0);
    const order = s.get('order') === 'desc' ? 'DESC' : 'ASC';
    const rows = (await q(`SELECT epoch_us(e.ts), strftime(e.ts, '%Y-%m-%d %H:%M:%S.%g'), e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea,
        n.kks, n.sig, n.descr, n.range, e.st, e.et, e.urs, e.qc, e.source
      FROM ${soeFrom} WHERE ${where} ORDER BY e.ts ${order}, e.fb, e.ap, e.inst, e.ea LIMIT ${limit} OFFSET ${offset}`, params))
      .map(([us, t, id, kks, sig, descr, range, st, et, urs, qc, source]) => [us, t, id, kks, sig, descr, range, st,
        classLetters(et), causeText(urs), qualityText(qc), source, classText(et), et, urs, qc]);
    const total = (await q(`SELECT count(*) FROM ${soeFrom} WHERE ${where}`, params))[0][0];
    return { total, rows };
  }
  if (p === '/api/soe/hist') { // events per time bucket, for the timeline strip
    const px = Math.min(Math.max(Number(s.get('px') || 600), 50), 2000);
    const bucket = Math.max(1, Math.ceil((to - from) / px));
    const rows = await q(`SELECT (epoch_ms(e.ts) // ?) * ? b, count(*) FROM ${soeFrom} WHERE ${where} GROUP BY b ORDER BY b`, [bucket, bucket, ...params]);
    return { bucketMs: bucket, t: rows.map((r) => r[0]), n: rows.map((r) => r[1]) };
  }
  if (p === '/api/soe/classhist') { // events per time bucket split by class group (A, W, T, F, P, S), for the overview chart
    const px = Math.min(Math.max(Number(s.get('px') || 120), 10), 1000);
    const bucket = Math.max(1, Math.ceil((to - from) / px));
    const rows = await q(`SELECT (epoch_ms(e.ts) // ?) * ? b, ${GROUP_SQL} g, count(*) FROM ${soeFrom} WHERE ${where} GROUP BY b, g ORDER BY b`, [bucket, bucket, ...params]);
    const t = [...new Set(rows.map((r) => r[0]))], ix = new Map(t.map((v, i) => [v, i]));
    const out = { bucketMs: bucket, t }; for (const g of GROUPS) out[g] = t.map(() => 0);
    for (const [b, g, c] of rows) out[g][ix.get(b)] = c;
    return out;
  }
  if (p === '/api/soe/top') { // signals with the most state changes
    const rows = await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea id, any_value(n.kks), any_value(n.sig), any_value(n.descr), any_value(n.range),
        count(*) c, count(*) FILTER (WHERE e.st = 1) c1, strftime(min(e.ts), '%Y-%m-%d %H:%M:%S.%g'), strftime(max(e.ts), '%Y-%m-%d %H:%M:%S.%g')
      FROM ${soeFrom} WHERE ${where} GROUP BY id ORDER BY c DESC, id LIMIT 100`, params);
    return { rows };
  }
  if (p === '/api/soe/bursts') { // busiest minutes: where trips and upsets show up; one per 10-minute span
    const rows = await q(`WITH m AS (SELECT epoch_ms(date_trunc('minute', e.ts)) t, count(*) c, count(DISTINCT (e.fb, e.ap, e.inst, e.ea)) sigs,
        epoch_us(min(e.ts)) first FROM ${soeFrom} WHERE ${where} GROUP BY 1),
      r AS (SELECT *, row_number() OVER (PARTITION BY t // 600000 ORDER BY sigs DESC, c DESC) k FROM m)
      SELECT t, c, sigs, first FROM r WHERE k = 1 ORDER BY sigs DESC, c DESC LIMIT 15`, params);
    return { rows };
  }
  if (p === '/api/soe/timeline') { // one row per signal that changes in the window, ordered by its first change
    const lim = Math.min(Math.max(Number(s.get('limit') || 80), 1), 200);
    const sigs = await q(`SELECT e.fb, e.ap, e.inst, e.ea, any_value(n.kks), any_value(n.sig), any_value(n.descr), any_value(n.range), epoch_us(min(e.ts)) first, count(*),
        mode(e.et) et FROM ${soeFrom} WHERE ${where} GROUP BY e.fb, e.ap, e.inst, e.ea ORDER BY first, e.fb, e.ap, e.inst, e.ea LIMIT ${lim}`, params);
    if (!sigs.length) return { rows: [] };
    const keys = sigs.map((r) => `(${r.slice(0, 4).map(Number).join(', ')})`).join(', ');
    const inKeys = `(e.fb, e.ap, e.inst, e.ea) IN (${keys})`;
    const ch = await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, epoch_us(e.ts), e.st FROM soe e
      WHERE NOT e.snap AND ${inKeys} AND e.ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000) ORDER BY e.ts`, [from, to]);
    // state carried into the window: the last change or snapshot before it (null if the archive holds none)
    const prev = await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, arg_max(e.st, e.ts)::INTEGER FROM soe e
      WHERE ${inKeys} AND e.ts < make_timestamp(? * 1000) GROUP BY ALL`, [from]);
    const pm = new Map(prev), cm = new Map();
    for (const [id, us, st] of ch) { if (!cm.has(id)) cm.set(id, []); cm.get(id).push([us, st]); }
    return { rows: sigs.map(([fb, ap, inst, ea, kks, sig, descr, range, first, c, et]) => {
      const id = `${fb}.${ap}.${inst}.${ea}`;
      return { id, kks, sig, descr, range, first, n: c, et, grp: classGroup(et), cls: classLetters(et), before: pm.has(id) ? pm.get(id) : null, ch: cm.get(id) || [] };
    }), more: sigs.length === lim };
  }
  if (p === '/api/soe.csv') { // the filtered list as a spreadsheet file, at most 200,000 rows
    const rows = (await q(`SELECT strftime(e.ts, '%Y-%m-%d %H:%M:%S.%g'), coalesce(n.kks, ''), coalesce(n.sig, ''), coalesce(n.descr, ''), e.st, coalesce(n.range, ''),
        e.et, e.urs, e.qc, e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, e.source
      FROM ${soeFrom} WHERE ${where} ORDER BY e.ts, e.fb, e.ap, e.inst, e.ea LIMIT 200000`, params))
      .map(([t, kks, sig, descr, st, range, et, urs, qc, id, source]) => [t, kks, sig, descr, st, range, classLetters(et), classText(et),
        causeText(urs), qualityText(qc), `0x${et.toString(16).padStart(4, '0')}`, `0x${urs.toString(16).padStart(4, '0')}`, `0x${qc.toString(16).padStart(4, '0')}`, id, source]);
    const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
    return { csv: ['time_utc,plant_designation,signal,description,state,text_for_1,class,class_text,cause,quality,class_code,cause_code,quality_code,address,source', ...rows.map((r) => r.map(cell).join(','))].join('\r\n') + '\r\n' };
  }
  throw new Error('unknown endpoint');
}

const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
const files = {
  '/': path.join(root, 'web', 'index.html'),
  '/app.js': path.join(root, 'web', 'app.js'),
  '/events.js': path.join(root, 'web', 'events.js'),
  '/explorer.js': path.join(root, 'web', 'explorer.js'),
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
      if (body && typeof body.csv === 'string') {
        res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="events.csv"' });
        return res.end('\ufeff' + body.csv);
      }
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
