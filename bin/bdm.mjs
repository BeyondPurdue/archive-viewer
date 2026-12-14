#!/usr/bin/env node
// Import a signal database extract (bpr_signal.dat, bpr_kennz.dat; '|' separated) as the tag name table.
// usage: node bin/bdm.mjs <folder with bpr_*.dat> --out data/<plant>/_tags.parquet
import fs from 'node:fs';
import path from 'node:path';
import { DuckDBInstance } from '@duckdb/node-api';

const args = process.argv.slice(2);
const oi = args.indexOf('--out'); const out = oi >= 0 ? args.splice(oi, 2)[1] : 'data/_tags.parquet';
const dir = args[0];
if (!dir) { console.error('usage: node bin/bdm.mjs <bdm folder> --out data/<plant>/_tags.parquet'); process.exit(2); }
const read = (f) => fs.existsSync(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), 'latin1').split(/\r?\n/).filter(Boolean).map((l) => l.split('|')) : [];
const key = (f) => f.slice(0, 8).map((x) => parseInt(x, 10));
const rows = new Map();
for (const f of read('bpr_signal.dat')) {
  const k = key(f); if (k.some(Number.isNaN)) continue;
  rows.set(`${k[1]}.${k[2]}.${k[4]}.${k[5]}`, { k, kks: f[10].trim(), sig: f[11].trim(), descr: f[13].trim(), unit: f[14].trim(), range: f[15].trim(), src: 'bpr_signal' });
}
let extra = 0;
for (const f of read('bpr_kennz.dat')) {
  const k = key(f); if (k.some(Number.isNaN)) continue;
  const id = `${k[1]}.${k[2]}.${k[4]}.${k[5]}`;
  if (!rows.has(id)) { rows.set(id, { k, kks: f[8].trim(), sig: f[9].trim(), descr: '', unit: '', range: '', src: 'bpr_kennz' }); extra++; }
}
// Where a signal sits: functional area name (bpr_fktbereich) and the block instance (bpr_instanz, or bpr_om_instanz
// where the extract has no bpr_instanz.dat): plant designation, text, block type, cabinet and slot.
const area = new Map(read('bpr_fktbereich.dat').map((f) => [parseInt(f[0], 10), (f[1] || '').trim()]));
const typeName = new Map(read('bpr_typ.dat').map((f) => [parseInt(f[0], 10), (f[1] || '').trim()]));
const blocks = new Map();
for (const file of ['bpr_instanz.dat', 'bpr_om_instanz.dat']) for (const f of read(file)) {
  const [fb, ap, inst, type] = [f[0], f[1], f[3], f[4]].map((x) => parseInt(x, 10));
  if ([fb, ap, inst].some(Number.isNaN) || blocks.has(`${fb}.${ap}.${inst}`)) continue;
  blocks.set(`${fb}.${ap}.${inst}`, { fb, ap, inst, type: Number.isNaN(type) ? -1 : type, kks: (f[7] || '').trim(), cab: (f[9] || '').trim(), slot: (f[10] || '').trim(), descr: (f[12] || '').trim() });
}
const byFbInst = new Map([...blocks.values()].map((b) => [`${b.fb}.${b.inst}`, b]));
const place = (fb, ap, inst) => blocks.get(`${fb}.${ap}.${inst}`) || byFbInst.get(`${fb}.${inst}`);
// connector names and texts per block type (bpr_typea: class, block type, connector, data type, ..., name, ..., text, ..., text for 1)
const conns = new Map();
for (const f of read('bpr_typea.dat')) {
  const [type, ea] = [f[1], f[2]].map((x) => parseInt(x, 10));
  if (!Number.isNaN(type) && !Number.isNaN(ea) && !conns.has(`${type}.${ea}`)) conns.set(`${type}.${ea}`, { type, ea, name: (f[5] || '').trim(), text: (f[7] || '').trim(), range: (f[10] || '').trim() });
}
const db = await DuckDBInstance.create(':memory:'); const con = await db.connect();
await con.run(`CREATE TABLE t (fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, k0 SMALLINT, fbtype SMALLINT, sigtype SMALLINT,
  kks VARCHAR, sig VARCHAR, descr VARCHAR, unit VARCHAR, range VARCHAR, src VARCHAR, area VARCHAR, cabinet VARCHAR, slot VARCHAR, blockName VARCHAR)`);
