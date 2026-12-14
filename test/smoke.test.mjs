// End-to-end check on synthetic data: generate, decode, import names, serve, query.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'av-'));
const node = (...a) => execFileSync(process.execPath, a, { cwd: root, encoding: 'utf8' });

test('demo archive decodes, gets names and is served', async () => {
  node('tools/make-demo.mjs', tmp, '--days', '10');
  const dec = node('bin/decode.mjs', path.join(tmp, 'disk'), '--out', path.join(tmp, 'data'), '--plant', 'demo');
  assert.match(dec, /10 ok, 0 failed/);
  assert.match(node('bin/decode.mjs', path.join(tmp, 'disk'), '--out', path.join(tmp, 'data'), '--plant', 'demo'), /0 ok, 0 failed, 10 already imported/);
  node('bin/bdm.mjs', path.join(tmp, 'bdm'), '--out', path.join(tmp, 'data', 'demo', '_tags.parquet'));
  const port = 18000 + Math.floor(Math.random() * 1000);
  const srv = spawn(process.execPath, ['server/server.mjs'], { cwd: root, env: { ...process.env, DATA_DIR: path.join(tmp, 'data'), PORT: String(port), TZ: 'Asia/Dubai' } }); // a computer not on UTC
  try {
    await new Promise((ok, bad) => { const to = setTimeout(bad, 30000); srv.stdout.on('data', (d) => /viewer on/.test(d) && (clearTimeout(to), ok())); srv.on('exit', bad); });
    const get = async (u) => (await fetch(`http://127.0.0.1:${port}${u}`)).json();
    await get('/api/soe?limit=1'); // waits until the event table is built
    const info = await get('/api/info');
    assert.equal(info.files, 10); assert.equal(info.tags, 22); assert.equal(info.named, 22); assert.ok(info.events > 1000);
    const t = await get('/api/tags?q=steam%20pressure');
    assert.equal(t.total, 3); // two pressures and the binary high-pressure alarm
    const an = t.rows.find((r) => r[6] === -1); assert.equal(an[10].endsWith('CP001'), true);
    // 0.5.0: signal groups of the extract, search by group name, sorting and statistics
    const gr = await get('/api/groups?q=boiler');
    assert.equal(gr.rows.length, 1); assert.equal(gr.rows[0][0], 901); assert.ok(gr.rows[0][5] >= 3);
    const gm = await get('/api/tags?group=902');
    assert.equal(gm.total, 2); assert.ok(gm.rows.every((r) => r[10].startsWith('00BAC01')));
    assert.equal((await get('/api/tags?q=generator%20breaker%20log')).total, 2); // found through the group name
    for (const sort of ['busy', 'kks', 'key', 'ap', 'cabinet', 'descr']) assert.equal((await get(`/api/tags?sort=${sort}`)).total, 22);
    const desc = await get('/api/soe?sort=kks&dir=desc&limit=50');
    assert.ok(desc.rows.every((r, i) => !i || (desc.rows[i - 1][3] || '') >= (r[3] || '')));
    const sall = await get('/api/soe/stats?by=signal');
    assert.equal(sall.total, (await get('/api/soe?limit=1')).total);
    assert.equal(sall.rows.reduce((x, r) => x + r[3], 0), sall.total); // every change counted once
    assert.ok(sall.rows.every((r, i) => !i || sall.rows[i - 1][3] >= r[3]));
    for (const by of ['area', 'ap', 'cabinet', 'block', 'cls']) assert.equal((await get(`/api/soe/stats?by=${by}`)).rows.reduce((x, r) => x + r[3], 0), sall.total);
    const sg = await get('/api/soe/stats?by=group');
    assert.ok(sg.rows.some((r) => r[0] === '902'));
    assert.equal((await get('/api/soe/stats?by=signal&group=902')).rows.length, sg.rows.find((r) => r[0] === '902')[5]);
    const [fb, ap, inst, ea] = an;
    const s = await get(`/api/series?tag=${fb}.${ap}.${inst}.${ea}&px=4000&from=${info.from}&to=${info.from + 2 * 86400e3}`); // before the trip
    assert.ok(s.n > 1000); assert.ok(s.v.every((v) => v > 30 && v < 50));
    const r = await get(`/api/raw?tag=${fb}.${ap}.${inst}.${ea}&limit=5`);
    assert.equal(r.rows.length, 5);
    // binary events: the invented trip on day 10 comes out first among the busiest minutes, in millisecond order
    const b = await get('/api/soe/bursts');
    assert.equal(b.rows[0][2], 7);
    const e = await get(`/api/soe?from=${b.rows[0][0]}&to=${b.rows[0][0] + 60000}`);
    assert.deepEqual(e.rows.map((x) => x[3] + ' ' + x[4] + ' ' + x[7]), ['00MKA01 EU001 XB01 1', '00BAC01 GS001 XB01 0', '00BAC01 GS001 XB02 1',
      '10HAH50 CP001 XH01 1', '10LAC10 AP001 XB01 0', '20LAC10 AP001 XB01 0', '10HNC10 AN001 XB01 0']);
    assert.equal(e.rows[1][1], e.rows[0][1].slice(0, 20) + '012');
    assert.equal(e.rows[0][6], 'tripped');
    // event class, cause and quality decoded from the record: the turbine trip is an alarm, a value change, good quality
    assert.deepEqual(e.rows[0].slice(8, 11), ['A', 'value change', 'good']);
    const al = await get(`/api/soe?from=${b.rows[0][0]}&to=${b.rows[0][0] + 60000}&cls=2`);
    assert.deepEqual(al.rows.map((x) => x[3]), ['00MKA01 EU001', '10HAH50 CP001']);
    // snapshot records of the state carried into a file carry the cause "state at archive start" and are not listed
    assert.equal((await get('/api/soe?limit=5000')).rows.filter((x) => x[9] === 'state at archive start').length, 0);
    // SOE Explorer: class histogram, timeline grouped by class, signal card with its place in the system
    const ch = await get(`/api/soe/classhist?px=30&cls=0`);
    assert.equal(ch.t.length, ch.A.length);
    assert.equal(ch.A.reduce((x, y) => x + y, 0), (await get('/api/soe?cls=2&limit=1')).total);
    const tl = await get(`/api/soe/timeline?from=${b.rows[0][0]}&to=${b.rows[0][0] + 60000}&cls=2`);
    assert.deepEqual(tl.rows.map((x) => x.grp), ['A', 'A']);
    const card = await get(`/api/tag?tag=${e.rows[0][2]}`);
    assert.equal(card.grp, 'A'); assert.equal(card.dataType, 'binary');
    // a binary chart holds the state over the whole window and plots only 0 or 1
    const bs = await get(`/api/series?tag=${e.rows[0][2]}`);
    assert.ok(bs.v.every((v) => v === 0 || v === 1)); assert.equal(bs.t.at(-1), info.to);
    // times do not move with the computer's time zone: list text is UTC and the timeline holds only changes inside its window
    assert.equal(e.rows[0][1].slice(0, 19), new Date(Number(e.rows[0][0]) / 1000).toISOString().slice(0, 19).replace('T', ' '));
    const w0 = b.rows[0][0] - 30 * 60000, w1 = b.rows[0][0] + 30 * 60000;
    const tw = await get(`/api/soe/timeline?from=${w0}&to=${w1}&cls=0`);
    assert.ok(tw.rows.length > 0 && tw.rows.every((x) => x.ch.every(([us]) => us >= w0 * 1000 && us <= w1 * 1000)));
    // 0.6.0: paging, navigator tree, own groups, reports and the data range
    const p1 = await get('/api/tags?limit=10'), p2 = await get('/api/tags?limit=10&offset=20');
    assert.equal(p1.total, 22); assert.equal(p2.offset, 20); assert.equal(p2.rows.length, 2);
    const tu = await get('/api/tree?by=kks');
    assert.equal(tu.level, 'unit'); assert.equal(tu.rows.reduce((x, r) => x + r.n, 0), 22);
    const tp = await get('/api/tree?by=place');
    assert.equal(tp.rows.reduce((x, r) => x + r.n, 0), 22);
    let tr = tu, pth = [];
    while (tr.level !== 'signals') { pth = [...pth, tr.rows[0].key]; tr = await get(`/api/tree?by=kks&path=${encodeURIComponent(JSON.stringify(pth))}`); }
    assert.ok(tr.rows.length >= 1);
    const pj = (u, body) => fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', headers: { 'x-av': '1' }, body: JSON.stringify(body) });
    const mine = an.slice(0, 4).join('.'), other = t.rows[1].slice(0, 4).join('.');
    const g = await (await pj('/api/mygroups', { name: 'My pressures', text: 'test', members: [mine, other] })).json();
    assert.equal(g.id, 'u1');
    assert.equal((await get('/api/tags?group=u1')).total, 2);
    const gl = await get('/api/groups');
    assert.equal(gl.mine, 1); assert.equal(gl.rows[0][0], 'u1');
    const rp = await get(`/api/report?tags=${mine},${other}&stats=avg,max&from=${info.from}&to=${info.from + 86400e3}&step=3600000`);
    assert.equal(rp.t.length, 24); assert.equal(rp.cols.length, 2);
    assert.ok(rp.cols[0].v.every((v) => v == null || (v > 30 && v < 50))); assert.ok(rp.cols[0].total > 30 && rp.cols[0].total < 50);
    assert.equal((await (await pj('/api/myreports', { name: 'Daily', tags: [{ id: mine, stat: 'avg' }], step: 86400000 })).json()).id, 'u1');
    const cv = await get('/api/coverage');
    assert.equal(cv.files.length, 10); assert.equal(cv.gaps.length, 0); assert.equal(cv.ownGroups, 1); assert.equal(cv.ownReports, 1);
    assert.equal(cv.names.reduce((x, r) => x + r.n, 0), 22); assert.ok(cv.extract && cv.extract.names >= 22);
    assert.equal(cv.days.reduce((x, d) => x + d.n, 0) + cv.carried.values, info.rows);
    await pj('/api/mygroups/delete?id=u1', {}); await pj('/api/myreports/delete?id=u1', {});
    assert.equal((await get('/api/mygroups')).rows.length, 0); assert.equal((await get('/api/myreports')).rows.length, 0);
    // import in the browser: refused without the page's header, then a second plant decoded with names and opened
    const post = (u, body, h = { 'x-av': '1' }) => fetch(`http://127.0.0.1:${port}${u}`, { method: 'POST', headers: h, body: JSON.stringify(body) });
    assert.equal((await post('/api/import', { src: path.join(tmp, 'disk'), plant: 'x' }, {})).status, 403);
    assert.equal((await post('/api/import', { src: path.join(tmp, 'nothing'), plant: 'x' })).status, 400);
    const st = await (await post('/api/import', { src: path.join(tmp, 'disk'), plant: 'second', names: path.join(tmp, 'bdm') })).json();
    assert.equal(st.state, 'running'); assert.equal(st.total, 10);
    let j; for (let i = 0; i < 240; i++) { j = await get('/api/import'); if (j.state !== 'running') break; await new Promise((ok) => setTimeout(ok, 250)); }
    assert.equal(j.state, 'done', j.lines.join('\n')); assert.equal(j.done, 10);
    // 0.6.1: the same archive is never imported twice, also from a copy under another folder name
    fs.cpSync(path.join(tmp, 'disk'), path.join(tmp, 'copy', 'other-name'), { recursive: true });
    for (const src of [path.join(tmp, 'disk'), path.join(tmp, 'copy')]) {
      assert.equal((await (await post('/api/import', { src, plant: 'second' })).json()).state, 'running');
      for (let i = 0; i < 240; i++) { j = await get('/api/import'); if (j.state !== 'running') break; await new Promise((ok) => setTimeout(ok, 250)); }
      assert.equal(j.state, 'done', j.lines.join('\n')); assert.equal(j.skipped, 10); assert.equal(j.done, 10);
    }
    assert.equal((await get('/api/info')).files, 10);
    assert.equal((await get('/api/coverage')).overlaps.length, 0);
    const pl = await get('/api/plants');
    assert.deepEqual(pl.plants.map((x) => x.name).sort(), ['demo', 'second']); assert.ok(pl.plants.find((x) => x.name === 'second').current);
    const i2 = await get('/api/info'); assert.equal(i2.plant, 'second'); assert.equal(i2.named, 22);
    assert.equal((await (await post('/api/plant?name=demo')).json()).plant, 'demo');
    assert.equal((await get('/api/info')).plant, 'demo');
  } finally { srv.kill(); fs.rmSync(tmp, { recursive: true, force: true }); }
});
