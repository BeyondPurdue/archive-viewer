// Lab prototype tag viewer. Read-only: serves decoded Parquet files through DuckDB.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DuckDBInstance } from '@duckdb/node-api';
import { spawn } from 'node:child_process';
import { chooseFolder } from '../lib/dialog.mjs';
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
const isPlant = (n) => walk(path.join(dataDir, n)).some((f) => !path.basename(f).startsWith('_'));
const listPlants = () => (fs.existsSync(dataDir) ? fs.readdirSync(dataDir, { withFileTypes: true }).filter((e) => e.isDirectory() && isPlant(e.name)).map((e) => e.name) : []);
const newest = (pl) => Math.max(...walk(path.join(dataDir, pl)).map((f) => fs.statSync(f).mtimeMs));
const list = (fs_) => '[' + fs_.map((f) => `'${f.replace(/'/g, "''")}'`).join(',') + ']';

// Times are stored as absolute instants; the session time zone is UTC so that comparisons with plain timestamps and
// text output (strftime) never move by the computer's own time zone.
let plant = null, dataFiles = [], nameFiles = [], db = null, con = null, soeCon = null, soeReady = Promise.resolve(), nSoe = null,
  counts = [0, 0, 0], win = [0, 0, 0], loading = null, coverage = null;
async function load(name) {
  const t0 = Date.now();
  const all = walk(path.join(dataDir, name));
  const files = all.filter((f) => !path.basename(f).startsWith('_'));
  if (!files.length) throw new Error(`no decoded archive files for plant '${name}'`);
  const d = await DuckDBInstance.create(':memory:', { TimeZone: 'UTC' });
  const c = await d.connect();
  await c.run("SET TimeZone = 'UTC'");
  // Binary signals: the state is flags bit 8 (files decoded before 0.4.0 carry leftover bytes in val, so derive it here too).
  await c.run(`CREATE VIEW ev AS SELECT * REPLACE (CASE WHEN sigtype = -3 THEN ((fl >> 8) & 1)::DOUBLE ELSE val END AS val)
  FROM read_parquet(${list(files)})`);
  const nf = all.filter((f) => path.basename(f) === '_tags.parquet');
  await c.run(nf.length
    ? `CREATE TABLE names AS SELECT DISTINCT ON (fb, ap, inst, ea) * FROM read_parquet(${list(nf)}, union_by_name = true)`
    : `CREATE TABLE names (fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, kks VARCHAR, sig VARCHAR, descr VARCHAR, unit VARCHAR, range VARCHAR)`);
  // columns added in 0.4.1 and 0.4.2: older name files lack them
  for (const col of ['src', 'area', 'cabinet', 'slot', 'blockName']) await c.run(`ALTER TABLE names ADD COLUMN IF NOT EXISTS ${col} VARCHAR`);
  // Signals the database extract does not list by name (block outputs): the block instance's plant designation and
  // text (_blocks.parquet) with the connector name of the block type (_connectors.parquet), marked src = 'block'.
  const bf = all.filter((f) => path.basename(f) === '_blocks.parquet'), cf = all.filter((f) => path.basename(f) === '_connectors.parquet');
  if (bf.length) {
    await c.run(`CREATE TABLE blocks AS SELECT DISTINCT ON (fb, ap, inst) * FROM read_parquet(${list(bf)})`);
    await c.run(cf.length ? `CREATE TABLE conns AS SELECT DISTINCT ON (fbtype, ea) * FROM read_parquet(${list(cf)})`
      : 'CREATE TABLE conns (fbtype SMALLINT, ea SMALLINT, name VARCHAR, text VARCHAR, range VARCHAR)');
    await c.run(`INSERT INTO names BY NAME
      SELECT k.fb, k.ap, k.inst, k.ea, b.kks, coalesce(nullif(cn.name, ''), '#' || k.ea) sig,
             coalesce(nullif(cn.text, ''), b.descr) descr, '' unit, coalesce(cn.range, '') range, 'block' src,
             b.area, b.cabinet, b.slot, b.blockName
      FROM (SELECT DISTINCT fb, ap, inst, ea, fbtype FROM ev) k JOIN blocks b USING (fb, ap, inst)
      LEFT JOIN conns cn ON cn.fbtype = k.fbtype AND cn.ea = k.ea
      ANTI JOIN names x ON x.fb = k.fb AND x.ap = k.ap AND x.inst = k.inst AND x.ea = k.ea
      WHERE b.kks <> ''`);
    // block type name and place also for the named signals
    await c.run(`UPDATE names SET blockName = coalesce(names.blockName, b.blockName), cabinet = coalesce(nullif(names.cabinet, ''), b.cabinet),
      slot = coalesce(nullif(names.slot, ''), b.slot), descr = coalesce(nullif(trim(names.descr), ''), nullif(b.descr, ''), names.descr) FROM blocks b WHERE b.fb = names.fb AND b.ap = names.ap AND b.inst = names.inst`);
  }
  // Signal groups of the extract (trend and log groups). Members are given by automation processor, instance and I/O
  // number; they are matched to the archive's signals on those three.
  const gfiles = all.filter((f) => path.basename(f) === '_groups.parquet');
  await c.run(gfiles.length ? `CREATE TABLE groups AS SELECT DISTINCT ON (gid, pos, ap, inst, ea) * FROM read_parquet(${list(gfiles)}, union_by_name = true)`
    : 'CREATE TABLE groups (gid INTEGER, kks VARCHAR, sig VARCHAR, text VARCHAR, file VARCHAR, pos INTEGER, ap SMALLINT, inst SMALLINT, ea SMALLINT)');
  // scale and colour of trend group members: added in 0.6.0, older group files lack them
  for (const [col, ty] of [['lo', 'DOUBLE'], ['hi', 'DOUBLE'], ['col', 'VARCHAR']]) await c.run(`ALTER TABLE groups ADD COLUMN IF NOT EXISTS ${col} ${ty}`);
  await c.run(`CREATE TABLE tags AS
  SELECT a.*, n.kks, n.sig, n.descr, n.unit, n.range, n.area, n.cabinet, n.slot, n.blockName FROM (
    SELECT fb, ap, inst, ea, any_value(k0) k0, any_value(fbtype) fbtype, any_value(sigtype) sigtype,
           count(*) n, min(val) vmin, max(val) vmax FROM ev GROUP BY ALL) a
  LEFT JOIN names n USING (fb, ap, inst, ea)`);
  await c.run(`CREATE TABLE gmem AS SELECT g.gid, g.pos, t.fb, t.ap, t.inst, t.ea FROM groups g JOIN tags t USING (ap, inst, ea)`);
  // one search text per signal: designation, signal, description, functional area, cabinet, block type and group names
  await c.run(`CREATE TABLE hay AS WITH gt AS (SELECT m.fb, m.ap, m.inst, m.ea, string_agg(DISTINCT concat_ws(' ', g.kks, g.sig, g.text), ' ') gtxt
      FROM gmem m JOIN (SELECT DISTINCT gid, kks, sig, text FROM groups) g USING (gid) GROUP BY ALL)
    SELECT t.fb, t.ap, t.inst, t.ea, concat_ws(' ', t.kks, t.sig, t.descr, t.range, t.area, t.cabinet, t.slot, t.blockName, gt.gtxt) txt
    FROM tags t LEFT JOIN gt USING (fb, ap, inst, ea)`);
  // archive windows from the file headers (records older than a window are last values carried in)
  const kv = (await c.runAndReadAll(`SELECT decode(key), decode(value) FROM parquet_kv_metadata(${list(files)})`)).getRows();
  const ws = kv.filter(([k]) => k === 'window_start_unix').map(([, v]) => Number(v) * 1000);
  const we = kv.filter(([k]) => k === 'window_end_unix').map(([, v]) => Number(v) * 1000 + 999);
  const cnt = (await c.runAndReadAll(`SELECT count(*), (SELECT count(*) FROM tags), (SELECT count(kks) FROM tags) FROM ev`)).getRows()[0].map(Number);
  // Sequence of events: binary state changes from part 3 of each archive file, duplicates between files removed, in time
  // order. Part 2 repeats the last known state of every binary signal at the start of each file; records found only there
  // are kept as snapshots (snap = true), used for the state carried into a window but never listed as events.
  // Built in the background on its own connection so the signal view starts at once; event requests wait for it.
  const sc = await d.connect();
  await sc.run("SET TimeZone = 'UTC'");
  // switch over only now, so requests during a reload keep using the previous plant
  plant = name; dataFiles = files; nameFiles = nf; db = d; con = c; soeCon = sc; counts = cnt; nSoe = null; coverage = null;
  win = [Math.min(...ws), Math.max(...we), cnt[0]];
  console.log(`plant '${name}': ${files.length} archive file(s), ${cnt[0]} values, ${cnt[1]} tags (${cnt[2]} named) in ${Date.now() - t0} ms`);
  soeReady = (async () => {
    // et: event class bit mask (record bytes 0-1); urs: event cause (bytes 16-17; bytes 18-19 are padding);
    // qc: 16-bit quality code (bytes 28-29). See lib/codes.mjs.
    await sc.run(`CREATE TABLE soe AS SELECT ts, fb, ap, inst, ea, ((fl >> 8) & 1)::UTINYINT st, (k0::INTEGER & 65535) et,
    (cause & 65535)::INTEGER urs, (q::INTEGER | ((fl & 255)::INTEGER << 8)) qc, min(source) source, max(part) = 2 snap
  FROM read_parquet(${list(files)}) WHERE sigtype = -3 AND part IN (2, 3) GROUP BY ts, fb, ap, inst, ea, st, et, urs, qc ORDER BY ts`);
    if (plant === name) nSoe = Number((await sc.runAndReadAll('SELECT count(*) FROM soe WHERE NOT snap')).getRows()[0][0]);
    console.log(`${nSoe} binary events ready after ${Date.now() - t0} ms`);
  })();
  soeReady.catch((e) => console.error(`binary events not available: ${e.message}`));
}
const plants0 = listPlants();
const first = process.env.PLANT || [...plants0].sort((a, b) => (a === 'demo') - (b === 'demo') || newest(b) - newest(a))[0];
if (process.env.PLANT && !plants0.includes(first)) { console.error(`plant '${first}' not found under ${dataDir} (have: ${plants0.join(', ') || 'none'})`); process.exit(1); }
if (plants0.length > 1) console.log(`plants found: ${plants0.join(', ')}; showing '${first}' (switch in the browser: Plants and import)`);
if (first) await load(first); else console.log(`no decoded archive yet under ${dataDir}: import one in the browser`);