const app = await con.createAppender('t');
for (const r of rows.values()) {
  const [k0, fb, ap, , inst, ea, fbtype, sigtype] = r.k;
  for (const v of [fb, ap, inst, ea, k0, fbtype, sigtype]) app.appendSmallInt(v);
  const b = place(fb, ap, inst) || { cab: '', slot: '', type: fbtype };
  for (const v of [r.kks, r.sig, r.descr, r.unit, r.range, r.src, area.get(fb) || '', b.cab, b.slot, typeName.get(fbtype) || typeName.get(b.type) || '']) app.appendVarchar(v);
  app.endRow();
}
app.closeSync();
fs.mkdirSync(path.dirname(out), { recursive: true });
const lit = (f) => `'${f.replace(/'/g, "''")}'`;
await con.run(`COPY t TO ${lit(out)} (FORMAT parquet)`);
console.log(`${rows.size} tag names (${rows.size - extra} from bpr_signal, ${extra} more from bpr_kennz) -> ${out}`);
// block instances and connector names: the viewer names signals that the extract does not list from these
await con.run(`CREATE TABLE b (fb SMALLINT, ap SMALLINT, inst SMALLINT, fbtype SMALLINT, kks VARCHAR, descr VARCHAR, area VARCHAR, cabinet VARCHAR, slot VARCHAR, blockName VARCHAR)`);
const ab = await con.createAppender('b');
for (const x of blocks.values()) {
  for (const v of [x.fb, x.ap, x.inst, x.type]) ab.appendSmallInt(v);
  for (const v of [x.kks, x.descr, area.get(x.fb) || '', x.cab, x.slot, typeName.get(x.type) || '']) ab.appendVarchar(v);
  ab.endRow();
}
ab.closeSync();
await con.run(`CREATE TABLE c (fbtype SMALLINT, ea SMALLINT, name VARCHAR, text VARCHAR, range VARCHAR)`);
const ac = await con.createAppender('c');
for (const x of conns.values()) { ac.appendSmallInt(x.type); ac.appendSmallInt(x.ea); for (const v of [x.name, x.text, x.range]) ac.appendVarchar(v); ac.endRow(); }
ac.closeSync();
const dir2 = path.dirname(out);
if (blocks.size) await con.run(`COPY b TO ${lit(path.join(dir2, '_blocks.parquet'))} (FORMAT parquet)`);
if (conns.size) await con.run(`COPY c TO ${lit(path.join(dir2, '_connectors.parquet'))} (FORMAT parquet)`);
console.log(`${blocks.size} block instances, ${conns.size} connector names -> ${dir2}`);
// Signal groups of the extract (trend and log groups: bpr_gruppen with bpr_gru_sig, BdmGruppen.unl with BdmGru_Sig.unl):
// group number, its plant designation, signal and text, and the members by automation processor, instance and I/O number.
const groups = [], members = [];
for (const [gf, mf] of [['bpr_gruppen.dat', 'bpr_gru_sig.dat'], ['BdmGruppen.unl', 'BdmGru_Sig.unl']]) {
  const seen = new Set(groups.map((g) => g.gid));
  for (const f of read(gf)) {
    const gid = parseInt(f[3], 10); if (Number.isNaN(gid) || seen.has(gid)) continue;
    // unload files escape a backslash or a field separator with a backslash
    const un = (v) => (gf.endsWith('.unl') ? String(v || '').replace(/\\([\\|])/g, '$1') : String(v || '')).trim();
    seen.add(gid); groups.push({ gid, kks: un(f[0]), sig: un(f[1]), text: un(f[2]), file: gf });
  }
  let pos = 0;
  for (const f of read(mf)) {
    const [gid, p, ap, inst, ea] = [f[0], f[2], f[3], f[4], f[5]].map((x) => parseInt(x, 10));
    if ([gid, ap, inst, ea].some(Number.isNaN)) continue;
    // trend groups also hold the scale and the colour of each member (bpr_gru_sig: low, high, colour such as F-ROT)
    const lo = parseFloat(f[6]), hi = parseFloat(f[7]), col = String(f[8] || '').trim();
    members.push({ gid, pos: p > 0 ? p : ++pos, ap, inst, ea, lo: hi > lo ? lo : null, hi: hi > lo ? hi : null, col });
  }
}
if (groups.length) {
  await con.run('CREATE TABLE g (gid INTEGER, kks VARCHAR, sig VARCHAR, text VARCHAR, file VARCHAR)');
  const ag = await con.createAppender('g');
  for (const x of groups) { ag.appendInteger(x.gid); for (const v of [x.kks, x.sig, x.text, x.file]) ag.appendVarchar(v); ag.endRow(); }
  ag.closeSync();
  await con.run('CREATE TABLE gm (gid INTEGER, pos INTEGER, ap SMALLINT, inst SMALLINT, ea SMALLINT, lo DOUBLE, hi DOUBLE, col VARCHAR)');
  const am = await con.createAppender('gm');
  for (const x of members) {
    am.appendInteger(x.gid); am.appendInteger(x.pos); for (const v of [x.ap, x.inst, x.ea]) am.appendSmallInt(v);
    for (const v of [x.lo, x.hi]) (v == null ? am.appendNull() : am.appendDouble(v)); am.appendVarchar(x.col); am.endRow();
  }
  am.closeSync();
  await con.run(`COPY (SELECT g.gid, g.kks, g.sig, g.text, g.file, m.pos, m.ap, m.inst, m.ea, m.lo, m.hi, m.col FROM g LEFT JOIN gm m USING (gid) ORDER BY g.gid, m.pos)
    TO ${lit(path.join(dir2, '_groups.parquet'))} (FORMAT parquet)`);
}
console.log(`${groups.length} signal groups with ${members.length} members -> ${dir2}`);

// A summary of the extract for the data range page: header, tables with their row counts, functional areas.
const head = read('bpr_kopfdaten.dat')[0] || read('bpr_kopfdaten')[0] || [];
const tables = fs.readdirSync(dir).filter((f) => /\.(dat|unl)$/i.test(f)).sort().map((f) => ({ file: f, rows: read(f).length }));
const summary = { imported: new Date().toISOString(), folder: path.basename(path.resolve(dir)),
  header: head.map((x) => String(x).trim()).filter(Boolean), tables,
  areas: [...area.entries()].sort((a, b) => a[0] - b[0]).map(([fb, name]) => ({ fb, name })),
  names: rows.size, withDescription: [...rows.values()].filter((r) => r.descr).length, blocks: blocks.size,
  cabinets: new Set([...blocks.values()].map((b) => b.cab).filter(Boolean)).size, blockTypes: typeName.size, connectors: conns.size,
  groups: groups.length, groupMembers: members.length };
fs.writeFileSync(path.join(dir2, '_extract.json'), JSON.stringify(summary, null, 1));
console.log(`extract summary -> ${path.join(dir2, '_extract.json')}`);
