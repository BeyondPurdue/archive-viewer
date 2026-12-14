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
// Binary signals: [designation, signal, description, text for state 1, mean seconds between changes (0 = only at the trip)]
const binaries = [
  ['00BAC01 GS001', 'XB01', 'Generator circuit breaker', 'closed', 0],
  ['00BAC01 GS001', 'XB02', 'Generator circuit breaker', 'open', 0],
  ['10LAC10 AP001', 'XB01', 'Boiler 1 feedwater pump', 'running', 0],
  ['20LAC10 AP001', 'XB01', 'Boiler 2 feedwater pump', 'running', 0],
  ['10HAH50 CP001', 'XH01', 'Boiler 1 outlet steam pressure', '>max', 0],
  ['00MKA01 EU001', 'XB01', 'Turbine trip', 'tripped', 0],
  ['10HNC10 AN001', 'XB01', 'Boiler 1 induced draught fan', 'running', 0],
  ['00PAC10 AP001', 'XB01', 'Cooling water pump 1', 'running', 7200],
  ['00PAC10 AP002', 'XB01', 'Cooling water pump 2', 'running', 7200],
  ['10HHA10 AA101', 'XB01', 'Boiler 1 burner valve', 'open', 1800],
  ['20HHA10 AA101', 'XB01', 'Boiler 2 burner valve', 'open', 1800],
  ['00UMA10 CL001', 'XH01', 'Sump level', 'high', 3600],
];
// Event class of each binary signal (bit mask, first key field): 1 signal change, 2 alarm, 4 warning.
const binClass = [1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 4];
const key = (i) => i < signals.length ? [1, 1 + (i % 3), 100 + i, 0, 10 + i, 1, 29, -1] // k0, fb, ap, 0, inst, ea, fbtype, sigtype
  : [binClass[i - signals.length], 1, 120 + (i - signals.length), 0, 40 + (i - signals.length), 1, 401, -3];
const B = (j) => signals.length + j; // index of binary signal j
// One invented plant trip on day 10 at 14:23:17: the order of events (milliseconds apart) is what the event list shows.
const tripAt = Date.UTC(2024, 0, 15 + 9, 14, 23, 17) / 1000;
const trip = [[0.000, 5, 1], [0.012, 0, 0], [0.019, 1, 1], [0.250, 4, 1], [1.104, 2, 0], [1.131, 3, 0], [2.870, 6, 0],
  [61.5, 4, 0], [2405.3, 5, 0], [2711.0, 6, 1], [2950.2, 2, 1], [2988.7, 3, 1], [3400.4, 1, 0], [3400.416, 0, 1]];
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
      if (i <= 6 && t > tripAt && t < tripAt + 3400) v = i === 5 || i === 6 ? (rnd() - 0.5) * 0.2 : v * 0.6; // load lost after the trip
      if (t < we) recs.push([t, Math.fround(v)]);
    }
    return recs.reverse().map((r) => [i, ...r]); // newest first; the carried-in value ends the block
  });
  // binary state changes of this day: [index, time, state]
  const changes = [];
  binaries.forEach((bs, j) => { if (!bs[4]) return; let t = ws, st = j % 2; while ((t += bs[4] * (0.3 + 1.4 * rnd())) < we) changes.push([B(j), t, st = 1 - st]); });
  for (const [dt, j, st] of trip) if (tripAt + dt >= ws && tripAt + dt < we) changes.push([B(j), tripAt + dt, st]);
  changes.sort((a, b) => a[1] - b[1]);
  // state carried into the window: normal running state, or the state left by the trip
  const initial = binaries.map((bs, j) => { let st = [1, 0, 1, 1, 0, 0, 1].at(j) ?? (j % 2);
    for (const [dt, k, s2] of trip) if (k === j && tripAt + dt < ws) st = s2; return [B(j), ws - 86400 * 2, st]; });
  const bin2 = [...initial, ...changes];
  const n1 = signals.length + binaries.length, rows = [...blocks.flat(), ...bin2], n2 = rows.length, n3 = changes.length;
  const o2 = 80 + n1 * 24, o3 = o2 + n2 * 44, size = o3 + n3 * 44;
  const b = Buffer.alloc(size);
  b.write('PDA_003', 0, 'latin1');
  [80, 24, n1, o2, 44, n2, o3, 44, n3, 8, ws, 0, we, 0].forEach((v, i) => b.writeUInt32LE(v >>> 0, 24 + 4 * i));
  [...signals, ...binaries].forEach((_, i) => { const k = key(i); [i, 0, ...k.slice(0, 8), 0, 0].slice(0, 12).forEach((v, j) => b.writeInt16LE(v, 80 + i * 24 + j * 2)); });
  const put = (o, [i, t, v]) => {
    key(i).forEach((x, j) => b.writeInt16LE(x, o + j * 2));
    // cause: 0x0001 value change; 0x8000 for the binary state carried into the window (state at archive start)
    b.writeUInt32LE(i < signals.length ? 0x08040001 : t < ws ? 0x08108000 : 0x08100001, o + 16); b.writeUInt32LE(Math.floor(t), o + 20);
    b.writeUInt32LE(Math.round((t % 1) * 1e3) * 1e6, o + 24);
    if (i < signals.length) b.writeDoubleLE(v, o + 32); else b[o + 30] = v; // binary: state in flags bit 8
  };
  rows.forEach((r, k) => put(o2 + k * 44, r));
  changes.forEach((r, k) => put(o3 + k * 44, r));
  const dir = path.join(disk, `TAV${d}`); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'L_PROZ'), b);
}
const bdm = path.join(out, 'bdm'); fs.mkdirSync(bdm, { recursive: true });
fs.writeFileSync(path.join(bdm, 'bpr_signal.dat'), [...signals.map((s, i) => {
  const k = key(i); return [...k, 0, 'v', s[0], s[1], '', s[2], s[3], s[4], `[${s[4]}]`, '', ...Array(8).fill(0), '2024-01-01 00:00', ''].join('|');
}), ...binaries.map((s, j) => {
  const k = key(B(j)); return [...k, 0, 'v', s[0], s[1], '', s[2], '', s[3], `[${s[3]}]`, '', ...Array(8).fill(0), '2024-01-01 00:00', ''].join('|');
})].join('\n') + '\n', 'latin1');
// two signal groups (trend or log groups of the extract): boiler 1 analog signals and the generator breaker
const all = [...signals.map((s, i) => [s, i]), ...binaries.map((s, j) => [s, B(j)])];
const grp = [[901, '10HAH00 YP001', 'YQ01', 'Boiler 1 overview', all.filter(([s]) => /^10(HAH|LAB)/.test(s[0]) && signals.includes(s))],
  [902, '00BAC00 YP001', 'YQ01', 'Generator breaker log', all.filter(([s]) => s[0].startsWith('00BAC01'))]];
fs.writeFileSync(path.join(bdm, 'bpr_gruppen.dat'), grp.map(([gid, kks, sig, text]) => [kks, sig, text, gid].join('|')).join('\n') + '\n', 'latin1');
fs.writeFileSync(path.join(bdm, 'bpr_gru_sig.dat'), grp.flatMap(([gid, , , , ms]) => ms.map(([, i], n) => { const k = key(i); return [gid, 0, n + 1, k[2], k[4], k[5]].join('|'); })).join('\n') + '\n', 'latin1');
console.log(`demo: ${days} archive file(s) in ${disk}, ${signals.length} analog and ${binaries.length} binary signals, signal database extract in ${bdm}`);
