// Data range tab: what the open plant holds. Archive files on the time axis with gaps, values per day, the files, how
// the signals got their names, and a summary of the signal database extract.
(() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, get, esc } = window.av;
  let data = null;
  const n0 = (x) => Number(x || 0).toLocaleString();
  const dur = (ms) => { const h = ms / 3600e3; return h >= 48 ? `${(h / 24).toFixed(1)} days` : `${h.toFixed(1)} hours`; };
  const ticks = (a, b, W, L, R) => { // about six date labels along the axis
    const span = b - a, steps = [3600e3, 6 * 3600e3, 12 * 3600e3, 86400e3, 2 * 86400e3, 7 * 86400e3, 30 * 86400e3, 91 * 86400e3, 365 * 86400e3];
    const st = steps.find((x) => span / x <= 8) || steps.at(-1), out = [];
    for (let t = Math.ceil(a / st) * st; t <= b; t += st) out.push([L + ((t - a) / span) * (W - L - R), st >= 86400e3 ? fmt(t).slice(0, 10) : fmt(t).slice(5, 16)]);
    return out;
  };
  function timeline() {
    const d = data, box = $('rgtl'), W = Math.max(640, box.clientWidth - 2), L = 70, R = 20;
    const disks = [...new Set(d.files.map((f) => f.disk || '–'))], H = 34 + disks.length * 30;
    const x = (t) => L + ((t - d.from) / (d.to - d.from || 1)) * (W - L - R);
    let s = `<svg width="${W}" height="${H}">`;
    disks.forEach((k, i) => { s += `<text x="6" y="${26 + i * 30}">${esc(k === '–' ? 'archive' : `disk ${k}`)}</text>`; });
    d.files.forEach((f, i) => { const y = 12 + disks.indexOf(f.disk || '–') * 30;
      s += `<rect x="${x(f.start)}" y="${y}" width="${Math.max(1, x(f.end) - x(f.start) - 0.5)}" height="20" fill="${i % 2 ? '#3b6fb6' : '#1f3a5f'}"><title>${esc(f.file)}: ${fmt(f.start)} – ${fmt(f.end)} UTC, ${n0(f.values)} values, ${n0(f.signals)} signals</title></rect>`; });
    (d.overlaps || []).forEach((g) => { s += `<rect x="${x(g.from)}" y="6" width="${Math.max(2, x(g.to) - x(g.from))}" height="${H - 30}" fill="rgba(224,123,36,.3)" stroke="#e07b24"><title>Same period on two disks: ${esc(g.a)} and ${esc(g.b)}, ${fmt(g.from)} – ${fmt(g.to)} UTC</title></rect>`; });
    d.gaps.forEach((g) => { s += `<rect x="${x(g.from)}" y="6" width="${Math.max(2, x(g.to) - x(g.from))}" height="${H - 30}" fill="rgba(179,38,30,.25)" stroke="#b3261e"><title>No archive file from ${fmt(g.from)} to ${fmt(g.to)} UTC (${dur(g.to - g.from)})</title></rect>`; });
    for (const [px, t] of ticks(d.from, d.to, W, L, R)) s += `<line x1="${px}" x2="${px}" y1="${H - 22}" y2="${H - 17}" stroke="#999"/><text x="${px}" y="${H - 5}" text-anchor="middle">${t}</text>`;
    box.innerHTML = `${s}</svg>`;
  }
  function perDay() {
    const d = data, box = $('rgday'), W = Math.max(640, box.clientWidth - 2), H = 170, L = 70, R = 20, T = 10, B = 40;
    if (!d.days.length) { box.innerHTML = '<div class="empty">No values.</div>'; return; }
    const max = Math.max(...d.days.map((x) => x.n)), bw = (W - L - R) / d.days.length;
    let s = `<svg width="${W}" height="${H}">`;
    for (let i = 0; i <= 2; i++) { const v = (max * i) / 2, y = T + (H - T - B) * (1 - i / 2); s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="#eee"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${(v / 1e6).toFixed(1)} M</text>`; }
    d.days.forEach((x, i) => { const h = ((H - T - B) * x.n) / max, px = L + i * bw;
      s += `<rect x="${px + 1}" y="${T + H - T - B - h}" width="${Math.max(1, bw - 2)}" height="${h}" fill="#e07b24"><title>${fmt(x.d).slice(0, 10)}: ${n0(x.n)} values from ${n0(x.sig)} signals</title></rect>`;
      if (d.days.length <= 40 || i % Math.ceil(d.days.length / 40) === 0) s += `<text x="${px + bw / 2}" y="${H - 22}" text-anchor="middle">${fmt(x.d).slice(5, 10)}</text>`; });
    s += `<text x="${L}" y="${H - 5}">values per day (UTC); the first and last day are partial when the archive starts or ends during the day</text></svg>`;
    box.innerHTML = s;
  }
  function names() {
    const by = new Map(), tot = { extract: 0, block: 0, none: 0 }, types = new Map();
    for (const r of data.names) {
      const k = r.neg ? 'neg' : String(r.fb);
      if (!by.has(k)) by.set(k, { fb: r.fb, area: r.area, neg: r.neg, extract: 0, block: 0, none: 0, vals: 0 });
      const o = by.get(k); o[r.s] += r.n; o.vals += r.vals; if (r.area && !o.area) o.area = r.area; tot[r.s] += r.n;
      types.set(r.type, (types.get(r.type) || 0) + r.n);
    }
    const rows = [...by.values()].sort((a, b) => a.neg - b.neg || a.fb - b.fb);
    const all = tot.extract + tot.block + tot.none;
    return `<p class="hint">${n0(all)} signals hold values. ${n0(tot.extract)} have their name in the signal database extract, ${n0(tot.block)} are named from their block instance (plant designation of the block and the connector name), ${n0(tot.none)} have no name.${rows.some((r) => r.neg && r.none) ? ' Signals on negative AP numbers (operating level and processor-internal signals) are not described in the extract.' : ''}</p>
      <div class="rgtab tall"><table><tr><th>Functional area</th><th>Signals</th><th>Named in the extract</th><th>Named from block</th><th>No name</th><th>Values</th></tr>
      ${rows.map((r) => `<tr><td>${r.neg ? 'Negative AP numbers (all areas)' : `Area ${r.fb}${r.area ? ` · ${esc(r.area)}` : ''}`}</td><td class="n">${n0(r.extract + r.block + r.none)}</td><td class="n">${n0(r.extract)}</td><td class="n">${n0(r.block)}</td><td class="n">${n0(r.none)}</td><td class="n">${n0(r.vals)}</td></tr>`).join('')}</table></div>
      <p class="hint">By data type: ${[...types.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${esc(t)} ${n0(n)}`).join(' · ')}</p>`;
  }
  function extract() {
    const e = data.extract;
    if (!e) return `<p class="hint">No summary of the signal database extract yet. Import the extract again (Plants and import, step 3 only) with this version to see it here.${data.namesTotal ? ` The names in use come from ${n0(data.namesTotal)} entries of an earlier import.` : ''}</p>`;
    return `<p class="hint">Folder ${esc(e.folder)}, imported ${esc(fmt(Date.parse(e.imported)))} UTC. Header: ${esc(e.header.join(' · ')) || 'none'}.</p>
      <div class="rgk"><div><b>${n0(e.names)}</b><span>signal names</span></div><div><b>${n0(e.withDescription)}</b><span>with a description</span></div><div><b>${n0(e.blocks)}</b><span>block instances</span></div>
      <div><b>${n0(e.cabinets)}</b><span>cabinets</span></div><div><b>${n0(e.blockTypes)}</b><span>block types</span></div><div><b>${n0(e.groups)}</b><span>signal groups, ${n0(e.groupMembers)} members</span></div><div><b>${n0(e.areas.length)}</b><span>functional areas</span></div></div>
      <div class="rgcols"><div><div class="rgtab"><table><tr><th>Area</th><th>Name</th></tr>${e.areas.map((a) => `<tr><td class="n">${a.fb}</td><td>${esc(a.name)}</td></tr>`).join('')}</table></div></div>
      <div><div class="rgtab"><table><tr><th>File of the extract</th><th>Rows</th></tr>${e.tables.map((t) => `<tr><td>${esc(t.file)}</td><td class="n">${n0(t.rows)}</td></tr>`).join('')}</table></div></div></div>`;
  }
  function render() {
    const d = data, hours = d.files.reduce((x, f) => x + (f.end - f.start), 0);
    $('rgbody').innerHTML = `<div class="rgwrap">
      <h2 style="margin:4px 0;color:var(--navy);font-size:18px">Data range of plant ${esc(d.plant)}</h2>
      <div class="rgk"><div><b>${fmt(d.from).slice(0, 16)}</b><span>first archive window starts (UTC)</span></div><div><b>${fmt(d.to).slice(0, 16)}</b><span>last window ends (UTC)</span></div>
        <div><b>${dur(d.to - d.from)}</b><span>${dur(hours)} covered by files</span></div><div><b>${n0(d.files.length)}</b><span>archive files</span></div><div><b>${n0(d.values)}</b><span>values</span></div>
        <div><b style="color:${d.gaps.length ? '#b3261e' : '#2e7d32'}">${d.gaps.length ? n0(d.gaps.length) : 'none'}</b><span>gaps longer than a minute</span></div>
        <div><b style="color:${d.overlaps.length ? '#e07b24' : '#2e7d32'}">${d.overlaps.length ? n0(d.overlaps.length) : 'none'}</b><span>periods on two disks</span></div>
        <div><b>${n0(d.groups)}</b><span>groups of the extract, ${n0(d.ownGroups)} your own</span></div><div><b>${n0(d.ownReports)}</b><span>saved report layouts</span></div></div>
      <h3 class="rgh">Archive files on the time axis</h3><div id="rgtl"></div>
      <div class="hint">Each bar is one archive file (its window from the file header). ${d.gaps.length ? `Red: no archive file (${d.gaps.map((g) => `${fmt(g.from).slice(0, 16)} – ${fmt(g.to).slice(0, 16)}`).slice(0, 5).join('; ')}${d.gaps.length > 5 ? '; …' : ''}).` : 'The files follow each other without gaps.'}${d.overlaps.length ? ` Orange: the same period on two disks (${d.overlaps.slice(0, 3).map((g) => `${esc(g.a)} and ${esc(g.b)}`).join('; ')}${d.overlaps.length > 3 ? '; …' : ''}); events and reports count each value once.` : ''} An archive file with the same content is never imported twice.</div>
      <h3 class="rgh">Values per day</h3><div id="rgday"></div>
      ${d.carried.values ? `<div class="hint">${n0(d.carried.values)} values are dated before the first window, back to ${fmt(d.carried.oldest).slice(0, 10)}: these are the last values the system carried into each file, not a longer history.</div>` : ''}
      <h3 class="rgh">How the signals got their names</h3>${names()}
      <h3 class="rgh">Signal database extract</h3>${extract()}
      <h3 class="rgh">Archive files</h3>
      <div class="rgtab"><table><tr><th>File</th><th>Window start (UTC)</th><th>Window end (UTC)</th><th>Hours</th><th>Values</th><th>Signals</th><th>Decoder</th></tr>
      ${d.files.map((f) => `<tr><td>${esc(f.file)}</td><td>${fmt(f.start)}</td><td>${fmt(f.end)}</td><td class="n">${((f.end - f.start) / 3600e3).toFixed(1)}</td><td class="n">${n0(f.values)}</td><td class="n">${n0(f.signals)}</td><td>${esc(f.decoder)}</td></tr>`).join('')}</table></div>
    </div>`;
    timeline(); perDay();
  }
  async function load() {
    $('rgbody').innerHTML = '<div class="empty">Counting the archive files…</div>';
    try { [data] = await get('/api/coverage'); render(); } catch (e) { $('rgbody').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  window.addEventListener('av-tab', (e) => { if (e.detail === 'tabRg') load(); });
  window.addEventListener('resize', () => { if (data && !$('rgmain').classList.contains('hidden')) { timeline(); perDay(); } });
})();
