const $ = (id) => document.getElementById(id);
const fmt = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
const get = async (u) => { const r = await fetch(u); const j = await r.json(); if (!r.ok) throw new Error(j.error); return [j, r.headers.get('x-query-ms')]; };
let info, sel = [], range = null, plots = [];
const MAXSEL = 12;
const names = {};
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const label = (id) => { const n = names[id]; return n && n.kks ? `${n.kks} ${n.sig || ''}` : id; };
const sync = uPlot.sync('tags');
const PAL = ['#1f3a5f', '#e07b24', '#2e7d32', '#b3261e', '#6a4fa3', '#00838f', '#8d6e63', '#c2185b', '#5d7a1f', '#3b6fb6', '#a15c00', '#455a64'];
let mode = 'sig', group = null, groupQ = '', layout = 'sep', dragMode = 'zoom';
let shown = [], shownTotal = 0, treePath = [];
// trend groups of the extract give each member a colour and a scale; the colour names are those of the extract
const GCOL = { 'F-ROT': '#d32f2f', 'F-GELB': '#c9a400', 'F-ORANGE': '#e07b24', 'F-BLAU': '#1e66d0', 'F-DUNKELBLAU': '#1f3a5f', 'F-HELLBLAU': '#4fa3d9',
  'F-HELLGRUEN': '#43a047', 'F-GRUEN': '#2e7d32', 'F-MF_LUFT': '#5b7fa6', 'F-MF_WASSER': '#2e7d32', 'F-MF_WASSER1': '#66a832', 'F-MF_DAMPF': '#b3261e',
  'F-MF_GASE': '#c9a400', 'F-MF_FLUESSIGK': '#8d6e63', 'F-MF_LAUGEN': '#6a4fa3', 'F-MF_SAEUREN': '#e07b24' };
const colourOf = {}, scaleOf = {};
const colour = (tag, i) => colourOf[tag] || PAL[i % PAL.length];
const cur = () => range || [info.from, info.to];