// Import in the browser: the same decoder and name import as the command line, run as child processes of this server,
// with progress for the page. One import at a time. Sources are only read; output goes to the data folder.
const job = { state: 'idle', plant: null, step: '', done: 0, total: 0, lines: [], started: 0, ended: 0, child: null };
const countArchives = (p) => { try { const st = fs.statSync(p); if (st.isFile()) return 1;
  return fs.readdirSync(p, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? countArchives(path.join(p, e.name)) : /^l_proz$/i.test(e.name) ? 1 : 0), 0); } catch { return 0; } };
const step = (label, script, args) => new Promise((ok, fail) => {
  job.step = label;
  const c = spawn(process.execPath, [path.join(root, script), ...args], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  job.child = c;
  const take = (d) => { for (const l of String(d).split(/\r?\n/).filter(Boolean)) {
    job.lines.push(l); if (job.lines.length > 400) job.lines.splice(0, job.lines.length - 400);
    if (/ rows, \d+ ms$/.test(l) || l.startsWith('FAILED ') || l.startsWith('SKIPPED ')) job.done++;
    if (l.startsWith('SKIPPED ')) job.skipped++; } };
  c.stdout.on('data', take); c.stderr.on('data', take);
  c.on('error', fail);
  c.on('close', (code) => { job.child = null; code === 0 ? ok() : fail(new Error(`${label} stopped (exit code ${code})`)); });
});
async function startImport({ src, plant: pl, names }) {
  if (job.state === 'running') throw new Error('an import is already running');
  pl = String(pl || '').replace(/[^A-Za-z0-9_-]/g, '');
  if (!pl) throw new Error('give the plant a short name (letters and digits)');
  src = src ? path.resolve(String(src)) : ''; names = names ? path.resolve(String(names)) : '';
  if (!src && !names) throw new Error('choose an archive disk folder, a signal database extract folder, or both');
  if (src && !fs.existsSync(src)) throw new Error(`archive folder not found: ${src}`);
  if (names && !fs.existsSync(path.join(names, 'bpr_signal.dat')) && !fs.existsSync(path.join(names, 'bpr_kennz.dat')))
    throw new Error(`no bpr_signal.dat or bpr_kennz.dat in ${names}`);
  if (!src && !isPlant(pl)) throw new Error(`plant '${pl}' has no decoded archive yet: choose the archive disk folder too`);
  const total = src ? countArchives(src) : 0;
  if (src && !total) throw new Error(`no archive files (L_PROZ) found under ${src}. If the folder is in a cloud drive, make it available offline first.`);
  Object.assign(job, { state: 'running', plant: pl, step: '', done: 0, skipped: 0, total, lines: [], started: Date.now(), ended: 0 });
  (async () => {
    if (src) await step('decoding archive files', 'bin/decode.mjs', [src, '--out', dataDir, '--plant', pl]);
    if (names) await step('importing signal names', 'bin/bdm.mjs', [names, '--out', path.join(dataDir, pl, '_tags.parquet')]);
    job.step = 'opening the plant'; await load(pl);
    Object.assign(job, { state: 'done', step: 'done', ended: Date.now() });
  })().catch((e) => { job.lines.push(e.message); Object.assign(job, { state: 'failed', step: e.message, ended: Date.now() }); });
  return jobInfo();
}
const jobInfo = () => ({ state: job.state, plant: job.plant, step: job.step, done: job.done, skipped: job.skipped || 0, total: job.total, lines: job.lines.slice(-60),
  seconds: job.started ? Math.round(((job.ended || Date.now()) - job.started) / 1000) : 0 });
function plantsInfo() {
  return listPlants().map((name) => { const fsz = walk(path.join(dataDir, name));
    return { name, current: name === plant, files: fsz.filter((f) => !path.basename(f).startsWith('_')).length,
      names: fsz.some((f) => path.basename(f) === '_tags.parquet'), mb: Math.round(fsz.reduce((n, f) => n + fs.statSync(f).size, 0) / 1e6), newest: newest(name) }; });
}
async function post(url, body) {
  const s = url.searchParams;
  if (url.pathname === '/api/choose') {
    const what = s.get('what') === 'names' ? 'Choose the signal database extract folder (bpr_signal.dat, bpr_kennz.dat)' : 'Choose a copy of an archive disk folder (or one TAV folder)';
    const p = await chooseFolder(what);
    return p === undefined ? { path: null, noDialog: true } : { path: p };
  }
  if (url.pathname === '/api/import') return startImport(body || {});
  for (const kind of ['groups', 'reports']) {
    if (url.pathname === `/api/my${kind}`) { if (!plant) throw new Error('no plant open'); return saveOwn(kind, body || {}); }
    if (url.pathname === `/api/my${kind}/delete`) { if (!plant) throw new Error('no plant open'); writeOwn(kind, readOwn(kind).filter((x) => x.id !== s.get('id'))); return { ok: true }; }
  }
  if (url.pathname === '/api/import/stop') { if (job.child) job.child.kill(); return jobInfo(); }
  if (url.pathname === '/api/plant') {
    const name = s.get('name') || '';
    if (!listPlants().includes(name)) throw new Error(`plant '${name}' not found`);
    if (job.state === 'running') throw new Error('wait until the import has finished');
    if (name !== plant) await load(name);
    return { plant };
  }
  throw new Error('unknown endpoint');
}

const tagRe = /^(-?\d+)\.(-?\d+)\.(-?\d+)\.(-?\d+)$/;

// Own signal groups and report layouts: small JSON files in the plant's folder of the data folder (never in a source).
const ownFile = (kind) => path.join(dataDir, plant, kind === 'groups' ? '_mygroups.json' : '_myreports.json');
const readOwn = (kind) => { try { return JSON.parse(fs.readFileSync(ownFile(kind), 'utf8')); } catch { return []; } };
const writeOwn = (kind, items) => { coverage = null; const f = ownFile(kind); fs.writeFileSync(`${f}.tmp`, JSON.stringify(items, null, 1)); fs.renameSync(`${f}.tmp`, f); };
const idList = (ids) => (Array.isArray(ids) ? ids : []).map(String).filter((x) => tagRe.test(x));
const keysSql = (ids, a = 't') => (ids.length ? `(${a}.fb, ${a}.ap, ${a}.inst, ${a}.ea) IN (${ids.map((x) => `(${x.split('.').map(Number).join(', ')})`).join(', ')})` : 'FALSE');
const ownGroup = (gid) => readOwn('groups').find((g) => g.id === gid);
function saveOwn(kind, body) {
  const items = readOwn(kind), name = String(body.name || '').trim().slice(0, 80);
  if (!name) throw new Error('give it a name');
  const item = kind === 'groups'
    ? { id: '', name, text: String(body.text || '').trim().slice(0, 200), members: idList(body.members).slice(0, 500) }
    : { id: '', name, tags: (Array.isArray(body.tags) ? body.tags : []).filter((x) => tagRe.test(String(x.id))).slice(0, 40).map((x) => ({ id: String(x.id), stat: String(x.stat || 'avg').slice(0, 8) })),
      step: Number(body.step) || 3600000, from: Number(body.from) || null, to: Number(body.to) || null };
  if (kind === 'groups' && !item.members.length) throw new Error('a group needs at least one signal');
  if (kind === 'reports' && !item.tags.length) throw new Error('a report needs at least one signal');
  const old = items.findIndex((x) => x.id === body.id);
  item.id = old >= 0 ? items[old].id : `u${Math.max(0, ...items.map((x) => Number(String(x.id).slice(1)) || 0)) + 1}`;
  item.saved = new Date().toISOString();
  if (old >= 0) items[old] = item; else items.push(item);
  writeOwn(kind, items); return item;
}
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
  if (url.pathname === '/api/plants') return { dataDir, plants: plantsInfo(), job: jobInfo() };
  if (url.pathname === '/api/import') return jobInfo();
  if (!plant) { if (url.pathname === '/api/info') return { plant: null, dataDir }; throw new Error('no plant loaded yet: import an archive first'); }
  if (url.pathname === '/api/info') return { plant, rows: num(win[2]), from: num(win[0]), to: num(win[1]), files: dataFiles.length, tags: counts[1], named: counts[2], events: nSoe };
  if (url.pathname === '/api/tags') {
    const term = (s.get('q') || '').trim();
    const sel = `SELECT t.fb, t.ap, t.inst, t.ea, t.k0, t.fbtype, t.sigtype, t.n, t.vmin, t.vmax, t.kks, t.sig, t.descr, t.unit, t.range, t.area, t.cabinet, t.slot, t.blockName
      FROM tags t JOIN hay h USING (fb, ap, inst, ea)`;
    const SORT = { busy: 't.n DESC', kks: 't.kks NULLS LAST, t.sig', key: 't.fb, t.ap, t.inst, t.ea', ap: 't.ap, t.fb, t.inst, t.ea',
      cabinet: "nullif(t.cabinet, '') NULLS LAST, t.slot, t.fb, t.ap, t.inst, t.ea", descr: "nullif(trim(t.descr), '') NULLS LAST, t.kks" };
    let sort = SORT[s.get('sort')] || SORT.busy;
    let where = 'TRUE', params = [];
    if (/^[-\d.\s/]+$/.test(term)) {
      params = term.split(/[.\s/]+/).filter(Boolean).map(Number).slice(0, 4);
      where = params.map((_, i) => `t.${['fb', 'ap', 'inst', 'ea'][i]} = ?`).join(' AND ') || 'TRUE';
    } else if (term) {
      params = term.split(/\s+/).slice(0, 6).map((w) => `%${w}%`);
      where = params.map(() => 'h.txt ILIKE ?').join(' AND ');
    }
    const gid = s.get('group');
    const own = gid && /^u\d+$/.test(gid) ? ownGroup(gid) : null;
    if (own) { // members of one of your own groups, in your order
      where += ` AND ${keysSql(own.members)}`;
      if (!s.get('sort')) sort = own.members.length ? `CASE ${own.members.map((x, i) => `WHEN (t.fb, t.ap, t.inst, t.ea) = (${x.split('.').map(Number).join(', ')}) THEN ${i}`).join(' ')} END` : sort;
    } else if (gid != null && gid !== '' && Number.isInteger(Number(gid))) { // members of one signal group, in the group's order
      where += ' AND (t.fb, t.ap, t.inst, t.ea) IN (SELECT (fb, ap, inst, ea) FROM gmem WHERE gid = ?)'; params.push(Number(gid));
      if (!s.get('sort')) sort = `(SELECT min(pos) FROM gmem m WHERE m.gid = ${Number(gid)} AND m.fb = t.fb AND m.ap = t.ap AND m.inst = t.inst AND m.ea = t.ea)`;
    }
    const named = s.get('named') === '1' ? ' AND t.kks IS NOT NULL' : '';
    const lim = Math.min(Math.max(Number(s.get('limit') || 300), 1), 1000), off = Math.max(Math.floor(Number(s.get('offset') || 0)), 0);
    const rows = (await q(`${sel} WHERE ${where}${named} ORDER BY ${sort}, t.fb, t.ap, t.inst, t.ea LIMIT ${lim} OFFSET ${off}`, params)).map((r) => [...r.slice(0, 15), classLetters(r[4]), ...r.slice(15)]);
    const total = (await q(`SELECT count(*) FROM tags t JOIN hay h USING (fb, ap, inst, ea) WHERE ${where}${named}`, params))[0][0];
    return { total, offset: off, rows };
  }
  if (url.pathname === '/api/groups') { // signal groups of the extract, with their members found in this archive
    const term = (s.get('q') || '').trim();
    const params = term ? term.split(/\s+/).slice(0, 4).map((w) => `%${w}%`) : [];
    const where = params.length ? params.map(() => "concat_ws(' ', g.kks, g.sig, g.text, g.gid) ILIKE ?").join(' AND ') : 'TRUE';
    const rows = await q(`SELECT g.gid, any_value(g.kks), any_value(g.sig), any_value(g.text), count(DISTINCT g.pos), count(DISTINCT (m.fb, m.ap, m.inst, m.ea))
      FROM groups g LEFT JOIN gmem m ON m.gid = g.gid AND m.pos = g.pos WHERE ${where} GROUP BY g.gid ORDER BY 2, 4, 1 LIMIT 500`, params);
    // your own groups first: [id, name, '', text, members, found, true]
    const words = term.toLowerCase().split(/\s+/).filter(Boolean);
    const mine = [];
    for (const g of readOwn('groups')) {
      if (words.length && !words.every((w) => `${g.name} ${g.text}`.toLowerCase().includes(w))) continue;
      const found = g.members.length ? (await q(`SELECT count(*) FROM tags t WHERE ${keysSql(g.members)}`, []))[0][0] : 0;
      mine.push([g.id, g.name, '', g.text, g.members.length, found, true]);
    }
    return { total: (await q('SELECT count(DISTINCT gid) FROM groups', []))[0][0], mine: mine.length, rows: [...mine, ...rows] };
  }
  if (url.pathname === '/api/group') { // one group with its members' scale and colour (trend groups of the extract) for the charts
    const gid = s.get('gid') || '';
    if (/^u\d+$/.test(gid)) { const g = ownGroup(gid); if (!g) throw new Error('group not found'); return { id: g.id, name: g.name, text: g.text, own: true, members: g.members.map((id) => ({ id })) }; }
    if (!Number.isInteger(Number(gid)) || gid === '') throw new Error('group must be a number or u<number>');
    const head = (await q('SELECT any_value(kks), any_value(sig), any_value(text) FROM groups WHERE gid = ?', [Number(gid)]))[0] || [];
    const m = await q(`SELECT m.fb || '.' || m.ap || '.' || m.inst || '.' || m.ea, min(g.pos), any_value(g.lo), any_value(g.hi), any_value(g.col)
      FROM groups g JOIN gmem m ON m.gid = g.gid AND m.pos = g.pos WHERE g.gid = ? GROUP BY 1 ORDER BY 2`, [Number(gid)]);
    return { id: Number(gid), name: `${head[0] || ''} ${head[1] || ''}`.trim(), text: head[2] || '', own: false, members: m.map(([id, pos, lo, hi, col]) => ({ id, pos, lo, hi, col })) };
  }
  if (url.pathname === '/api/mygroups') return { rows: readOwn('groups') };
  if (url.pathname === '/api/myreports') return { rows: readOwn('reports') };
  if (url.pathname === '/api/tree') return tree(s);
  if (url.pathname === '/api/report') return report(s);
  if (url.pathname === '/api/coverage') return coverageInfo();
  if (url.pathname === '/api/tag') {
    const m2 = tagRe.exec(s.get('tag') || ''); if (!m2) throw new Error('tag must be fb.ap.inst.ea');
    const r = await q(`SELECT t.kks, t.sig, t.descr, t.unit, t.range, t.n, t.sigtype, t.k0, t.fbtype, n.area, n.cabinet, n.slot, n.src, n.blockName
      FROM tags t LEFT JOIN names n USING (fb, ap, inst, ea) WHERE t.fb = ? AND t.ap = ? AND t.inst = ? AND t.ea = ?`, m2.slice(1, 5).map(Number));
    const [kks, sig, descr, unit, range, n, sigtype, k0, fbtype, area, cabinet, slot, src, blockName] = r[0] || [];
    return r[0] ? { kks, sig, descr, unit, range, n, bin: sigtype === -3, cls: classLetters(k0), clsText: classText(k0), grp: classGroup(k0),
      sigtype, dataType: DATA_TYPE[sigtype] || String(sigtype), blockType: fbtype, blockName, area, cabinet, slot, derived: src === 'block' } : {};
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

// ---- Tag navigator: the signals as a tree, by plant designation (unit, system, equipment) or by location
// (functional area, AP, cabinet, equipment). The search words narrow the tree. The last level lists the signals.
const TAGSEL = `SELECT t.fb, t.ap, t.inst, t.ea, t.k0, t.fbtype, t.sigtype, t.n, t.vmin, t.vmax, t.kks, t.sig, t.descr, t.unit, t.range, t.area, t.cabinet, t.slot, t.blockName
  FROM tags t JOIN hay h USING (fb, ap, inst, ea)`;
const TREES = {
  kks: [["coalesce(left(t.kks, 2), '')", 'unit'], ["coalesce(left(t.kks, 5), '')", 'system'], ["coalesce(t.kks, '')", 'equipment']],
  place: [['t.fb::VARCHAR', 'area'], ['t.ap::VARCHAR', 'ap'], ["coalesce(nullif(t.cabinet, ''), '')", 'cabinet'], ["coalesce(t.kks, '')", 'equipment']],
};
function termWhere(term) {
  if (/^[-\d.\s/]+$/.test(term)) { const params = term.split(/[.\s/]+/).filter(Boolean).map(Number).slice(0, 4); return { where: params.map((_, i) => `t.${['fb', 'ap', 'inst', 'ea'][i]} = ?`).join(' AND ') || 'TRUE', params }; }
  if (term) { const params = term.split(/\s+/).slice(0, 6).map((w) => `%${w}%`); return { where: params.map(() => 'h.txt ILIKE ?').join(' AND '), params }; }
  return { where: 'TRUE', params: [] };
}
async function tree(s) {
  const levels = TREES[s.get('by')] || TREES.kks;
  let pathv = []; try { pathv = JSON.parse(s.get('path') || '[]').map(String).slice(0, levels.length); } catch { pathv = []; }
  let { where, params } = termWhere((s.get('q') || '').trim());
  pathv.forEach((v, i) => { where += ` AND ${levels[i][0]} = ?`; params.push(v); });
  if (s.get('named') === '1') where += ' AND t.kks IS NOT NULL';
  if (pathv.length === levels.length) { // the signals of one leaf
    const rows = (await q(`${TAGSEL} WHERE ${where} ORDER BY t.kks NULLS LAST, t.sig, t.fb, t.ap, t.inst, t.ea LIMIT 1000`, params)).map((r) => [...r.slice(0, 15), classLetters(r[4]), ...r.slice(15)]);
    return { level: 'signals', path: pathv, rows };
  }
  const [k, level] = levels[pathv.length], next = levels[pathv.length + 1];
  const rows = await q(`SELECT ${k} k, count(*) n, ${next ? `count(DISTINCT ${next[0]})` : '0'} sub, sum(t.n) vals, count(*) FILTER (WHERE t.sigtype = -3) nbin,
      any_value(t.area), ${['system', 'equipment'].includes(level) ? "mode(nullif(trim(t.descr), ''))" : 'NULL'} FROM tags t JOIN hay h USING (fb, ap, inst, ea) WHERE ${where} GROUP BY k ORDER BY k LIMIT 3000`, params);
  return { level, path: pathv, rows: rows.map(([key, n, sub, vals, nbin, area, descr]) => ({ key, n, sub, vals, nbin, area, descr })) };
}

// ---- Reports: values of up to 40 signals per time step (minute, hour, shift, day ...). The archive holds a value when
// it changes, so a value counts until the next one: averages are weighted by time; min and max include the value held
// into the step; binary signals give state changes or the share of time in state 1.
const STATS = ['avg', 'min', 'max', 'first', 'last', 'chg', 'on'];
function steps(pts, cv, from, to, step) {
  const out = []; let i = 0, v = cv;
  for (let a = Math.floor(from / step) * step; a < to; a += step) {
    const s0 = Math.max(a, from), e = Math.min(a + step, to);
    let tA = s0, sum = 0, known = 0, on = 0, chg = 0, mn = v ?? Infinity, mx = v ?? -Infinity; const first = v;
    while (i < pts.length && pts[i][0] < e) {
      const [t, x] = pts[i++];
      if (v != null) { const d = t - tA; sum += v * d; known += d; if (v >= 0.5) on += d; if (x !== v) chg++; }
      v = x; tA = Math.max(t, s0); if (x < mn) mn = x; if (x > mx) mx = x;
    }
    if (v != null) { const d = e - tA; sum += v * d; known += d; if (v >= 0.5) on += d; }
    out.push({ avg: known ? sum / known : null, min: Number.isFinite(mn) ? mn : null, max: Number.isFinite(mx) ? mx : null, first, last: v, chg, on: known ? on / known : null });
  }
  return out;
}
async function report(s) {
  const ids = (s.get('tags') || '').split(',').filter((x) => tagRe.test(x)).slice(0, 40);
  if (!ids.length) throw new Error('choose at least one signal');
  const st = (s.get('stats') || '').split(',');
  const from = Math.round(Number(s.get('from') || win[0])), to = Math.round(Number(s.get('to') || win[1]));
  const step = Math.max(1000, Math.round(Number(s.get('step') || 3600000)));
  if (!(to > from)) throw new Error('the period must end after it starts');
  if ((to - from) / step > 5000) throw new Error('more than 5,000 rows: choose a longer step or a shorter period');
  const t = []; for (let a = Math.floor(from / step) * step; a < to; a += step) t.push(Math.max(a, from));
  const cols = [];
  for (const [j, id] of ids.entries()) {
    const key = id.split('.').map(Number);
    const meta = (await q(`SELECT t.kks, t.sig, t.descr, t.unit, t.range, t.sigtype FROM tags t WHERE t.fb = ? AND t.ap = ? AND t.inst = ? AND t.ea = ?`, key))[0];
    if (!meta) { cols.push({ id, missing: true, stat: st[j] || 'avg', v: t.map(() => null), total: null }); continue; }
    const [kks, sig, descr, unit, range, sigtype] = meta, bin = sigtype === -3;
    const stat = STATS.includes(st[j]) ? st[j] : bin ? 'chg' : 'avg';
    const pts = (await q(`SELECT DISTINCT epoch_ms(ts) t, val FROM ev WHERE fb = ? AND ap = ? AND inst = ? AND ea = ?
      AND ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000) AND isfinite(val) ORDER BY t, val`, [...key, from, to - 1]));
    const prev = await q(`SELECT val FROM ev WHERE fb = ? AND ap = ? AND inst = ? AND ea = ? AND ts < make_timestamp(? * 1000) AND isfinite(val) ORDER BY ts DESC LIMIT 1`, [...key, from]);
    const cv = prev.length ? prev[0][0] : null;
    const rows = steps(pts, cv, from, to, step), all = steps(pts, cv, from, to, to - from + 1)[0];
    cols.push({ id, kks, sig, descr, unit, range, bin, stat, n: pts.length, v: rows.map((r) => r[stat]), total: stat === 'chg' ? rows.reduce((x, r) => x + r.chg, 0) : all[stat] });
  }
  return { plant, from, to, step, t, cols };
}

// ---- Data range: archive files on the time axis, values per day, gaps, and how the signals got their names.
async function coverageInfo() {
  if (coverage && coverage.plant === plant) return coverage.body;
  const kv = (await con.runAndReadAll(`SELECT file_name, decode(key), decode(value) FROM parquet_kv_metadata(${list(dataFiles)})`)).getRows();
  const meta = new Map(); for (const [f, k, v] of kv) { if (!meta.has(f)) meta.set(f, {}); meta.get(f)[k] = v; }
  const per = new Map((await q(`SELECT filename, count(*), count(DISTINCT (fb, ap, inst, ea)), epoch_ms(min(ts)), epoch_ms(max(ts)) FROM read_parquet(${list(dataFiles)}, filename = true) GROUP BY 1`, [])).map((r) => [r[0], r.slice(1)]));
  const files = dataFiles.map((f) => { const m = meta.get(f) || {}, p = per.get(f) || [0, 0, null, null];
    const rel = path.relative(path.join(dataDir, plant), f).split(path.sep);
    return { file: rel.join('/'), disk: rel.length > 1 ? rel[0] : '', source: m.source_id || '', start: Number(m.window_start_unix) * 1000 || p[2], end: Number(m.window_end_unix) * 1000 + 999 || p[3],
      values: p[0], signals: p[1], first: p[2], last: p[3], decoder: m.decoder || '' }; }).sort((a, b) => a.start - b.start || a.file.localeCompare(b.file));
  const gaps = [], overlaps = []; let reach = -Infinity, last = null;
  for (const f of files) {
    if (reach > -Infinity && f.start - reach > 60000) gaps.push({ from: reach, to: f.start });
    // the same period on two disks (for example a second copy with other content): more than a minute in common
    if (last && last.disk !== f.disk && reach - f.start > 60000) overlaps.push({ from: f.start, to: Math.min(reach, f.end), a: last.file, b: f.file });
    if (f.end > reach) { reach = f.end; last = f; }
  }
  const days = await q(`SELECT epoch_ms(date_trunc('day', ts)) d, count(*), count(DISTINCT (fb, ap, inst, ea)) FROM ev WHERE ts >= make_timestamp(? * 1000) GROUP BY 1 ORDER BY 1`, [win[0]]);
  const older = (await q('SELECT count(*), epoch_ms(min(ts)) FROM ev WHERE ts < make_timestamp(? * 1000)', [win[0]]))[0];
  const src = await q(`SELECT CASE WHEN n.src = 'block' THEN 'block' WHEN n.kks IS NOT NULL THEN 'extract' ELSE 'none' END s, t.fb, any_value(t.area), t.ap < 0 neg, t.sigtype, count(*), sum(t.n)
    FROM tags t LEFT JOIN names n USING (fb, ap, inst, ea) GROUP BY s, t.fb, neg, t.sigtype ORDER BY t.fb`, []);
  let extract = null; try { extract = JSON.parse(fs.readFileSync(path.join(dataDir, plant, '_extract.json'), 'utf8')); } catch { extract = null; }
  const inExtract = (await q(`SELECT count(*), count(*) FILTER (WHERE n.src <> 'block') FROM names n`, []))[0];
  const body = { plant, from: win[0], to: win[1], values: win[2], files, gaps, overlaps, days: days.map(([d, n, sig]) => ({ d, n, sig })),
    carried: { values: older[0], oldest: older[1] }, names: src.map(([s, fb, area, neg, sigtype, n, vals]) => ({ s, fb, area, neg, type: DATA_TYPE[sigtype] || String(sigtype), sigtype, n, vals })),
    namesTotal: inExtract[1], extract, groups: (await q('SELECT count(DISTINCT gid) FROM groups', []))[0][0], ownGroups: readOwn('groups').length, ownReports: readOwn('reports').length };
  coverage = { plant, body };
  return body;
}

// Filters shared by the event endpoints: time window, words (designation, signal, description, state text), state.
function soeWhere(s) {
  const from = Math.round(Number(s.get('from') || win[0])), to = Math.round(Number(s.get('to') || win[1]));
  let where = `NOT e.snap AND e.ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000)`; const params = [from, to];
  let term = (s.get('q') || '').trim();
  const exact = tagRe.exec(term); // an address alone means exactly that signal
  if (exact) { where += ' AND e.fb = ? AND e.ap = ? AND e.inst = ? AND e.ea = ?'; params.push(...exact.slice(1, 5).map(Number)); term = ''; }
  if (term) for (const w of term.split(/\s+/).slice(0, 4)) {
    where += ` AND (coalesce(h.txt, '') || ' ' || e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea) ILIKE ?`;
    params.push(`%${w}%`);
  }
  if (s.get('st') === '0' || s.get('st') === '1') { where += ' AND e.st = ?'; params.push(Number(s.get('st'))); }
  const cls = Number(s.get('cls') || 0); // event class bit mask, e.g. 2 = alarms, 6 = alarms and warnings
  if (Number.isInteger(cls) && cls > 0 && cls <= 0xffff) { where += ' AND (e.et & ?) <> 0'; params.push(cls); }
  if (s.get('bad') === '1') where += ' AND e.qc <> 0'; // only events with a quality code set
  const gid = s.get('group'); // members of one signal group of the extract, or of one of your own groups
  if (gid && /^u\d+$/.test(gid)) where += ` AND ${keysSql((ownGroup(gid) || { members: [] }).members, 'e')}`;
  else if (gid != null && gid !== '' && Number.isInteger(Number(gid))) { where += ' AND (e.fb, e.ap, e.inst, e.ea) IN (SELECT (fb, ap, inst, ea) FROM gmem WHERE gid = ?)'; params.push(Number(gid)); }
  // drill-down from the statistics: one functional area, AP, cabinet, block type or class group
  for (const [k, col] of [['fb', 'e.fb'], ['apn', 'e.ap']]) { const v = s.get(k); if (v != null && v !== '' && Number.isInteger(Number(v))) { where += ` AND ${col} = ?`; params.push(Number(v)); } }
  for (const [k, col] of [['cab', 'n.cabinet'], ['blk', 'n.blockName']]) { const v = s.get(k); if (v != null && v !== '') { if (v === '–') where += ` AND nullif(${col}, '') IS NULL`; else { where += ` AND ${col} = ?`; params.push(v); } } }
  const cg = s.get('cg'); if (cg && /^[A-Z]$/.test(cg)) { where += ` AND (${GROUP_SQL}) = ?`; params.push(cg); }
  const tg = tagRe.exec(s.get('tag') || '');
  if (tg) { where += ' AND e.fb = ? AND e.ap = ? AND e.inst = ? AND e.ea = ?'; params.push(...tg.slice(1, 5).map(Number)); }
  return { where, params, from, to };
}
const soeFrom = 'soe e LEFT JOIN names n USING (fb, ap, inst, ea) LEFT JOIN hay h USING (fb, ap, inst, ea)';
async function soeApi(p, s) {
  await soeReady;
  const { where, params, from, to } = soeWhere(s);
  if (p === '/api/soe') {
    const limit = Math.min(Math.max(Number(s.get('limit') || 500), 1), 5000), offset = Math.max(Number(s.get('offset') || 0), 0);
    const dir = s.get('order') === 'desc' || s.get('dir') === 'desc' ? 'DESC' : 'ASC';
    // sort by any column of the list; ties keep time order
    const SORT = { time: `e.ts ${dir}`, kks: `n.kks ${dir} NULLS LAST, n.sig ${dir}`, descr: `nullif(trim(n.descr), '') ${dir} NULLS LAST`, state: `e.st ${dir}`,
      cls: `e.et ${dir}`, cause: `e.urs ${dir}`, quality: `e.qc ${dir}`, address: `e.fb ${dir}, e.ap ${dir}, e.inst ${dir}, e.ea ${dir}` };
    const order = SORT[s.get('sort')] || SORT.time;
    const rows = (await q(`SELECT epoch_us(e.ts), strftime(e.ts, '%Y-%m-%d %H:%M:%S.%g'), e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea,
        n.kks, n.sig, n.descr, n.range, e.st, e.et, e.urs, e.qc, e.source
      FROM ${soeFrom} WHERE ${where} ORDER BY ${order}, e.ts, e.fb, e.ap, e.inst, e.ea LIMIT ${limit} OFFSET ${offset}`, params))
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
        mode(e.et) et, any_value(n.area), any_value(n.cabinet), any_value(n.slot), any_value(n.blockName) FROM ${soeFrom} WHERE ${where} GROUP BY e.fb, e.ap, e.inst, e.ea ORDER BY first, e.fb, e.ap, e.inst, e.ea LIMIT ${lim}`, params);
    if (!sigs.length) return { rows: [] };
    // Signals that change very often (a chattering contact can change ten times a second) would make the page draw
    // millions of lines and the browser run out of memory. Up to DENSE changes in the window a signal gets every change;
    // above that it gets the changes counted per time slot (1/500 of the window) with the state at the end of each slot.
    const DENSE = 400, NB = 500, keyOf = (r) => `(${r.slice(0, 4).map(Number).join(', ')})`;
    const keys = sigs.map(keyOf).join(', ');
    const inKeys = `(e.fb, e.ap, e.inst, e.ea) IN (${keys})`;
    const sparse = sigs.filter((r) => Number(r[9]) <= DENSE), dense = sigs.filter((r) => Number(r[9]) > DENSE);
    const ch = sparse.length ? await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, epoch_us(e.ts), e.st FROM soe e
      WHERE NOT e.snap AND (e.fb, e.ap, e.inst, e.ea) IN (${sparse.map(keyOf).join(', ')}) AND e.ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000) ORDER BY e.ts`, [from, to]) : [];
    const slotUs = Math.max(1, Math.ceil(((to - from) * 1000) / NB));
    const dn = dense.length ? await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, (floor((epoch_us(e.ts) - ${from * 1000}) / ${slotUs}))::INTEGER b, count(*)::INTEGER, arg_max(e.st, e.ts)::INTEGER
      FROM soe e WHERE NOT e.snap AND (e.fb, e.ap, e.inst, e.ea) IN (${dense.map(keyOf).join(', ')}) AND e.ts BETWEEN make_timestamp(? * 1000) AND make_timestamp(? * 1000) GROUP BY ALL ORDER BY 1, 2`, [from, to]) : [];
    const dm = new Map();
    for (const [id, bi, n, last] of dn) { if (!dm.has(id)) dm.set(id, []); dm.get(id).push([from * 1000 + bi * slotUs, n, last]); }
    // state carried into the window: the last change or snapshot before it (null if the archive holds none)
    const prev = await q(`SELECT e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea, arg_max(e.st, e.ts)::INTEGER FROM soe e
      WHERE ${inKeys} AND e.ts < make_timestamp(? * 1000) GROUP BY ALL`, [from]);
    const pm = new Map(prev), cm = new Map();
    for (const [id, us, st] of ch) { if (!cm.has(id)) cm.set(id, []); cm.get(id).push([us, st]); }
    return { rows: sigs.map(([fb, ap, inst, ea, kks, sig, descr, range, first, c, et, area, cabinet, slot, block]) => {
      const id = `${fb}.${ap}.${inst}.${ea}`;
      return { id, fb, ap, kks, sig, descr, range, first, n: c, et, grp: classGroup(et), cls: classLetters(et), area, cabinet, slot, block,
        before: pm.has(id) ? pm.get(id) : null, ch: cm.get(id) || [], ...(dm.has(id) ? { dense: dm.get(id), slotUs } : {}) };
    }), more: sigs.length === lim };
  }
  if (p === '/api/soe/stats') { // Pareto: binary state changes per signal, functional area, AP, cabinet, block type, group or class
    const BY = {
      signal: [`e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea`, `coalesce(any_value(n.kks) || ' ' || coalesce(any_value(n.sig), ''), any_value(e.fb || '.' || e.ap || '.' || e.inst || '.' || e.ea))`, 'any_value(n.descr)'],
      area: ['e.fb::VARCHAR', `'Area ' || any_value(e.fb)`, 'any_value(n.area)'],
      ap: ['e.ap::VARCHAR', `CASE WHEN any_value(e.ap) < 0 THEN 'operating level ' || any_value(e.ap) ELSE 'AP ' || any_value(e.ap) END`, 'NULL'],
      cabinet: [`coalesce(nullif(n.cabinet, ''), '–')`, `coalesce(nullif(any_value(n.cabinet), ''), 'not in the extract')`, 'NULL'],
      block: [`coalesce(nullif(n.blockName, ''), '–')`, `coalesce(nullif(any_value(n.blockName), ''), 'unknown block type')`, 'NULL'],
      cls: [GROUP_SQL, GROUP_SQL.replace(/e\.et/g, 'any_value(e.et)'), 'NULL'],
    };
    const by = s.get('by') in BY || s.get('by') === 'group' ? s.get('by') : 'signal';
    const total = (await q(`SELECT count(*), count(DISTINCT (e.fb, e.ap, e.inst, e.ea)) FROM ${soeFrom} WHERE ${where}`, params))[0];
    if (by === 'group') { // a signal can sit in several groups: each group counts the changes of all its members
      const rows = await q(`WITH x AS (SELECT e.fb, e.ap, e.inst, e.ea, count(*) c, count(*) FILTER (WHERE e.st = 1) c1, min(e.ts) t0, max(e.ts) t1
          FROM ${soeFrom} WHERE ${where} GROUP BY ALL)
        SELECT g.gid::VARCHAR, any_value(g.kks || ' ' || g.sig), any_value(g.text), sum(x.c), sum(x.c1), count(*), strftime(min(x.t0), '%Y-%m-%d %H:%M:%S'), strftime(max(x.t1), '%Y-%m-%d %H:%M:%S')
        FROM x JOIN (SELECT DISTINCT gid, fb, ap, inst, ea FROM gmem) m USING (fb, ap, inst, ea) JOIN (SELECT DISTINCT gid, kks, sig, text FROM groups) g USING (gid)
        GROUP BY g.gid ORDER BY 4 DESC LIMIT 300`, params);
      return { by, total: total[0], signals: total[1], rows };
    }
    const [k, label, descr] = BY[by];
    const rows = await q(`SELECT ${k} k, ${label}, ${descr}, count(*) c, count(*) FILTER (WHERE e.st = 1), count(DISTINCT (e.fb, e.ap, e.inst, e.ea)),
        strftime(min(e.ts), '%Y-%m-%d %H:%M:%S'), strftime(max(e.ts), '%Y-%m-%d %H:%M:%S')
      FROM ${soeFrom} WHERE ${where} GROUP BY k ORDER BY c DESC, k LIMIT 300`, params);
    return { by, total: total[0], signals: total[1], rows };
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
  '/import.js': path.join(root, 'web', 'import.js'),
  '/stats.js': path.join(root, 'web', 'stats.js'),
  '/reports.js': path.join(root, 'web', 'reports.js'),
  '/range.js': path.join(root, 'web', 'range.js'),
  '/nav.js': path.join(root, 'web', 'nav.js'),
  '/manual.html': path.join(root, 'web', 'manual.html'),
  '/uPlot.min.css': path.join(root, 'node_modules', 'uplot', 'dist', 'uPlot.min.css'),
  '/uPlot.iife.min.js': path.join(root, 'node_modules', 'uplot', 'dist', 'uPlot.iife.min.js'),
};

// Only this computer: refuse requests addressed to any other host name (blocks DNS rebinding from web pages).
const okHost = (h) => /^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(h || '');
http.createServer(async (req, res) => {
  if (!okHost(req.headers.host)) { res.writeHead(403); return res.end('forbidden'); }
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'POST') {
      // only the viewer's own page: a custom header cannot be sent by other web sites without a CORS preflight, which is never granted
      if (req.headers['x-av'] !== '1') { res.writeHead(403); return res.end('forbidden'); }
      let raw = ''; for await (const d of req) { raw += d; if (raw.length > 1e5) throw new Error('request too large'); }
      const out = await post(url, raw ? JSON.parse(raw) : {});
      res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify(out));
    }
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
  if (process.env.OPEN_BROWSER) openBrowser(`http://127.0.0.1:${port}${process.env.AV_START_VIEW ? `/?view=${process.env.AV_START_VIEW}` : ''}`);
});
