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
// Where a signal sits: functional area name (bpr_fktbereich) and the block's cabinet and slot (bpr_instanz).
const area = new Map(read('bpr_fktbereich.dat').map((f) => [parseInt(f[0], 10), (f[1] || '').trim()]));
const place = new Map(read('bpr_instanz.dat').map((f) => [`${parseInt(f[0], 10)}.${parseInt(f[3], 10)}`, [(f[9] || '').trim(), (f[10] || '').trim()]]));
const db = await DuckDBInstance.create(':memory:'); const con = await db.connect();
await con.run(`CREATE TABLE t (fb SMALLINT, ap SMALLINT, inst SMALLINT, ea SMALLINT, k0 SMALLINT, fbtype SMALLINT, sigtype SMALLINT,
  kks VARCHAR, sig VARCHAR, descr VARCHAR, unit VARCHAR, range VARCHAR, src VARCHAR, area VARCHAR, cabinet VARCHAR, slot VARCHAR)`);
const app = await con.createAppender('t');
for (const r of rows.values()) {
  const [k0, fb, ap, , inst, ea, fbtype, sigtype] = r.k;
  for (const v of [fb, ap, inst, ea, k0, fbtype, sigtype]) app.appendSmallInt(v);
  const [cab, slot] = place.get(`${fb}.${inst}`) || ['', ''];
  for (const v of [r.kks, r.sig, r.descr, r.unit, r.range, r.src, area.get(fb) || '', cab, slot]) app.appendVarchar(v);
  app.endRow();
}
app.closeSync();
fs.mkdirSync(path.dirname(out), { recursive: true });
await con.run(`COPY t TO '${out.replace(/'/g, "''")}' (FORMAT parquet)`);
console.log(`${rows.size} tag names (${rows.size - extra} from bpr_signal, ${extra} more from bpr_kennz) -> ${out}`);