// ---- sidebar: signals (sorted, with group headers) or signal groups of the database extract ----
function tagRow([fb, ap, inst, ea, k0, fbt, st, n, lo, hi, kks, sig, descr, unit, rng, cls, area, cabinet, slot]) {
  const id = `${fb}.${ap}.${inst}.${ea}`; names[id] = { kks, sig, descr, unit, bin: st === -3, range: rng };
  const place = cabinet ? ` · ${esc(cabinet)}${slot ? ` ${esc(slot)}` : ''}` : '';
  const title = kks ? `<b>${esc(kks)} ${esc(sig || '')}</b><span class="d">${esc(descr || '')}</span><span class="a">${id}${place}</span>` : `<b>${id}</b><span class="d">no name in the signal database extract</span><span class="a">${place.slice(3)}</span>`;
  const span = st === -3 ? `binary${cls && cls !== 'S' ? ` · class ${esc(cls)}` : ''}${rng ? ` · 1 = ${esc(rng)}` : ''}` : `${(+lo).toPrecision(4)} … ${(+hi).toPrecision(4)} ${esc(unit || '')}`;
  const rm = mode === 'grp' && group && group.own ? `<button class="alt rmm" data-rmm="${id}" title="Remove from this group">✕</button>` : '';
  return `<div class="tag${sel.includes(id) ? ' sel' : ''}" data-id="${id}"><div>${title}</div><small>${n.toLocaleString()} values<br>${span}${rm}</small></div>`;
}
function withHeaders(rows, sort) {
  let h1 = null, h2 = null, html = '';
  for (const r of rows) {
    const [fb, ap, , , , , , , , , , , , , , , area, cabinet] = r;
    if (sort === 'key') {
      if (fb !== h1) { h1 = fb; h2 = null; html += `<div class="gh1">Area ${fb}${area ? ` · ${esc(area)}` : ''}</div>`; }
      if (ap !== h2) { h2 = ap; html += `<div class="gh2">${ap < 0 ? `operating level ${ap}` : `AP ${ap}`}</div>`; }
    } else if (sort === 'ap') {
      const k = `${fb}.${ap}`; if (k !== h1) { h1 = k; html += `<div class="gh1">${ap < 0 ? `Operating level ${ap}` : `AP ${ap}`} <span>area ${fb}${area ? ` · ${esc(area)}` : ''}</span></div>`; }
    } else if (sort === 'cabinet') {
      const k = cabinet || ''; if (k !== h1) { h1 = k; html += `<div class="gh1">${k ? `Cabinet ${esc(k)}` : 'No cabinet in the extract'}</div>`; }
    }
    html += tagRow(r);
  }
  return html;
}
async function loadTags(more) {
  $('gbar').classList.toggle('hidden', !(mode === 'grp' && group));
  $('sort').classList.toggle('hidden', (mode === 'grp' && !group) || mode === 'nav');
  $('namedl').classList.toggle('hidden', mode === 'grp');
  $('nbar').classList.toggle('hidden', mode !== 'nav');
  if (!more) $('tags').scrollTop = 0;
  if (mode === 'nav') return loadTree();
  if (mode === 'grp' && !group) return loadGroups();
  const sort = $('sort').value;
  const g = mode === 'grp' ? `&group=${group.gid}` : '';
  const off = more ? shown.length : 0;
  const [j] = await get(`/api/tags?q=${encodeURIComponent($('q').value)}&sort=${sort}&named=${$('named').checked && !g ? 1 : 0}${g}&limit=${g ? 1000 : 400}&offset=${off}`);
  shown = more ? [...shown, ...j.rows] : j.rows; shownTotal = j.total;
  if (g) {
    $('gname').innerHTML = `<b>${esc(group.name)}</b> ${esc(group.text || '')}${group.own ? ' <span class="hint">· your group</span>' : ''}`;
    $('gedit').classList.toggle('hidden', !group.own); $('gdel').classList.toggle('hidden', !group.own); $('gcopy').classList.toggle('hidden', !!group.own);
  }
  $('count').textContent = g ? `${j.total.toLocaleString()} signals of this group found in the archive${j.total > shown.length ? `, showing ${shown.length}` : ''}`
    : `${j.total.toLocaleString()} tags match${j.total > shown.length ? `, showing 1 – ${shown.length.toLocaleString()}` : ''}`;
  const rest = j.total - shown.length;
  $('tags').innerHTML = (withHeaders(shown, g ? 'none' : sort) || '<div class="empty">No signal matches.</div>')
    + (rest > 0 ? `<div class="morebar"><button class="alt" id="more">Show the next ${Math.min(rest, 400).toLocaleString()}</button><span class="hint">${rest.toLocaleString()} more. The Navigator shows all signals as a tree.</span></div>` : '');
  if ($('more')) $('more').onclick = () => { const y = $('tags').scrollTop; loadTags(true).then(() => { $('tags').scrollTop = y; }); };
  $('tags').dataset.ids = shown.map((r) => r.slice(0, 4).join('.')).join(',');
}
// ---- navigator: all signals as a tree, by plant designation or by location; the search words narrow it ----
const LEVEL = { kks: ['Unit', 'System', 'Equipment'], place: ['Functional area', 'AP', 'Cabinet', 'Equipment'] };
const PLURAL = { Unit: 'units', System: 'systems', Equipment: 'equipment', 'Functional area': 'functional areas', AP: 'APs', Cabinet: 'cabinets' };
const nodeName = (by, depth, key, area) => {
  if (by === 'place' && depth === 0) return `Area ${key}${area ? ` · ${area}` : ''}`;
  if (by === 'place' && depth === 1) return Number(key) < 0 ? `Operating level ${key}` : `AP ${key}`;
  if (key === '') return by === 'place' && depth === 2 ? 'No cabinet in the extract' : 'No plant designation';
  return key;
};
async function loadTree() {
  const by = $('treeby').value;
  const [j] = await get(`/api/tree?by=${by}&path=${encodeURIComponent(JSON.stringify(treePath))}&q=${encodeURIComponent($('q').value)}&named=${$('named').checked ? 1 : 0}`);
  const crumbs = [`<a data-depth="0">${by === 'kks' ? 'All plant designations' : 'All locations'}</a>`, ...treePath.map((k, i) => `<a data-depth="${i + 1}">${esc(nodeName(by, i, k, ''))}</a>`)];
  $('crumbs').innerHTML = crumbs.join(' › ');
  if (j.level === 'signals') {
    shown = j.rows;
    $('count').textContent = `${j.rows.length.toLocaleString()} signal${j.rows.length === 1 ? '' : 's'}`;
    $('tags').innerHTML = j.rows.map(tagRow).join('') || '<div class="empty">No signal here.</div>';
    $('tags').dataset.ids = j.rows.map((r) => r.slice(0, 4).join('.')).join(',');
    $('nleaf').classList.remove('hidden');
    return;
  }
  $('nleaf').classList.add('hidden');
  const lv = LEVEL[by][treePath.length], nx = LEVEL[by][treePath.length + 1];
  const tot = j.rows.reduce((x, r) => x + r.n, 0);
  $('count').textContent = `${j.rows.length.toLocaleString()} ${j.rows.length === 1 ? lv.toLowerCase() : PLURAL[lv]} · ${tot.toLocaleString()} signals. Click to open.`;
  $('tags').innerHTML = j.rows.map((r) => `<div class="tag node" data-key="${esc(r.key)}"><div><b>${esc(nodeName(by, treePath.length, r.key, r.area))}</b><span class="d">${esc(r.descr || (r.key === '' && by === 'kks' ? 'negative AP numbers' : ''))}</span></div><small>${r.n.toLocaleString()} signal${r.n === 1 ? '' : 's'}${nx ? `<br>${r.sub.toLocaleString()} ${r.sub === 1 ? nx.toLowerCase() : PLURAL[nx]}` : ''}</small></div>`).join('') || '<div class="empty">Nothing matches.</div>';
}
async function loadGroups() {
  const [j] = await get(`/api/groups?q=${encodeURIComponent($('q').value)}`);
  const ext = j.rows.length - (j.mine || 0);
  $('count').textContent = `${j.mine ? `${j.mine} of your own group${j.mine === 1 ? '' : 's'} · ` : ''}${j.total ? `${ext.toLocaleString()} of ${j.total.toLocaleString()} signal groups of the database extract` : 'no groups in the database extract (import it again with 0.5.0 or later to read them)'}`;
  let html = '', head = null;
  for (const [gid, kks, sig, text, n, found, own] of j.rows) {
    const h = own ? 'Your groups' : 'Groups of the database extract';
    if (h !== head) { head = h; html += `<div class="gh1">${h}</div>`; }
    html += `<div class="tag grp" data-gid="${gid}" data-own="${own ? 1 : ''}" data-name="${esc(`${kks || ''} ${sig || ''}`.trim())}" data-text="${esc(text || '')}"><div><b>${esc(kks || '')} ${esc(sig || '')}</b><span class="d">${esc(text || '')}</span></div><small>${found.toLocaleString()} of ${n.toLocaleString()}<br>in archive</small></div>`;
  }
  $('tags').innerHTML = html || '<div class="empty">No group matches.</div>';
}
const setMode = (m, noLoad) => { // noLoad: the caller loads the list itself (no race between two loads)
  if (m === mode) return; mode = m; group = null;
  $('mSig').classList.toggle('on', m === 'sig'); $('mGrp').classList.toggle('on', m === 'grp'); $('mNav').classList.toggle('on', m === 'nav');
  $('q').value = ''; $('q').placeholder = m === 'grp' ? 'Search group name or text' : m === 'nav' ? 'Narrow the tree' : 'Search name, text or address';
  if (!noLoad) loadTags();
};
$('mSig').onclick = () => setMode('sig'); $('mGrp').onclick = () => setMode('grp'); $('mNav').onclick = () => setMode('nav');
$('treeby').onchange = () => { treePath = []; loadTags(); };
$('crumbs').onclick = (e) => { const a = e.target.closest('a[data-depth]'); if (!a) return; treePath = treePath.slice(0, Number(a.dataset.depth)); loadTags(); };
$('nchart').onclick = () => { sel = ($('tags').dataset.ids || '').split(',').filter(Boolean).slice(0, MAXSEL); loadTags(); draw(); };
$('nsave').onclick = () => groupDialog(($('tags').dataset.ids || '').split(',').filter(Boolean), `${treePath.at(-1) || ''}`);
$('gback').onclick = () => { group = null; $('q').value = groupQ; $('q').placeholder = 'Search group name or text'; loadTags(); };
$('gchart').onclick = async () => {
  const ids = ($('tags').dataset.ids || '').split(',').filter(Boolean); sel = ids.slice(0, MAXSEL);
  if (!group.own) { // colours and scales of the trend group, where the extract has them
    const [g] = await get(`/api/group?gid=${group.gid}`);
    for (const m of g.members) { if (GCOL[m.col]) colourOf[m.id] = GCOL[m.col]; if (m.hi > m.lo) scaleOf[m.id] = [m.lo, m.hi]; }
  }
  loadTags(); draw();
};
// ---- your own groups: save a selection, add to a group, rename, remove members, delete, copy a group of the extract ----
const postJ = async (u, body) => { const r = await fetch(u, { method: 'POST', headers: { 'x-av': '1', 'content-type': 'application/json' }, body: JSON.stringify(body || {}) });
  const j = await r.json(); if (!r.ok) throw new Error(j.error); return j; };
