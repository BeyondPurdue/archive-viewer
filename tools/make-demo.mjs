#!/usr/bin/env node
// Writes a synthetic archive disk (PDA_003 l_proz files) and a synthetic signal database extract.
// No plant data: signal names, values and times are generated. For tests and demos.
// usage: node tools/make-demo.mjs <outdir> [--days N]
import fs from 'node:fs';
import path from 'node:path';

const out = process.argv[2] || 'demo';
const days = Number(process.argv[process.argv.indexOf('--days') + 1]) || 3;
let seed = 42; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const signals = [
  ['10HAH50 CP001', 'XQ01', 'Boiler 1 outlet steam pressure', 'bar', '0..100', 40, 1.5, 60],
  ['10HAH50 CT001', 'XQ01', 'Boiler 1 outlet steam temperature', '°C', '0..600', 400, 6, 90],
  ['10LAB10 CF001', 'XQ01', 'Boiler 1 feedwater flow', 'kg/s', '0..10', 7, 0.8, 30],
  ['20HAH50 CP001', 'XQ01', 'Boiler 2 outlet steam pressure', 'bar', '0..100', 39, 1.8, 60],
  ['20HAH50 CT001', 'XQ01', 'Boiler 2 outlet steam temperature', '°C', '0..600', 395, 7, 90],
  ['00MKA01 CE001', 'XQ01', 'Generator active power', 'MW', '0..30', 18, 3, 20],
  ['00MKA01 CE002', 'XQ01', 'Generator reactive power', 'Mvar', '-10..10', 2, 1.5, 20],
  ['10HNA10 CQ001', 'XQ01', 'Flue gas O2 boiler 1', '%', '0..21', 7, 1, 15],
  ['20HNA10 CQ001', 'XQ01', 'Flue gas O2 boiler 2', '%', '0..21', 7.5, 1.1, 15],
  ['00PAB10 CT001', 'XQ01', 'Cooling water inlet temperature', '°C', '0..50', 24, 3, 600],
];
const key = (i) => [1, 1 + (i % 3), 100 + i, 0, 10 + i, 1, 29, -1]; // k0, fb, ap, 0, inst, ea, fbtype, sigtype
const disk = path.join(out, 'disk', '001');
const start = Date.UTC(2024, 0, 15) / 1000;

for (let d = 0; d < days; d++) {
  const ws = start + d * 86400, we = ws + 86399;
  const blocks = signals.map((s, i) => {
    const [, , , , , base, amp, period] = s, recs = [];
    let t = ws, v = base;
    recs.push([ws - 3600, base]); // last value before the window
    while (t < we) {
      t += period * (0.5 + rnd());
      const daily = Math.sin(((t % 86400) / 86400) * 2 * Math.PI) * amp;
      v = base + daily + (rnd() - 0.5) * amp * 0.3;
      if (t < we) recs.push([t, Math.fround(v)]);
    }
    return recs.reverse().map((r) => [i, ...r]); // newest first; the carried-in value ends the block
  });
  const n1 = signals.length, rows = blocks.flat(), n2 = rows.length, n3 = 0;
  const o2 = 80 + n1 * 24, size = o2 + n2 * 44;
  const b = Buffer.alloc(size);
  b.write('PDA_003', 0, 'latin1');
  [80, 24, n1, o2, 44, n2, size, 44, n3, 8, ws, 0, we, 0].forEach((v, i) => b.writeUInt32LE(v >>> 0, 24 + 4 * i));
  signals.forEach((_, i) => { const k = key(i); [i, 0, ...k.slice(0, 8), 0, 0].slice(0, 12).forEach((v, j) => b.writeInt16LE(v, 80 + i * 24 + j * 2)); });
  rows.forEach(([i, t, v], r) => {
    const o = o2 + r * 44; key(i).forEach((x, j) => b.writeInt16LE(x, o + j * 2));
    b.writeUInt32LE(0x08040001, o + 16); b.writeUInt32LE(Math.floor(t), o + 20);
    b.writeUInt32LE(Math.round((t % 1) * 1e3) * 1e6, o + 24); b.writeDoubleLE(v, o + 32);
  });
  const dir = path.join(disk, `TAV${d}`); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'L_PROZ'), b);
}
const bdm = path.join(out, 'bdm'); fs.mkdirSync(bdm, { recursive: true });
fs.writeFileSync(path.join(bdm, 'bpr_signal.dat'), signals.map((s, i) => {
  const k = key(i); return [...k, 0, 'v', s[0], s[1], '', s[2], s[3], s[4], `[${s[4]}]`, '', ...Array(8).fill(0), '2024-01-01 00:00', ''].join('|');
}).join('\n') + '\n', 'latin1');
console.log(`demo: ${days} archive file(s) in ${disk}, ${signals.length} signals, signal database extract in ${bdm}`);
