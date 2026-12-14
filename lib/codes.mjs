// Meaning of the coded fields of a process archive record (44 bytes, little-endian, 4-byte alignment):
//   0-15  signal identifier: event class (bit mask), functional area, automation processor (negative: computed by the
//         operating level), sub-component (always 0), instance, input/output number, block type, data type
//   16-17 event cause (bit mask)       18-19 alignment padding (leftover bytes, no meaning)
//   20-27 time: seconds since 1970 UTC, nanoseconds
//   28-43 value, by data type: quality code (16 bits) at 28, then
//         analog (-1): 64-bit float at 32; binary (-3): state word at 30 (bit 0 = state), acknowledgement word at 32;
//         value over a time range (-12): 64-bit float at 32, range in seconds at 40;
//         operator command (-8): command identifier at 28, error at 30, command code at 32.
// The tables below follow the system's own definitions of these codes; letters are the ones the operator screens show.

export const EVENT_CLASS = [
  [0x0001, 'S', 'signal change'], [0x0002, 'A', 'alarm'], [0x0004, 'W', 'warning'], [0x0008, 'T', 'tolerance'],
  [0x0010, 'B', 'operator request'], [0x0020, 'L', 'local fault'], [0x0040, 'F', 'function fault'],
  [0x0080, 'M', 'maintenance'], [0x0100, 'I', 'indirect device fault'], [0x0200, 'P', 'operator action'],
  [0x0400, 'SM', 'group message'], [0x0800, 'Z', 'state message'], [0x1000, 'ST', 'STAD event'],
  [0x2000, 'V', 'compressed value'], [0x4000, 'Ü', 'I&C fault'], [0x8000, 'G', 'device fault'],
];
export const CAUSE = [
  [0x0001, 'value change'], [0x0002, 'pulse'], [0x0004, 'quality change'], [0x0008, 'acknowledgement change'],
  [0x0010, 'source created'], [0x0020, 'source deleted'], [0x0040, 'operator request'], [0x0080, 'message deleted'],
  [0x0100, 'group message from several sources'], [0x0200, 'event class change'], [0x8000, 'state at archive start'],
];
export const QUALITY = [
  [0x0001, 'out of range'], [0x0002, 'default value'], [0x0004, 'uncalibrated'], [0x0008, 'manually entered'],
  [0x0010, 'simulated'], [0x0020, 'no data'], [0x0040, 'hardware error'], [0x0080, 'undefined error'],
  [0x0100, 'unknown address'], [0x0200, 'interpolated'], [0x0400, 'disabled'], [0x0800, 'inhibited'],
];
export const DATA_TYPE = { 0: 'none', '-1': 'analog', '-2': 'counter', '-3': 'binary', '-5': 'operated analog',
  '-6': 'operated counter', '-7': 'operated binary', '-8': 'operator command', '-12': 'analog over time range' };

const bits = (table, v, pick) => { const out = []; let rest = v >>> 0;
  for (const row of table) if (rest & row[0]) { out.push(pick(row)); rest &= ~row[0]; }
  if (rest) out.push(`0x${rest.toString(16)}`); return out; };
export const classLetters = (et) => bits(EVENT_CLASS, et & 0xffff, (r) => r[1]).join(' ');
export const classText = (et) => bits(EVENT_CLASS, et & 0xffff, (r) => r[2]).join(', ');
export const causeText = (c) => bits(CAUSE, c & 0xffff, (r) => r[1]).join(', ') || 'none';
export const qualityText = (qc) => (qc ? bits(QUALITY, qc, (r) => r[1]).join(', ') : 'good');

// Display groups, as on the operator screens and the tablet tool: alarms, warnings, tolerance, faults, operator actions,
// plain signal changes. An event belongs to the first group whose bits it carries.
export const GROUPS = ['A', 'W', 'T', 'F', 'P', 'S'];
export const GROUP_TEXT = { A: 'alarm', W: 'warning', T: 'tolerance', F: 'fault (L, F, I, Ü, G)', P: 'operator action', S: 'signal change and other' };
const GROUP_BITS = [['A', 0x2], ['W', 0x4], ['T', 0x8], ['F', 0x20 | 0x40 | 0x100 | 0x4000 | 0x8000], ['P', 0x200]];
export const classGroup = (et) => (GROUP_BITS.find(([, m]) => (et & m) !== 0) || ['S'])[0];
export const GROUP_SQL = `CASE ${GROUP_BITS.map(([g, m]) => `WHEN (e.et & ${m}) <> 0 THEN '${g}'`).join(' ')} ELSE 'S' END`;