async function groupDialog(ids, name, text, edit) {
  if (!ids.length) return alert('Select signals first.');
  const [mine] = await get('/api/mygroups');
  const d = $('gdlg'); d.classList.remove('hidden');
  d.innerHTML = `<b>${edit ? 'Rename your group' : `Save ${ids.length} signal${ids.length === 1 ? '' : 's'} as a group`}</b>
    <label>Name <input id="gdn" maxlength="80" value="${esc(name || '')}"></label><label>Text <input id="gdt" maxlength="200" value="${esc(text || '')}"></label>
    ${!edit && mine.rows.length ? `<label>or add them to <select id="gda"><option value="">a new group</option>${mine.rows.map((g) => `<option value="${esc(g.id)}">${esc(g.name)} (${g.members.length})</option>`).join('')}</select></label>` : ''}
    <span><button id="gdok">Save</button> <button class="alt" id="gdx">Cancel</button></span><span class="hint" id="gdm"></span>`;
  $('gdn').focus();
  $('gdx').onclick = () => d.classList.add('hidden');
  $('gdok').onclick = async () => {
    try {
      const to = $('gda') && $('gda').value, old = to ? mine.rows.find((g) => g.id === to) : edit;
      const members = old && !edit ? [...old.members, ...ids.filter((x) => !old.members.includes(x))] : ids;
      const g = await postJ('/api/mygroups', { id: old ? old.id : undefined, name: to ? old.name : $('gdn').value, text: to ? old.text : $('gdt').value, members });
      d.classList.add('hidden');
      setMode('grp', true); group = { gid: g.id, name: g.name, text: g.text, own: true }; $('q').value = ''; loadTags();
    } catch (e) { $('gdm').textContent = e.message; }
  };
}
$('savegrp').onclick = () => groupDialog(sel, '');
$('gcopy').onclick = async () => { const ids = ($('tags').dataset.ids || '').split(',').filter(Boolean); groupDialog(ids, `${group.name} (copy)`, group.text); };
$('gedit').onclick = async () => { const [m] = await get('/api/mygroups'); const g = m.rows.find((x) => x.id === group.gid); if (g) groupDialog(g.members, g.name, g.text, g); };
$('gdel').onclick = async () => { if (!confirm(`Delete your group "${group.name}"? The archive is not touched.`)) return; await postJ(`/api/mygroups/delete?id=${group.gid}`); group = null; loadTags(); };

