// Decoder for process archive files (L_PROZ / l_proz, header PDA_003). Read-only.
// Layout per the l_proz_V5 grammar plus the time fields identified 2026-12-13.
// Binary signals (signal type -3): the state is bit 0 of record byte 30 (flags bit 8); the 8 value bytes are not
// used for them and hold leftover data, so val is set to the state 0 or 1. Part 3 holds the binary state changes
// (the event stream); part 2 holds all values including the last known state carried into the file window.
// Field meanings (event class k0, cause, quality code, padding) are described in lib/codes.mjs. The raw columns are kept
// unchanged: cause = bytes 16-19 (only the low 16 bits are the cause), quality code = q | (fl & 0xff) << 8.
import fs from 'node:fs';
import crypto from 'node:crypto';

export const DECODER_VERSION = '0.4.0';
export const REC = 44;

export function readLproz(path) {
  const buf = fs.readFileSync(path);
  if (buf.toString('latin1', 0, 7) !== 'PDA_003') throw new Error(`${path}: not a PDA_003 archive file`);
  const h = (i) => buf.readUInt32LE(24 + 4 * i);
  const [o1, l1, n1, o2, l2, n2, o3, l3, n3] = Array.from({ length: 9 }, (_, i) => h(i));
  if (l2 !== REC || l3 !== REC || o3 + n3 * l3 !== buf.length) throw new Error(`${path}: header does not match file`);
  return {
    buf, sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    catalogue: n1, windowStart: h(10), windowEnd: h(12),
    parts: [{ part: 2, offset: o2, count: n2 }, { part: 3, offset: o3, count: n3 }],
  };
}

// Column arrays for all value records of one file.
export function columns(file) {
  const total = file.parts.reduce((a, p) => a + p.count, 0);
  const c = {
    ts: new Float64Array(total), k0: new Int16Array(total), fb: new Int16Array(total), ap: new Int16Array(total),
    inst: new Int16Array(total), ea: new Int16Array(total), fbtype: new Int16Array(total), sigtype: new Int16Array(total),
    cause: new Uint32Array(total), q: new Uint8Array(total), fl: new Uint32Array(total), val: new Float64Array(total),
    tail: new Uint32Array(total), part: new Uint8Array(total),
  };
  const b = file.buf; let i = 0;
  for (const p of file.parts) {
    for (let r = 0, o = p.offset; r < p.count; r++, o += REC, i++) {
      c.k0[i] = b.readInt16LE(o); c.fb[i] = b.readInt16LE(o + 2); c.ap[i] = b.readInt16LE(o + 4);
      c.inst[i] = b.readInt16LE(o + 8); c.ea[i] = b.readInt16LE(o + 10);
      c.fbtype[i] = b.readInt16LE(o + 12); c.sigtype[i] = b.readInt16LE(o + 14);
      c.cause[i] = b.readUInt32LE(o + 16);
      c.ts[i] = b.readUInt32LE(o + 20) * 1e6 + Math.floor(b.readUInt32LE(o + 24) / 1000); // microseconds
      c.q[i] = b[o + 28]; c.fl[i] = b[o + 29] | (b[o + 30] << 8) | (b[o + 31] << 16);
      c.val[i] = c.sigtype[i] === -3 ? (b[o + 30] & 1) : b.readDoubleLE(o + 32); c.tail[i] = b.readUInt32LE(o + 40); c.part[i] = p.part;
    }
  }
  return { n: total, c };
}
