const $ = (id) => document.getElementById(id);
const fmt = (ms) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19);
const get = async (u) => { const r = await fetch(u); const j = await r.json(); if (!r.ok) throw new Error(j.error); return [j, r.headers.get('x-query-ms')]; };
let info, sel = [], range = null, plots = [];
const names = {};
const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const label = (id) => { const n = names[id]; return n && n.kks ? `${n.kks} ${n.sig || ''}` : id; };
const sync = uPlot.sync('tags');

async function loadTags() {
  const [j] = await get(`/api/tags?q=${encodeURIComponent($('q').value)}&sort=${$('sort').value}&named=${$('named').checked ? 1 : 0}`);
  $('count').textContent = `${j.total.toLocaleString()} tags match${j.total > j.rows.length ? `, showing ${j.rows.length}` : ''}`;
  $('tags').innerHTML = j.rows.map(([fb, ap, inst, ea, k0, fbt, st, n, lo, hi, kks, sig, descr, unit]) => {
    const id = `${fb}.${ap}.${inst}.${ea}`; names[id] = { kks, sig, descr, unit };
    const title = kks ? `<b>${esc(kks)} ${esc(sig || '')}</b><span class="d">${esc(descr || '')}</span><span class="a">${id}</span>` : `<b>${id}</b><span class="d">no name in the signal database extract</span>`;
    return `<div class="tag${sel.includes(id) ? ' sel' : ''}" data-id="${id}"><div>${title}</div><small>${n.toLocaleString()} values<br>${(+lo).toPrecision(4)} … ${(+hi).toPrecision(4)} ${esc(unit || '')}</small></div>`;
  }).join('');
}

async function draw() {
  plots.forEach((p) => p.destroy()); plots = [];
  const box = $('charts'); box.innerHTML = '';
  if (!sel.length) { box.innerHTML = '<div class="empty">Select a tag on the left.</div>'; $('raw').innerHTML = ''; $('rawh').style.display = 'none'; return; }
  const [from, to] = range || [info.from, info.to];
  const w = box.clientWidth - 16, stats = [];
  for (const tag of sel) {
    const [s, ms] = await get(`/api/series?tag=${tag}&from=${from}&to=${to}&px=${Math.round(w)}`);
    stats.push(`${label(tag)}: ${s.n.toLocaleString()} values, ${s.mode}, ${ms} ms`);
    const div = document.createElement('div'); div.className = 'chart';
    if (!names[tag]) { const [t] = await get(`/api/tag?tag=${tag}`); names[tag] = t; }
    const nm = names[tag] || {};
    div.innerHTML = `<h3>${esc(label(tag))} <span>${esc(nm.descr || '')}${nm.unit ? ` [${esc(nm.unit)}]` : ''} · ${tag} · ${s.n.toLocaleString()} values in window${s.mode === 'minmax' ? `, min/max per ${Math.round(s.bucketMs / 1000)} s` : ''}</span></h3>`;
    box.appendChild(div);
    const p = new uPlot({
      width: w, height: 190, cursor: { sync: { key: sync.key } },
      scales: { x: { time: true }, y: { range: (u, lo, hi) => { const pad = hi > lo ? (hi - lo) * 0.08 : Math.max(Math.abs(hi) * 0.01, 0.01); return [lo - pad, hi + pad]; } } },
      series: [{ value: (u, v) => v == null ? '' : fmt(v * 1000) }, { label: label(tag), stroke: '#1f3a5f', width: 1, paths: uPlot.paths.stepped({ align: 1 }) }],
      tzDate: (ts) => uPlot.tzDate(new Date(ts * 1e3), 'Etc/UTC'),
      axes: [{}, { size: 70 }],
      hooks: { setSelect: [(u) => { if (u.select.width < 5) return; const a = u.posToVal(u.select.left, 'x') * 1000, b = u.posToVal(u.select.left + u.select.width, 'x') * 1000; range = [Math.round(a), Math.round(b)]; draw(); }] },
    }, [s.t.map((t) => t / 1000), s.v], div);
    plots.push(p);
  }
  $('stat').textContent = stats.join(' · ');
  $('from').value = fmt(from).replace(' ', 'T'); $('to').value = fmt(to).replace(' ', 'T');
  const [r] = await get(`/api/raw?tag=${sel[0]}&from=${from}&to=${to}&limit=200`);
  $('rawh').style.display = '';
  $('raw').innerHTML = `<table><tr><th>Time (UTC)</th><th>Value</th><th>Cause</th><th>Quality</th><th>Flags</th><th>Part</th><th>Source</th></tr>${r.rows.map((x) => `<tr>${x.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
}

$('tags').onclick = (e) => {
  const t = e.target.closest('.tag'); if (!t) return;
  const id = t.dataset.id;
  sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id].slice(-4);
  loadTags(); draw();
};
let deb; $('q').oninput = () => { clearTimeout(deb); deb = setTimeout(loadTags, 200); };
$('sort').onchange = loadTags; $('named').onchange = loadTags;
$('apply').onclick = () => { const a = Date.parse($('from').value + 'Z'), b = Date.parse($('to').value + 'Z'); if (a < b) { range = [a, b]; draw(); } };
$('reset').onclick = () => { range = null; draw(); };
$('clear').onclick = () => { sel = []; loadTags(); draw(); };
window.onresize = () => { clearTimeout(deb); deb = setTimeout(draw, 300); };
(async () => {
  [info] = await get('/api/info');
  $('info').textContent = `${info.plant} · ${info.files} archive file(s) · ${info.rows.toLocaleString()} values · ${info.tags.toLocaleString()} tags, ${info.named.toLocaleString()} named · ${fmt(info.from)} – ${fmt(info.to)} UTC`;
  await loadTags();
  const pre = new URLSearchParams(location.search).get('tags'); if (pre) { sel = pre.split(',').slice(0, 4); loadTags(); draw(); }
})();