// ---- charts ----
let seq = 0, refetch;
const later = () => { clearTimeout(refetch); refetch = setTimeout(draw, 300); };
const setView = (a, b) => {
  const [f0, f1] = [info.from, info.to], span = Math.min(Math.max(b - a, 1000), f1 - f0);
  let s = Math.max(f0, Math.min(a, f1 - span)); range = [Math.round(s), Math.round(s + span)];
  if (range[0] === f0 && range[1] === f1) range = null;
  for (const p of plots) p.setScale('x', { min: cur()[0] / 1000, max: cur()[1] / 1000 });
  const [x, y] = cur(); $('from').value = fmt(x).replace(' ', 'T'); $('to').value = fmt(y).replace(' ', 'T');
};
const zoomAt = (frac, k) => { const [a, b] = cur(), t = a + frac * (b - a), w = (b - a) * k; setView(t - frac * w, t - frac * w + w); later(); };
const pan = (f) => { const [a, b] = cur(), d = (b - a) * f; setView(a + d, b + d); later(); };
function attach(p) { // wheel zoom around the pointer, drag to pan in pan mode
  p.over.addEventListener('wheel', (e) => { e.preventDefault(); const r = p.over.getBoundingClientRect(); zoomAt((e.clientX - r.left) / r.width, e.deltaY > 0 ? 1.25 : 0.8); }, { passive: false });
  p.over.addEventListener('mousedown', (e) => {
    if (dragMode !== 'pan') return;
    const x0 = e.clientX, v0 = cur(), w = p.over.getBoundingClientRect().width; p.over.style.cursor = 'grabbing';
    const mv = (ev) => { const d = ((x0 - ev.clientX) / w) * (v0[1] - v0[0]); setView(v0[0] + d, v0[1] + d); };
    const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); p.over.style.cursor = ''; later(); };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  });
}
const common = (w, h) => ({
  width: w, height: h, cursor: { sync: { key: sync.key }, drag: { x: dragMode === 'zoom', y: false } },
  tzDate: (ts) => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC'),
  hooks: { setSelect: [(u) => { if (u.select.width < 5) return; const a = u.posToVal(u.select.left, 'x') * 1000, b = u.posToVal(u.select.left + u.select.width, 'x') * 1000; u.setSelect({ width: 0 }, false); setView(a, b); draw(); }] },
});
const tools = (id, i) => `<span class="ct"><button class="alt" data-mv="-1" data-id="${id}" title="Move up"${i === 0 ? ' disabled' : ''}>▲</button><button class="alt" data-mv="1" data-id="${id}" title="Move down"${i === sel.length - 1 ? ' disabled' : ''}>▼</button><button class="alt" data-rm="${id}" title="Remove from the charts">✕</button></span>`;

