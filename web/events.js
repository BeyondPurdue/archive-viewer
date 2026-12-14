// Events (SOE) tab: binary state changes in time order, like a sequence-of-events list.
(() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, get, esc } = window.av;
  const PAGE = 500;
  let win = null, offset = 0, total = 0, loaded = false;
  const showTab = (ev) => {
    for (const [id, on] of [['evside', ev], ['evmain', ev], ['sigside', !ev], ['sigmain', !ev]]) $(id).classList.toggle('hidden', !on);
    $('tabEv').classList.toggle('on', ev); $('tabSig').classList.toggle('on', !ev);
    if (ev && !loaded) { loaded = true; refresh(); }
  };
  $('tabEv').onclick = () => showTab(true);
  $('tabSig').onclick = () => showTab(false);
  const full = () => [window.av.info.from, window.av.info.to];
  const qs = (extra = '') => { const [a, b] = win || full(); return `from=${a}&to=${b}&q=${encodeURIComponent($('eq').value)}&st=${$('est').value}&cls=${$('ecls').value}${$('ebad').checked ? '&bad=1' : ''}${extra}`; };
  const name = (kks, sig, id) => (kks ? `${esc(kks)} ${esc(sig || '')}` : id);
  // state 1 shows the signal's text; state 0 shows it in brackets, as the plant's own event list does for "going"
  const stateText = (st, txt) => (st === 1 ? (txt ? `1 ${esc(txt)}` : '1') : (txt ? `0 [${esc(txt)}]` : '0'));
  let view = 'list', sort = 'time', dir = 'asc';
  const HEAD = [['time', 'Time (UTC)'], [null, '+ms'], ['kks', 'Plant designation'], ['descr', 'Description'], ['state', 'New state'], ['cls', 'Class', 'Message class of the signal: A alarm, W warning, T tolerance, S signal change, F function fault, G device fault and so on'], ['cause', 'Cause'], ['quality', 'Quality'], ['address', 'Address']];
  const head = () => `<tr>${HEAD.map(([k, t, tip]) => (k ? `<th class="srt${k === sort ? ' on' : ''}" data-sort="${k}" title="${tip ? `${tip}. ` : ''}Click to sort">${t}${k === sort ? (dir === 'asc' ? ' ▲' : ' ▼') : ''}</th>` : `<th>${t}</th>`)).join('')}</tr>`;

  async function list() {
    const [j, ms] = await get(`/api/soe?${qs(`&limit=${PAGE}&offset=${offset}&sort=${sort}&dir=${dir}`)}`);
    total = j.total;
    $('ecount').textContent = `${total.toLocaleString()} events${total > PAGE ? `, showing ${(offset + 1).toLocaleString()}–${Math.min(offset + PAGE, total).toLocaleString()}` : ''} · ${ms} ms`;
    $('eprev').disabled = offset === 0; $('enext').disabled = offset + PAGE >= total;
    const t0 = j.rows[0]?.[0];
    $('evt').innerHTML = !j.rows.length ? '<div class="empty">No binary events in this window.</div>' :
      `<table>${head()}${j.rows.map(([us, t, id, kks, sig, descr, txt, st, cls, cause, q, , clsText], i) => {
        const gap = sort === 'time' && i && Math.abs(us - j.rows[i - 1][0]) > 60e6 ? ' class="first"' : '';
        return `<tr${gap}><td>${t}</td><td class="rel">${((us - t0) / 1000).toFixed(0)}</td><td><a data-id="${id}" data-us="${us}" data-name="${esc(kks ? `${kks} ${sig || ''}` : id)}" data-descr="${esc(descr || '')}" data-txt="${esc(txt || '')}">${name(kks, sig, id)}</a></td><td>${esc(descr || '')}</td><td class="st${st}">${stateText(st, txt)}</td><td class="cls c${esc(cls.split(' ')[0])}" title="${esc(clsText)}">${esc(cls)}</td><td>${esc(cause)}</td><td${q !== 'good' ? ' class="bad"' : ''}>${esc(q)}</td><td>${id}</td></tr>`;
      }).join('')}</table>`;
  }
  async function hist() {
    const box = $('hist'), w = box.clientWidth, [a, b] = win || full();
    const [h] = await get(`/api/soe/hist?${qs(`&px=${Math.max(50, Math.floor(w / 3))}`)}`);
    const max = Math.max(1, ...h.n);
    box.innerHTML = h.t.map((t, i) => `<div style="left:${((t - a) / (b - a)) * w}px;width:${Math.max(2, (h.bucketMs / (b - a)) * w)}px;height:${Math.max(2, Math.sqrt(h.n[i] / max) * 66)}px" title="${fmt(t)} · ${h.n[i]} events"></div>`).join('');
    $('ewin').textContent = `${fmt(a)} – ${fmt(b)} UTC · bar height grows with the number of events (square-root scale)`;
  }
  async function side() {
    const [a, b] = win || full();
    const [bu] = await get(`/api/soe/bursts?${qs()}`);
    $('bursts').innerHTML = bu.rows.map(([t, c, sigs, first]) => `<div class="it" data-from="${Math.floor(first / 1000) - 5000}" data-to="${t + 120000}"><b>${fmt(t).slice(0, 16)}</b><span>${sigs} signals, ${c} changes in this minute</span></div>`).join('') || '<div class="hint" style="padding:6px 10px">none</div>';
    const [tp] = await get(`/api/soe/top?${qs()}`);
    $('top').innerHTML = tp.rows.slice(0, 40).map(([id, kks, sig, descr, txt, c, c1]) => `<div class="it" data-q="${esc(kks ? `${kks} ${sig || ''}` : id)}"><b>${name(kks, sig, id)}</b><span>${esc(descr || '')} · ${c.toLocaleString()} changes, ${c1.toLocaleString()} to 1${txt ? ` (${esc(txt)})` : ''}</span></div>`).join('');
  }
  async function timeline() {
    const box = $('tl'), [a, b] = win || full();
    if (b - a > 6 * 3600e3) { box.innerHTML = '<div class="empty">Zoom in to six hours or less for the timeline: drag across the bar strip above, or pick a busy minute on the left.</div>'; return; }
    const [j, ms] = await get(`/api/soe/timeline?${qs()}`);
    $('ecount').textContent = `${j.rows.length}${j.more ? '+' : ''} signals changing in this window · ${ms} ms`;
    if (!j.rows.length) { box.innerHTML = '<div class="empty">No binary events in this window.</div>'; return; }
    const maxc = Math.max(...j.rows.map((r) => (r.descr || '').length + (r.range ? r.range.length + 3 : 0)));
    const L = Math.min(620, Math.max(300, 180 + Math.ceil(maxc * 6.2))), W = Math.max(500, box.clientWidth - 20), RH = 22, top = 28, H = top + j.rows.length * RH + 8;
    const x = (us) => L + ((us / 1000 - a) / (b - a)) * (W - L - 10);
    const ticks = []; const step = [1, 5, 10, 30, 60, 300, 600, 1800, 3600].map((v) => v * 1000).find((v) => (b - a) / v <= 10) || 3600e3;
    for (let t = Math.ceil(a / step) * step; t <= b - (b - a) * 0.04; t += step) ticks.push(t);
    const tf = (t) => (step < 60000 ? fmt(t).slice(11, 19) : fmt(t).slice(11, 16));
    let svg = `<svg width="${W}" height="${H}">` + ticks.map((t) => `<line x1="${x(t * 1000)}" x2="${x(t * 1000)}" y1="${top - 6}" y2="${H}" stroke="#eee"/><text x="${x(t * 1000) + 2}" y="${top - 10}" class="d">${tf(t)}</text>`).join('');
    j.rows.forEach((r, i) => {
      const y = top + i * RH, segs = []; let st = r.before, from = a * 1000;
      for (const [us, s2] of r.ch) { if (st === 1) segs.push([from, us]); st = s2; from = us; }
      if (st === 1) segs.push([from, b * 1000]);
      const label = r.kks ? `${r.kks} ${r.sig || ''}` : r.id;
      svg += `<rect x="0" y="${y}" width="${W}" height="${RH}" fill="${i % 2 ? '#fbf8f2' : '#fff'}"/><line x1="${L - 4}" x2="${L - 4}" y1="${y}" y2="${y + RH}" stroke="#d9d2c3"/>`;
      svg += `<g class="lab" data-id="${r.id}" data-us="${r.first}" data-name="${esc(label)}" data-descr="${esc(r.descr || '')}" data-txt="${esc(r.range || '')}"><rect x="0" y="${y}" width="${L - 8}" height="${RH}" fill="transparent"/><text x="6" y="${y + 15}">${esc(label)}</text><text x="170" y="${y + 15}" class="d">${esc(r.descr || '')}${r.range ? ` · ${esc(r.range)}` : ''}</text></g>`;
      for (const [s1, s2] of segs) svg += `<rect x="${x(s1)}" y="${y + 5}" width="${Math.max(2, x(s2) - x(s1))}" height="${RH - 10}" fill="#e8a061" stroke="#b5520a" stroke-width="0.6"><title>${esc(label)}: 1${r.range ? ` ${esc(r.range)}` : ''} from ${fmt(s1 / 1000)}.${String(Math.round(s1 / 1000) % 1000).padStart(3, '0')}</title></rect>`;
      for (const [us, s2] of r.ch) svg += `<path d="M${x(us)},${y + (s2 ? 3 : 19)} l-3.5,${s2 ? 6 : -6} h7 z" fill="${s2 ? '#b5520a' : '#1f3a5f'}"><title>${fmt(us / 1000)}.${String(Math.floor(us / 1000) % 1000).padStart(3, '0')} → ${s2}</title></path>`;
      if (r.before === null) svg += `<text x="${L - 4}" y="${y + 15}" class="d" text-anchor="end">?</text>`;
    });
    box.innerHTML = svg + '</svg>' + `<div class="hint" style="padding:6px 10px">${j.rows.length}${j.more ? ' (first 80)' : ''} signals in the order of their first change in this window. Orange bar: state 1. Arrows: changes (up to 1, down to 0). "?" means the archive holds no earlier state for that signal. ${ms} ms</div>`;
  }
  async function panel(d) {
    const p = $('sigpanel'), [a, b] = full();
    p.classList.remove('hidden');
    p.innerHTML = `<button class="alt x" id="spx">Close</button><h3>${d.name}</h3><div class="hint">${d.descr}${d.txt ? ` · 1 = ${d.txt}` : ''} · ${d.id}</div><div id="sigbars"></div><div class="hint" id="sigsum"></div>
      <div style="margin-top:6px;display:flex;gap:8px"><button class="alt" id="spchart">Chart 20 minutes around this event</button><button class="alt" id="spfilter">List only this signal</button></div>`;
    const [h] = await get(`/api/soe/hist?from=${a}&to=${b}&px=200&tag=${d.id}`);
    const w = $('sigbars').clientWidth, max = Math.max(1, ...h.n), tot = h.n.reduce((x, y) => x + y, 0);
    $('sigbars').innerHTML = h.t.map((t, i) => `<div style="left:${((t - a) / (b - a)) * w}px;width:${Math.max(2, (h.bucketMs / (b - a)) * w - 1)}px;height:${Math.max(2, (h.n[i] / max) * 58)}px" title="${fmt(t)} · ${h.n[i]}"></div>`).join('');
    $('sigsum').textContent = `${tot.toLocaleString()} state changes over the whole archive (${fmt(a).slice(0, 10)} – ${fmt(b).slice(0, 10)}), most in one bar: ${max.toLocaleString()}. A signal that changes once at a trip differs from one that changes all the time.`;
    $('spx').onclick = () => p.classList.add('hidden');
    $('spchart').onclick = () => { const t = Number(d.us) / 1000; showTab(false); window.av.openTag(d.id, t - 10 * 60000, t + 10 * 60000); };
    $('spfilter').onclick = () => { $('eq').value = d.id; refresh(); };
  }
  async function refresh(keepOffset) { if (!keepOffset) offset = 0; await Promise.all([view === 'list' ? list() : timeline(), hist(), side()]); }
  const setView = (v) => { view = v; $('vlist').classList.toggle('on', v === 'list'); $('vtl').classList.toggle('on', v === 'tl');
    $('evt').classList.toggle('hidden', v !== 'list'); $('tl').classList.toggle('hidden', v !== 'tl');
    for (const id of ['eprev', 'enext']) $(id).classList.toggle('hidden', v !== 'list'); refresh(true); };
  $('vlist').onclick = () => setView('list'); $('vtl').onclick = () => setView('tl');
  $('ecsv').onclick = () => { location.href = `/api/soe.csv?${qs()}`; };
  $('tl').onclick = (e) => { const g = e.target.closest('.lab'); if (g) panel(g.dataset); };

  $('evside').onclick = (e) => {
    const it = e.target.closest('.it'); if (!it) return;
    if (it.dataset.q) { $('eq').value = it.dataset.q.trim(); refresh(); return; }
    win = [Number(it.dataset.from), Number(it.dataset.to)]; refresh();
  };
  $('evt').onclick = (e) => {
    const th = e.target.closest('th[data-sort]');
    if (th) { const k = th.dataset.sort; if (k === sort) dir = dir === 'asc' ? 'desc' : 'asc'; else { sort = k; dir = k === 'time' ? 'asc' : k === 'state' ? 'desc' : 'asc'; } offset = 0; list(); return; }
    const a = e.target.closest('a[data-id]'); if (a) panel(a.dataset);
  };
  let drag = null;
  $('hist').onmousedown = (e) => { const r = $('hist').getBoundingClientRect(); drag = { x: e.clientX - r.left, r }; };
  window.addEventListener('mouseup', (e) => {
    if (!drag) return; const { x, r } = drag; drag = null;
    const x2 = e.clientX - r.left; if (Math.abs(x2 - x) < 4) return;
    const [a, b] = win || full(), f = (p) => Math.round(a + (Math.min(Math.max(p, 0), r.width) / r.width) * (b - a));
    win = [f(Math.min(x, x2)), f(Math.max(x, x2))]; refresh();
  });
  let deb; $('eq').oninput = () => { clearTimeout(deb); deb = setTimeout(() => refresh(), 250); };
  $('est').onchange = () => refresh();
  $('ecls').onchange = () => refresh(); $('ebad').onchange = () => refresh();
  $('ereset').onclick = () => { win = null; refresh(); };
  $('eprev').onclick = () => { offset = Math.max(0, offset - PAGE); list(); };
  $('enext').onclick = () => { if (offset + PAGE < total) { offset += PAGE; list(); } };
  const pre = new URLSearchParams(location.search);
  window.addEventListener('av-info', () => { if (pre.get('view') === 'events') showTab(true); });
  window.avEvents = { setView, panel, zoom(a, b) { win = [a, b]; refresh(); } }; // for tests and recordings
})();
