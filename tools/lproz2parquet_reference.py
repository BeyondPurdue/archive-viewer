#!/usr/bin/env python3
"""Decode a legacy DCS process archive file (l_proz, header PDA_003) to Parquet.

Read-only on the source. Field layout from the Beyond Purdue format notes.
Unknown fields are kept raw.

usage: lproz2parquet.py <l_proz> <out.parquet> [--source-id NAME]
"""
import sys, argparse, hashlib, numpy as np, pyarrow as pa, pyarrow.parquet as pq

DECODER_VERSION = "0.1.0-lab"
REC = np.dtype([('k', '<i2', 8), ('cause', '<u4'), ('sec', '<u4'), ('ns', '<u4'),
                ('q', 'u1'), ('fl', 'u1', 3), ('val', '<f8'), ('tail', '<u4')])

def decode(path):
    raw = np.fromfile(path, dtype='u1')
    if bytes(raw[:7]) != b'PDA_003':
        raise ValueError('not a PDA_003 l_proz file')
    h = raw[24:80].view('<u4')
    o1, l1, n1, o2, l2, n2, o3, l3, n3 = map(int, h[:9])
    if l2 != REC.itemsize or l3 != REC.itemsize or o3 + n3 * l3 != raw.size:
        raise ValueError('header does not match file size or record length')
    cat = raw[o1:o1 + n1 * l1].view('<i2').reshape(-1, 12)
    parts = []
    for part, (o, n) in ((2, (o2, n2)), (3, (o3, n3))):
        r = raw[o:o + n * REC.itemsize].view(REC)
        parts.append((part, r))
    sha = hashlib.sha256(raw.tobytes()).hexdigest()
    return h, cat, parts, sha

def to_table(parts, source_id):
    cols = {k: [] for k in ('ts', 'fb', 'ap', 'inst', 'ea', 'k0', 'fbtype', 'sigtype',
                            'cause', 'q', 'fl', 'val', 'tail', 'part')}
    for part, r in parts:
        cols['ts'].append(r['sec'].astype('int64') * 1_000_000 + r['ns'] // 1000)
        for name, i in (('k0', 0), ('fb', 1), ('ap', 2), ('inst', 4), ('ea', 5), ('fbtype', 6), ('sigtype', 7)):
            cols[name].append(r['k'][:, i])
        cols['cause'].append(r['cause']); cols['q'].append(r['q']); cols['val'].append(r['val'])
        cols['tail'].append(r['tail'])
        fl = r['fl'].astype('u4'); cols['fl'].append(fl[:, 0] | (fl[:, 1] << 8) | (fl[:, 2] << 16))
        cols['part'].append(np.full(len(r), part, 'u1'))
    arr = {k: np.concatenate(v) for k, v in cols.items()}
    order = np.lexsort((arr['ts'], arr['ea'], arr['inst'], arr['ap'], arr['fb']))
    t = {k: (pa.array(v[order], pa.timestamp('us', tz='UTC')) if k == 'ts' else pa.array(v[order]))
         for k, v in arr.items()}
    t['source'] = pa.array([source_id] * len(order)).dictionary_encode()
    return pa.table(t)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('src'); ap.add_argument('out')
    ap.add_argument('--source-id', default=None); a = ap.parse_args()
    h, cat, parts, sha = decode(a.src)
    tbl = to_table(parts, a.source_id or a.src)
    meta = {b'decoder': DECODER_VERSION.encode(), b'source_sha256': sha.encode(),
            b'window_start_unix': str(int(h[10])).encode(), b'window_end_unix': str(int(h[12])).encode(),
            b'catalogue_records': str(len(cat)).encode()}
    tbl = tbl.replace_schema_metadata(meta)
    pq.write_table(tbl, a.out, compression='zstd', row_group_size=100_000)
    print(f'{a.src}: {tbl.num_rows} rows, {len(cat)} catalogue records, sha256 {sha[:16]}')

if __name__ == '__main__':
    main()