async function draw() {
  const my = ++seq; clearTimeout(refetch);
  const box = $('charts');
  if (!sel.length) { plots.forEach((p) => p.destroy()); plots = []; box.innerHTML = '<div class="empty">Select a tag on the left.</div>'; $('raw').innerHTML = ''; $('rawh').style.display = 'none'; $('stat').textContent = ''; return; }
  const [from, to] = cur(), w = box.clientWidth - 16;
  const res = await Promise.all(sel.map(async (tag) => {
    const [s, ms] = await get(`/api/series?tag=${tag}&from=${from}&to=${to}&px=${Math.round(w)}`);
    if (!names[tag]) { const [t] = await get(`/api/tag?tag=${tag}`); names[tag] = t; }
    return { tag, s, ms };
  }));
  if (my !== seq) return; // a newer view was asked for meanwhile
  plots.forEach((p) => p.destroy()); plots = []; box.innerHTML = '';
  const xr = { time: true, range: () => [cur()[0] / 1000, cur()[1] / 1000] };
  for (const r of res) { const nm = names[r.tag] || {}; r.nm = nm; r.bin = nm.bin ?? r.s.v.every((x) => x === 0 || x === 1); }
  if (layout === 'one') drawOne(res, box, w, xr);
  else res.forEach(({ tag, s, nm, bin }, i) => {
    const div = document.createElement('div'); div.className = 'chart';
    div.innerHTML = `<h3>${tools(tag, i)}<i style="background:${colour(tag, i)}"></i>${esc(label(tag))} <span>${esc(nm.descr || '')}${nm.unit && !bin ? ` [${esc(nm.unit)}]` : ''}${bin ? ` · binary${nm.range ? `, 1 = ${esc(nm.range)}` : ''}` : ''} · ${tag} · ${s.n.toLocaleString()} values in window${s.mode === 'minmax' ? `, min/max per ${Math.round(s.bucketMs / 1000)} s` : ''}</span></h3>`;
    box.appendChild(div);
    const p = new uPlot({ ...common(w, bin ? 110 : 190),
      scales: { x: xr, y: { range: bin ? () => [-0.15, 1.15] : (u, lo, hi) => { if (scaleOf[tag]) { lo = Math.min(lo, scaleOf[tag][0]); hi = Math.max(hi, scaleOf[tag][1]); }
        const pad = hi > lo ? (hi - lo) * (scaleOf[tag] ? 0.02 : 0.08) : Math.max(Math.abs(hi) * 0.01, 0.01); return [lo - pad, hi + pad]; } } },
      series: [{ value: (u, v) => v == null ? '' : fmt(v * 1000) }, { label: label(tag), stroke: colour(tag, i), width: 1, paths: uPlot.paths.stepped({ align: 1 }) }],
      axes: [{}, bin ? { size: 70, splits: () => [0, 1], values: (u, v) => v.map((x) => (x === 1 && nm.range ? nm.range.slice(0, 9) : String(x))) } : { size: 70 }],
    }, [s.t.map((t) => t / 1000), s.v], div);
    plots.push(p); attach(p);
  });
  $('stat').textContent = res.length <= 4 ? res.map(({ tag, s, ms }) => `${label(tag)}: ${s.n.toLocaleString()} values, ${s.mode}, ${ms} ms`).join(' · ')
    : `${res.length} signals · ${res.reduce((x, r) => x + r.s.n, 0).toLocaleString()} values in window · slowest ${Math.max(...res.map((r) => Number(r.ms) || 0))} ms`;
  $('from').value = fmt(from).replace(' ', 'T'); $('to').value = fmt(to).replace(' ', 'T');
  const [r] = await get(`/api/raw?tag=${sel[0]}&from=${from}&to=${to}&limit=200`);
  $('rawh').style.display = '';
  $('raw').innerHTML = `<table><tr><th>Time (UTC)</th><th>Value</th><th>Cause</th><th>Quality</th><th>Flags</th><th>Part</th><th>Source</th></tr>${r.rows.map((x) => `<tr>${x.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
}

// one chart: analog signals on their own scales in the upper band, binary signals as step lanes in the lower band
function drawOne(res, box, w, xr) {
  const an = res.filter((r) => !r.bin), bi = res.filter((r) => r.bin), nb = bi.length;
  const aLo = nb ? 0.34 : 0.03, aHi = 0.98, bHi = an.length ? 0.29 : 0.97;
  const head = document.createElement('div'); head.className = 'chart';
  head.innerHTML = `<div class="olist">${res.map(({ tag, nm, bin }, i) => `<div>${tools(tag, i)}<i style="background:${colour(tag, i)}"></i><b>${esc(label(tag))}</b> <span>${esc(nm.descr || '')}${bin ? ' · binary' : nm.unit ? ` [${esc(nm.unit)}]` : ''}</span></div>`).join('')}</div>`;
  box.appendChild(head);
  const scales = { x: xr }, series = [{ value: (u, v) => v == null ? '' : fmt(v * 1000) }], axes = [{}];
  const lane = new Map(); bi.forEach((r, i) => lane.set(r.tag, (nb - 1 - i) * 1.3));
  let ai = 0;
  res.forEach((r, i) => {
    const col = colour(r.tag, i);
    if (r.bin) {
      const off = lane.get(r.tag);
      series.push({ label: label(r.tag), stroke: col, width: 1.4, scale: 'b', spanGaps: true, paths: uPlot.paths.stepped({ align: 1 }), value: (u, v) => (v == null ? '' : String(Math.round(v - off))) });
      return;
    }
    const v = r.s.v.filter((x) => x != null); let lo = Math.min(...v), hi = Math.max(...v);
    if (!v.length) { lo = 0; hi = 1; }
    if (scaleOf[r.tag]) { lo = Math.min(lo, scaleOf[r.tag][0]); hi = Math.max(hi, scaleOf[r.tag][1]); } if (hi === lo) { const d = Math.abs(lo) * 0.02 || 1; lo -= d; hi += d; }
    const S = (hi - lo) / (aHi - aLo), mn = lo - aLo * S, k = `a${ai}`;
    scales[k] = { range: () => [mn, mn + S] };
    series.push({ label: label(r.tag), stroke: col, width: 1.25, scale: k, spanGaps: true, paths: uPlot.paths.stepped({ align: 1 }) });
    if (ai < 2) axes.push({ scale: k, side: ai ? 1 : 3, size: 64, stroke: col, grid: { show: ai === 0 }, filter: (u, sp) => sp.map((x) => (x >= lo - 1e-9 && x <= hi + 1e-9 ? x : null)) });
    ai++;
  });
  if (nb) { const top = (nb - 1) * 1.3 + 1.15; scales.b = { range: () => [-0.15, -0.15 + (top + 0.15) / bHi] }; }
  const tables = res.map((r) => [r.s.t.map((t) => t / 1000), r.bin ? r.s.v.map((x) => (x == null ? null : x + lane.get(r.tag))) : r.s.v]);
  const data = uPlot.join(tables);
  const div = document.createElement('div'); div.className = 'chart'; box.appendChild(div);
  const o = common(w, Math.max(320, 200 + nb * 26));
  o.scales = scales; o.series = series; o.axes = axes; o.legend = { show: true };
  o.hooks.draw = [(u) => { // lane names at the left edge of the binary band
    const c = u.ctx; c.save(); c.font = `${11 * devicePixelRatio}px system-ui`; c.fillStyle = '#6b6457';
    const dp = devicePixelRatio;
    bi.forEach((r) => { const y = u.valToPos(lane.get(r.tag) + 0.5, 'b', true), t = `${label(r.tag)}${r.nm.range ? ` (1 = ${r.nm.range})` : ''}`, w = c.measureText(t).width;
      c.fillStyle = 'rgba(255,255,255,.88)'; c.fillRect(u.bbox.left + 2 * dp, y - 8 * dp, w + 8 * dp, 15 * dp); c.fillStyle = '#1f3a5f'; c.fillText(t, u.bbox.left + 6 * dp, y + 4 * dp); });
    if (an.length && nb) { const y = u.bbox.top + u.bbox.height * (1 - (aLo + bHi) / 2); c.strokeStyle = '#e6dfd0'; c.beginPath(); c.moveTo(u.bbox.left, y); c.lineTo(u.bbox.left + u.bbox.width, y); c.stroke(); }
    c.restore();
  }];
  const p = new uPlot(o, data, div); plots.push(p); attach(p);
}

$('charts').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.rm) { sel = sel.filter((x) => x !== b.dataset.rm); loadTags(); draw(); return; }
  if (b.dataset.mv) { const i = sel.indexOf(b.dataset.id), j = i + Number(b.dataset.mv); if (j < 0 || j >= sel.length) return; [sel[i], sel[j]] = [sel[j], sel[i]]; draw(); }
};
$('tags').onclick = async (e) => {
  const rmm = e.target.closest('[data-rmm]');
  if (rmm) { e.stopPropagation(); const [m] = await get('/api/mygroups'); const g = m.rows.find((x) => x.id === group.gid); if (!g) return;
    await postJ('/api/mygroups', { ...g, members: g.members.filter((x) => x !== rmm.dataset.rmm) }); loadTags(); return; }
  const nd = e.target.closest('.node');
  if (nd) { treePath = [...treePath, nd.dataset.key]; loadTags(); $('tags').scrollTop = 0; return; }
  const g = e.target.closest('.grp');
  if (g) { groupQ = $('q').value; group = { gid: g.dataset.gid, name: g.dataset.name, text: g.dataset.text, own: !!g.dataset.own }; $('q').value = ''; $('q').placeholder = 'Filter the members of this group'; loadTags(); return; }
  const t = e.target.closest('.tag'); if (!t) return;
  const id = t.dataset.id;
  sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id].slice(-MAXSEL);
  loadTags(); draw();
};
const seg = (ids, v) => ids.forEach(([id, val]) => $(id).classList.toggle('on', val === v));
$('lsep').onclick = () => { layout = 'sep'; seg([['lsep', 'sep'], ['lone', 'one']], layout); draw(); };
$('lone').onclick = () => { layout = 'one'; seg([['lsep', 'sep'], ['lone', 'one']], layout); draw(); };
$('dzoom').onclick = () => { dragMode = 'zoom'; seg([['dzoom', 'zoom'], ['dpan', 'pan']], dragMode); draw(); };
$('dpan').onclick = () => { dragMode = 'pan'; seg([['dzoom', 'zoom'], ['dpan', 'pan']], dragMode); draw(); };
document.addEventListener('keydown', (e) => {
  if ($('sigmain').classList.contains('hidden') || !sel.length || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
  if (e.key === 'ArrowLeft') pan(-0.2); else if (e.key === 'ArrowRight') pan(0.2);
  else if (e.key === '+' || e.key === '=') zoomAt(0.5, 0.7); else if (e.key === '-') zoomAt(0.5, 1 / 0.7); else return;
  e.preventDefault();
});
let deb; $('q').oninput = () => { clearTimeout(deb); deb = setTimeout(loadTags, 200); };
$('sort').onchange = loadTags; $('named').onchange = loadTags;
$('apply').onclick = () => { const a = Date.parse($('from').value + 'Z'), b = Date.parse($('to').value + 'Z'); if (a < b) { setView(a, b); draw(); } };
$('reset').onclick = () => { range = null; draw(); };
$('clear').onclick = () => { sel = []; loadTags(); draw(); };
window.onresize = () => { clearTimeout(deb); deb = setTimeout(draw, 300); };
(async () => {
  [info] = await get('/api/info');
  if (!info.plant) { // nothing decoded yet: only the import tab
    $('info').textContent = 'no plant yet: import an archive';
    for (const id of ['tabSig', 'tabEv', 'tabEx', 'tabSt', 'tabRe', 'tabRg']) $(id).disabled = true;
    return window.av.showImport();
  }
  if (new URLSearchParams(location.search).get('view') === 'import') setTimeout(() => window.av.showImport());
  const d0 = (ms) => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
  $('info').textContent = `${info.plant} · ${d0(info.from)} – ${d0(info.to)} UTC`;
  $('info').title = `${info.plant} · ${info.files} archive file(s) · ${info.rows.toLocaleString()} values · ${info.tags.toLocaleString()} tags, ${info.named.toLocaleString()} named · ${info.events == null ? 'binary events being prepared' : `${info.events.toLocaleString()} binary events`} · ${fmt(info.from)} – ${fmt(info.to)} UTC`;
  window.dispatchEvent(new Event('av-info'));
  await loadTags();
  const ps = new URLSearchParams(location.search);
  if (ps.get('layout') === 'one') $('lone').click();
  const pre = ps.get('tags'); if (pre) { sel = pre.split(',').slice(0, MAXSEL); loadTags(); draw(); }
})();
// used by the event list, the explorer and the statistics: chart signals around a moment
window.av = { get info() { return info; }, fmt, get, esc, postJ, get selection() { return [...sel]; }, names, label,
  openTag(id, from, to) { if (!sel.includes(id)) sel = [...sel, id].slice(-MAXSEL); range = [from, to]; loadTags(); draw(); },
  openTags(ids, from, to) { sel = ids.slice(0, MAXSEL); range = from ? [from, to] : null; loadTags(); draw(); },
  setMode, openGroup(gid, name, text) { setMode('grp', true); group = { gid, name, text }; loadTags(); } };
