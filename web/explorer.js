// SOE Explorer tab: the layout of a tablet event tool. Home (years of events at a glance, coloured by class,
// saved studies, trip candidates), a timeline grouped by class with a time cursor and a minimap, and a signal card
// with the signal's whole history and where it sits in the system.
(() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, get, esc } = window.av;
  const COL = { A: '#d32f2f', W: '#e3b505', T: '#3b6fb6', F: '#7b2d3b', P: '#7a4fa3', S: '#9aa3ad' };
  const FILL = { A: '#f4b6b2', W: '#f7e39a', T: '#b9cdea', F: '#c9a3aa', P: '#d3c2e3', S: '#dde1e5' };
  const TEXT = { A: 'alarm', W: 'warning', T: 'tolerance', F: 'fault', P: 'operator action', S: 'signal change' };
  const ORDER = ['W', 'A', 'F', 'T', 'P', 'S']; // the tablet tool lists warnings, then alarms, then faults
  const MASK = { A: 2, W: 4, T: 8, F: 49504, P: 512, S: 0 };
  const on = { A: true, W: true, T: true, F: true, P: true, S: false };
  let home = null, win = null, ctx = null, loaded = false, view = 'home';
  const full = () => [window.av.info.from, window.av.info.to];
  const msf = (us) => `${fmt(us / 1000)}.${String(Math.floor(us / 1000) % 1000).padStart(3, '0')}`;
  // class filter as one bit mask; plain signal changes (S) have no bit of their own, so S on means no class filter
  const clsMask = () => (on.S ? 0 : ORDER.filter((g) => on[g]).reduce((m, g) => m | MASK[g], 0) || 1);
  const qs = ([a, b], extra = '') => `from=${a}&to=${b}&q=${encodeURIComponent($('xq').value.trim())}&cls=${clsMask()}${extra}`;
  const storeKey = () => `av-studies-${window.av.info.plant || 'plant'}`;
  const studies = () => { try { return JSON.parse(localStorage.getItem(storeKey()) || '[]'); } catch { return []; } };

  const showTab = () => {
    for (const id of ['evside', 'evmain', 'sigside', 'sigmain']) $(id).classList.add('hidden');
    $('exmain').classList.remove('hidden');
    for (const id of ['tabSig', 'tabEv', 'tabSt']) $(id).classList.remove('on');
    $('tabEx').classList.add('on');
    if (!loaded) { loaded = true; legend(); go('home'); }
  };
  $('tabEx').onclick = showTab;
  for (const id of ['tabSig', 'tabEv']) $(id).addEventListener('click', () => { $('exmain').classList.add('hidden'); $('tabEx').classList.remove('on'); });

  function legend() {
    $('xcls').innerHTML = ORDER.map((g) => `<label title="${TEXT[g]}"><input type="checkbox" data-g="${g}"${on[g] ? ' checked' : ''}><i style="background:${COL[g]}"></i>${g} <span>${TEXT[g]}</span></label>`).join('');
  }
  $('xcls').onchange = (e) => { const g = e.target.dataset.g; if (g) { on[g] = e.target.checked; render(); } };
  let deb; $('xq').oninput = () => { clearTimeout(deb); deb = setTimeout(render, 300); };

  const go = (v, w) => { view = v; if (w) win = w; $('xhome').classList.toggle('hidden', v !== 'home'); $('xtl').classList.toggle('hidden', v !== 'tl');
    $('xback').classList.toggle('hidden', v !== 'tl'); $('xtitle').textContent = v === 'home' ? 'Home' : 'Timeline'; render(); };
  const render = () => (view === 'home' ? drawHome() : drawTimeline());
  $('xback').onclick = () => go('home');

  // stacked bars of a class histogram into a box; returns the x mapping for clicks and drags
  function stacked(box, h, [a, b], height, opts = {}) {
    const w = box.clientWidth, gs = ORDER.filter((g) => on[g]);
    const tot = h.t.map((_, i) => gs.reduce((s, g) => s + h[g][i], 0)), max = Math.max(1, ...tot);
    const bw = Math.max(1.5, (h.bucketMs / (b - a)) * w - (opts.gap ?? 1));
    const scale = (v) => (opts.sqrt ? Math.sqrt(v / max) : v / max) * (height - 4);
    let html = '';
    h.t.forEach((t, i) => {
      let y = 0; const left = ((t - a) / (b - a)) * w;
      for (const g of ['S', 'P', 'T', 'F', 'W', 'A'].filter((x) => on[x])) {
        const v = h[g][i]; if (!v) continue;
        const hh = scale(y + v) - scale(y); y += v;
        html += `<div style="left:${left}px;width:${bw}px;bottom:${scale(y - v)}px;height:${Math.max(1, hh)}px;background:${COL[g]}" title="${fmt(t).slice(0, 16)} · ${g}: ${v.toLocaleString()}"></div>`;
      }
    });
    box.innerHTML = html + (opts.sel ? `<div class="vp" style="left:${((opts.sel[0] - a) / (b - a)) * w}px;width:${Math.max(3, ((opts.sel[1] - opts.sel[0]) / (b - a)) * w)}px"></div>` : '');
    return { max, tot: tot.reduce((x, y) => x + y, 0) };
  }

  async function drawHome() {
    const r = home || full();
    const [h, ms] = await get(`/api/soe/classhist?${qs(r, '&px=140')}`);
    const { max, tot } = stacked($('xover'), h, r, 200, { gap: 1 });
    const step = (r[1] - r[0]) / 6;
    $('xaxis').innerHTML = [0, 1, 2, 3, 4, 5, 6].map((i) => `<span style="left:${(i / 6) * 100}%">${fmt(r[0] + i * step).slice(0, (r[1] - r[0]) > 20 * 86400e3 ? 10 : 16)}</span>`).join('');
    $('xymax').textContent = `${max.toLocaleString()} per bar`;
    $('xoverh').textContent = `${tot.toLocaleString()} events from ${fmt(r[0]).slice(0, 16)} to ${fmt(r[1]).slice(0, 16)} UTC · one bar = ${dur(h.bucketMs)} · ${ms} ms. Click a bar to look closer, drag across bars to pick a span; six hours or less opens the timeline.`;
    $('xhfull').classList.toggle('hidden', !home);
    // trip candidates: the minutes with the most alarm signals changing; fall back to all classes if the plant has no alarms
    let [bu] = await get(`/api/soe/bursts?${qs(r).replace(/cls=\d+/, 'cls=2')}`);
    let label = 'alarm signals';
    if (!bu.rows.length) { [bu] = await get(`/api/soe/bursts?${qs(r)}`); label = 'signals'; }
    $('xtrips').innerHTML = bu.rows.slice(0, 10).map(([t, c, sigs, first]) => `<div class="it" data-from="${Math.floor(first / 1000) - 30000}" data-to="${t + 150000}"><b>${fmt(t).slice(0, 16)}</b><span>${sigs} ${label} changing in this minute, ${c} changes</span></div>`).join('') || '<div class="hint">none in this span</div>';
    listStudies();
  }
  const dur = (ms) => (ms >= 86400e3 ? `${(ms / 86400e3).toFixed(ms >= 864e6 ? 0 : 1)} days` : ms >= 3600e3 ? `${(ms / 3600e3).toFixed(1)} hours` : ms >= 60e3 ? `${Math.round(ms / 60e3)} minutes` : `${Math.round(ms / 1000)} s`);
  function listStudies() {
    const s = studies();
    $('xstudies').innerHTML = s.map((x, i) => `<div class="it" data-i="${i}"><b>${esc(x.title)}</b><em>${fmt(x.saved).slice(0, 16)}</em><span>${esc(x.note || '')}</span><span class="w">${fmt(x.from).slice(0, 19)} – ${fmt(x.to).slice(11, 19)} UTC${x.q ? ` · filter "${esc(x.q)}"` : ''}</span><button class="alt del" data-del="${i}" title="Delete this study">Delete</button></div>`).join('')
      || '<div class="hint">No saved studies yet. Open a timeline and press "Save study" to keep it here with a note.</div>';
  }
  $('xstudies').onclick = (e) => {
    const d = e.target.closest('[data-del]');
    if (d) { const s = studies(); s.splice(Number(d.dataset.del), 1); localStorage.setItem(storeKey(), JSON.stringify(s)); listStudies(); return; }
    const it = e.target.closest('.it'); if (!it) return;
    const x = studies()[Number(it.dataset.i)]; $('xq').value = x.q || ''; if (x.on) Object.assign(on, x.on); legend(); restore(x);
    ctx = null; go('tl', [x.from, x.to]);
  };
  $('xtrips').onclick = (e) => { const it = e.target.closest('.it'); if (it) { ctx = null; go('tl', [Number(it.dataset.from), Number(it.dataset.to)]); } };
  $('xhfull').onclick = () => { home = null; drawHome(); };
  // overview: click zooms into the bar, drag picks a span
  const pick = (box, range, done) => {
    let d = null;
    box.onmousedown = (e) => { const r = box.getBoundingClientRect(); d = { x: e.clientX - r.left, r }; e.preventDefault(); };
    window.addEventListener('mouseup', (e) => {
      if (!d) return; const { x, r } = d; d = null; const [a, b] = range();
      const f = (p) => Math.round(a + (Math.min(Math.max(p, 0), r.width) / r.width) * (b - a)), x2 = e.clientX - r.left;
      if (Math.abs(x2 - x) < 4) done(f(x), null); else done(f(Math.min(x, x2)), f(Math.max(x, x2)));
    });
  };
  pick($('xover'), () => home || full(), (t, t2) => {
    const r = home || full();
    let span = t2 ? [t, t2] : null;
    if (!span) { const w = (r[1] - r[0]) / 140; span = [t - w * 4, t + w * 4]; }
    if (span[1] - span[0] <= 6 * 3600e3) { ctx = r; go('tl', span); } else { home = span; drawHome(); }
  });

  // timeline: fetched once per window (tj), painted from that cache while zooming, panning and animating
  let tj = null, sortBy = 'first', grpBy = 'cls', manual = [], dragMode = 'zoom', moved = false, refetch;
  const MAXW = 6 * 3600e3;
  const later = () => { clearTimeout(refetch); refetch = setTimeout(drawTimeline, 300); };
  const clampWin = ([a, b]) => { const w = Math.min(Math.max(b - a, 100), MAXW), [f0, f1] = full(); const s = Math.max(f0, Math.min(a, f1 - w)); return [Math.round(s), Math.round(s + w)]; };
  const GRP = {
    cls: [(r) => r.grp, (k) => [k, TEXT[k]], (x, y) => ORDER.indexOf(x) - ORDER.indexOf(y)],
    area: [(r) => r.fb, (k, r) => [`Area ${k}`, r.area || ''], (x, y) => x - y],
    ap: [(r) => `${r.fb}.${r.ap}`, (k, r) => [r.ap < 0 ? `Operating level ${r.ap}` : `AP ${r.ap}`, `area ${r.fb}${r.area ? ` · ${r.area}` : ''}`], (x, y) => { const [a1, b1] = x.split('.').map(Number), [a2, b2] = y.split('.').map(Number); return a1 - a2 || b1 - b2; }],
    cabinet: [(r) => r.cabinet || '', (k) => [k ? `Cabinet ${k}` : 'No cabinet', k ? '' : 'not in the signal database extract'], (x, y) => (x ? (y ? x.localeCompare(y) : -1) : y ? 1 : 0)],
    none: [() => '', () => ['All signals', ''], () => 0],
  };
  const addr = (id) => id.split('.').map(Number);
  const SORT = {
    first: (a, b) => a.first - b.first,
    kks: (a, b) => (a.kks || '~').localeCompare(b.kks || '~') || (a.sig || '').localeCompare(b.sig || ''),
    n: (a, b) => b.n - a.n,
    addr: (a, b) => { const x = addr(a.id), y = addr(b.id); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; },
    manual: (a, b) => { const x = manual.indexOf(a.id), y = manual.indexOf(b.id); return (x < 0 ? 1e9 : x) - (y < 0 ? 1e9 : y) || a.first - b.first; },
  };
  async function drawTimeline() {
    clearTimeout(refetch);
    const [a, b] = win;
    if (b - a > MAXW) { tj = null; $('xsvg').innerHTML = '<div class="empty">Six hours or less fit on the timeline. Zoom in on the minimap below.</div>'; $('xtlh').textContent = ''; }
    else { const w0 = [...win], [j, ms] = await get(`/api/soe/timeline?${qs(w0, '&limit=150')}`); if (win[0] !== w0[0] || win[1] !== w0[1]) return; tj = { ...j, ms, a: w0[0], b: w0[1] }; paint(); }
    // minimap: the span the timeline was opened from (or 12 times the window), with the window marked
    const m = ctx && ctx[1] - ctx[0] > (b - a) ? ctx : [Math.max(full()[0], (a + b) / 2 - 6 * (b - a)), Math.min(full()[1], (a + b) / 2 + 6 * (b - a))];
    const [h] = await get(`/api/soe/classhist?${qs(m, '&px=160')}`);
    stacked($('xmini'), h, m, 44, { gap: 0, sqrt: true, sel: win });
    $('xminih').textContent = `Minimap ${fmt(m[0]).slice(0, 16)} – ${fmt(m[1]).slice(0, 16)} UTC: click to move the window there, drag to pick a new window.`;
    $('xmini').dataset.a = m[0]; $('xmini').dataset.b = m[1];
  }
  function paint() {
    const [a, b] = win, box = $('xsvg');
    $('xwin').textContent = `${fmt(a).slice(0, 10)} · ${fmt(a).slice(11, 19)} – ${fmt(b).slice(11, 19)} UTC (${dur(b - a)})`;
    if (!tj) return;
    const [key, head, cmp] = GRP[grpBy];
    const by = new Map(); for (const r of tj.rows) { const k = key(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    const groups = [...by.entries()].sort(([x], [y]) => cmp(x, y)).map(([k, rs]) => [k, rs.sort(SORT[sortBy])]);
    const L = 330, W = Math.max(640, box.clientWidth - 4), RH = 30, GH = 20, top = 26, R = W - 12;
    const H = top + groups.reduce((s, [, rs]) => s + GH + rs.length * RH, 0) + 6;
    const x = (us) => L + ((us / 1000 - a) / (b - a)) * (R - L);
    const step = [0.1, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600, 1800, 3600].map((v) => v * 1000).find((v) => (b - a) / v <= 12) || 3600e3;
    const tf = (t) => (step < 1000 ? `${fmt(t).slice(17, 19)}.${String(t % 1000).padStart(3, '0')}` : step < 60000 ? fmt(t).slice(11, 19) : fmt(t).slice(11, 16));
    const sl = [['kks', 'designation'], ['n', 'changes'], ['first', 'first'], ['addr', 'address']];
    let sx = 8, sorts = sortBy === 'manual' ? '' : `<text x="${sx}" y="${top - 9}" class="d">Sort:</text>`; if (sorts) sx += 34;
    for (const [k, t] of sl) { sorts += `<text x="${sx}" y="${top - 9}" class="sh${sortBy === k ? ' on' : ''}" data-s="${k}" title="Sort the signals of each group">${t}${sortBy === k ? (k === 'n' ? ' ▼' : ' ▲') : ''}</text>`; sx += t.length * 6.3 + 18; }
    if (sortBy === 'manual') sorts += `<text x="${sx}" y="${top - 9}" class="sh on" data-s="manual">own order</text>`;
    let svg = `<svg width="${W}" height="${H}" id="xsv"><defs><clipPath id="xclip"><rect x="${L}" y="0" width="${R - L}" height="${H}"/></clipPath></defs><rect x="${L}" y="0" width="${W - L}" height="${H}" fill="transparent" class="plot"/>${sorts}`;
    for (let t = Math.ceil(a / step) * step; x(t * 1000) <= W - 60; t += step) svg += `<line x1="${x(t * 1000)}" x2="${x(t * 1000)}" y1="${top - 4}" y2="${H}" stroke="#ece6da"/><text x="${x(t * 1000) + 2}" y="${top - 9}" class="d">${tf(t)}</text>`;
    // the part of the window outside the fetched span is greyed until the new data arrives
    if (tj.a > a) svg += `<rect x="${L}" y="${top - 4}" width="${Math.max(0, x(tj.a * 1000) - L)}" height="${H}" fill="#f4f1ea"/>`;
    if (tj.b < b) svg += `<rect x="${x(tj.b * 1000)}" y="${top - 4}" width="${Math.max(0, R - x(tj.b * 1000))}" height="${H}" fill="#f4f1ea"/>`;
    let y = top, bars = '';
    for (const [k, rs] of groups) {
      const [h1, h2] = head(k, rs[0]);
      svg += `<rect x="0" y="${y}" width="${W}" height="${GH}" fill="#ebe6dc"/><text x="8" y="${y + 14}" class="gh">${esc(String(h1))}</text><text x="${14 + String(h1).length * 8}" y="${y + 14}" class="d">${esc(h2 ? `${h2} · ` : '')}${rs.length} signal${rs.length > 1 ? 's' : ''}</text>`;
      y += GH;
      for (const r of rs) {
        const g = r.grp || 'S', segs = []; let st = r.before, from = tj.a * 1000;
        const label = r.kks ? `${r.kks} ${r.sig || ''}`.trim() : r.id;
        let dens = '';
        if (r.dense) { // too many changes to draw one by one: changes per time slot, darker = more changes
          const mx = Math.max(1, ...r.dense.map((d) => d[1])), w = r.slotUs;
          for (const [t0, n, last] of r.dense) {
            if (st === 1 && t0 > from) segs.push([from, t0]);
            dens += `<rect x="${x(t0)}" y="${y + 4}" width="${Math.max(1, x(t0 + w) - x(t0))}" height="${RH - 8}" fill="${COL[g]}" fill-opacity="${(0.2 + 0.8 * Math.log1p(n) / Math.log1p(mx)).toFixed(2)}"/>`;
            st = last; from = t0 + w;
          }
          dens = `<g><title>${esc(label)}: ${r.n.toLocaleString()} changes in this window, too many to draw one by one. Darker means more changes. Zoom in to see each change.</title>${dens}</g>`;
        } else for (const [us, s2] of r.ch) { if (st === 1) segs.push([from, us]); st = s2; from = us; }
        if (st === 1) segs.push([from, tj.b * 1000]);
        svg += `<line x1="0" x2="${W}" y1="${y + RH}" y2="${y + RH}" stroke="#f0ebe0"/><g class="lab" data-id="${r.id}" data-us="${r.first}" data-y="${y}"><rect x="0" y="${y}" width="${L - 6}" height="${RH}" fill="transparent"/>
          <text x="8" y="${y + 13}"><tspan fill="${COL[g]}" font-weight="700">${g}</tspan> ${esc(label)} <tspan class="d">(${r.n})</tspan></text><text x="8" y="${y + 25}" class="sc">${esc((r.descr || '').toUpperCase())}${r.range ? ` · ${esc(r.range.toUpperCase())}` : ''}</text></g>`;
        for (const [s1, s2] of segs) bars += `<rect x="${x(s1)}" y="${y + 7}" width="${Math.max(2, x(s2) - x(s1))}" height="${RH - 14}" rx="2" fill="${FILL[g]}" stroke="${COL[g]}" stroke-width="1"/>`;
        bars += dens;
        for (const [us, s2] of r.ch) bars += `<line x1="${x(us)}" x2="${x(us)}" y1="${y + 4}" y2="${y + RH - 4}" stroke="${s2 ? COL[g] : '#1f3a5f'}" stroke-width="${s2 ? 1.6 : 1}"><title>${esc(label)} ${msf(us)} → ${s2}</title></line>`;
        if (r.before === null) svg += `<text x="${L - 4}" y="${y + 19}" class="d" text-anchor="end">?</text>`;
        y += RH;
      }
    }
    svg += `<g clip-path="url(#xclip)">${bars}</g><line id="xcur" x1="-10" x2="-10" y1="${top - 4}" y2="${H}" stroke="#d32f2f" stroke-width="1.2" pointer-events="none"/><rect id="xsel" x="0" y="0" width="0" height="${H}" fill="rgba(224,123,36,.18)" pointer-events="none"/><line id="xdrop" x1="0" x2="${L}" y1="-10" y2="-10" stroke="#e07b24" stroke-width="3" pointer-events="none"/></svg>`;
    if (tj.rows.length) box.innerHTML = svg;
    else box.innerHTML = '<div class="empty">No events of the chosen classes in this window. Tick more classes above or widen the window.</div>';
    $('xtlh').textContent = tj.rows.length ? `${tj.rows.length}${tj.more ? ' (first 150)' : ''} signals, grouped by ${grpBy === 'cls' ? 'class' : grpBy === 'none' ? 'nothing' : grpBy === 'ap' ? 'automation processor' : grpBy === 'area' ? 'functional area' : 'cabinet'}. (n) is the number of changes in this window. Bar: state 1; coloured stroke: change to 1; navy: change to 0; "?": no earlier state in the archive.${tj.rows.some((r) => r.dense) ? ' Shaded band: a signal changing too often to draw each change (darker = more changes); zoom in to see them.' : ''} Mouse wheel zooms, drag ${dragMode === 'zoom' ? 'across the bars zooms' : 'pans'}; drag a designation up or down to reorder, click it for its card. ${tj.ms} ms` : '';
    bind(L, R, W);
  }
  function bind(L, R) {
    const sv = $('xsv'); if (!sv) return;
    const [a, b] = win, tip = $('xtip'), t = (cx) => a + ((cx - L) / (R - L)) * (b - a);
    let d = null;
    sv.onmousemove = (e) => {
      const r = sv.getBoundingClientRect(), cx = e.clientX - r.left;
      if (cx < L) { tip.classList.add('hidden'); $('xcur').setAttribute('x1', -10); $('xcur').setAttribute('x2', -10); return; }
      $('xcur').setAttribute('x1', cx); $('xcur').setAttribute('x2', cx);
      const tm = t(cx), dt = new Date(tm);
      tip.innerHTML = `${dt.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })}<br><b>${fmt(tm).slice(11, 19)}.${String(Math.floor(tm) % 1000).padStart(3, '0')}</b> UTC`;
      const pr = $('xtl').getBoundingClientRect(); tip.style.left = `${Math.min(e.clientX - pr.left + 12, pr.width - 200)}px`; tip.style.top = `${Math.max(0, e.clientY - pr.top - 50)}px`; tip.classList.remove('hidden');
      if (d != null) { $('xsel').setAttribute('x', Math.min(d, cx)); $('xsel').setAttribute('width', Math.abs(cx - d)); }
    };
    sv.onmouseleave = () => { tip.classList.add('hidden'); };
    sv.onmousedown = (e) => {
      const r = sv.getBoundingClientRect(), cx = e.clientX - r.left;
      const lab = e.target.closest('.lab');
      if (lab) return rowDrag(e, lab);
      if (cx < L) return;
      e.preventDefault();
      if (dragMode === 'zoom') { d = cx; return; }
      const x0 = e.clientX, w0 = [...win]; let raf = 0;
      const mv = (ev) => { win = clampWin([w0[0] - ((ev.clientX - x0) / (R - L)) * (w0[1] - w0[0]), w0[1] - ((ev.clientX - x0) / (R - L)) * (w0[1] - w0[0])]); if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); };
      const up = () => { window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up); drawTimeline(); };
      window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
    };
    sv.onmouseup = (e) => { if (d == null) return; const cx = e.clientX - sv.getBoundingClientRect().left, d0 = d; d = null;
      if (Math.abs(cx - d0) > 5) { win = clampWin([t(Math.min(cx, d0)), t(Math.max(cx, d0))]); drawTimeline(); } };
  }
  // drag a label row up or down: a manual order (click without moving still opens the card)
  function rowDrag(e, lab) {
    e.preventDefault(); moved = false;
    const sv = $('xsv'), y0 = e.clientY, ys = [...sv.querySelectorAll('.lab')].map((g) => [g.dataset.id, Number(g.dataset.y)]);
    const top = sv.getBoundingClientRect().top;
    let to = -1;
    const mv = (ev) => {
      if (Math.abs(ev.clientY - y0) < 5 && !moved) return; moved = true;
      const yy = ev.clientY - top; to = ys.findIndex(([, y]) => yy < y + 15); if (to < 0) to = ys.length;
      const ly = to < ys.length ? ys[to][1] : ys[ys.length - 1][1] + 30; $('xdrop').setAttribute('y1', ly); $('xdrop').setAttribute('y2', ly);
    };
    const up = () => {
      window.removeEventListener('mousemove', mv); window.removeEventListener('mouseup', up);
      if (!moved) { card(lab.dataset.id, Number(lab.dataset.us)); return; }
      const ids = ys.map(([id]) => id), from = ids.indexOf(lab.dataset.id);
      ids.splice(to > from ? to - 1 : to, 0, ...ids.splice(from, 1));
      manual = [...ids, ...manual.filter((x) => !ids.includes(x))]; sortBy = 'manual'; paint();
    };
    window.addEventListener('mousemove', mv); window.addEventListener('mouseup', up);
  }
  $('xsvg').addEventListener('click', (e) => { const s = e.target.closest('.sh'); if (s) { sortBy = s.dataset.s; paint(); } });
  $('xsvg').addEventListener('wheel', (e) => {
    const sv = $('xsv'); if (!sv || !tj) return;
    const r = sv.getBoundingClientRect(), cx = e.clientX - r.left, L = 330, R = r.width - 12; if (cx < L) return;
    e.preventDefault();
    const f = (cx - L) / (R - L), [a, b] = win, tm = a + f * (b - a), w = (b - a) * (e.deltaY > 0 ? 1.25 : 0.8);
    win = clampWin([tm - f * w, tm - f * w + w]); paint(); later();
  }, { passive: false });
  pick($('xmini'), () => [Number($('xmini').dataset.a), Number($('xmini').dataset.b)], (t, t2) => {
    const w = win[1] - win[0]; animate(clampWin(t2 ? [t, t2] : [t - w / 2, t + w / 2]));
  });
  // smooth moves: paint the in-between windows from the cache, then fetch
  function animate(target) {
    if (!tj) { win = target; drawTimeline(); return; }
    const w0 = [...win], t0 = performance.now(), D = 200;
    const step = (now) => { const k = Math.min(1, (now - t0) / D), e = k * (2 - k);
      win = [Math.round(w0[0] + (target[0] - w0[0]) * e), Math.round(w0[1] + (target[1] - w0[1]) * e)]; paint();
      if (k < 1) requestAnimationFrame(step); else drawTimeline(); };
    requestAnimationFrame(step);
  }
  const shift = (f) => { const w = win[1] - win[0]; animate(clampWin([win[0] + f * w, win[1] + f * w])); };
  $('xearlier').onclick = () => shift(-0.5); $('xlater').onclick = () => shift(0.5);
  $('xout').onclick = () => { const c = (win[0] + win[1]) / 2, w = Math.min((win[1] - win[0]) * 2, MAXW); animate(clampWin([c - w / 2, c + w / 2])); };
  $('xgrp').onchange = () => { grpBy = $('xgrp').value; paint(); };
  const segm = (m) => { dragMode = m; $('xdz').classList.toggle('on', m === 'zoom'); $('xdp').classList.toggle('on', m === 'pan'); paint(); };
  $('xdz').onclick = () => segm('zoom'); $('xdp').onclick = () => segm('pan');
  document.addEventListener('keydown', (e) => {
    if ($('exmain').classList.contains('hidden') || view !== 'tl' || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey) return;
    const w = win[1] - win[0], c = (win[0] + win[1]) / 2;
    if (e.key === 'ArrowLeft') shift(-0.25); else if (e.key === 'ArrowRight') shift(0.25);
    else if (e.key === '+' || e.key === '=') animate(clampWin([c - w * 0.35, c + w * 0.35])); else if (e.key === '-') animate(clampWin([c - w * 0.7, c + w * 0.7])); else return;
    e.preventDefault();
  });
  $('xsave').onclick = () => {
    const title = prompt('Title of this study, for example "G1 - Generator trip 30 July 2014"', `Study ${fmt(win[0]).slice(0, 16)}`); if (!title) return;
    const note = prompt('Note: what you found (optional)', '') || '';
    const s = studies(); s.unshift({ title, note, from: win[0], to: win[1], q: $('xq').value.trim(), on: { ...on }, sortBy, grpBy, manual: sortBy === 'manual' ? manual : [], saved: Date.now() });
    localStorage.setItem(storeKey(), JSON.stringify(s.slice(0, 200)));
    $('xsave').textContent = 'Saved'; setTimeout(() => { $('xsave').textContent = 'Save study'; }, 1500);
  };
  const restore = (x) => { sortBy = x.sortBy || 'first'; grpBy = x.grpBy || 'cls'; manual = x.manual || []; $('xgrp').value = grpBy; };

  // signal card: whole-archive history coloured by class and the signal's place in the system
  async function card(id, us) {
    const c = $('xcard'), [a, b] = full();
    const [[t], [h]] = await Promise.all([get(`/api/tag?tag=${id}`), get(`/api/soe/classhist?from=${a}&to=${b}&px=120&q=${id}&cls=0`)]);
    const total = ORDER.reduce((s, g) => s + h[g].reduce((x, y) => x + y, 0), 0), g = t.grp || 'S';
    const [fb, ap, inst, ea] = id.split('.');
    const label = t.kks ? `${t.kks} ${t.sig || ''}`.trim() : id;
    const lines = [
      ['Message class', `${t.cls || '–'} (${t.clsText || 'none'})`],
      ['Text for state 1', t.range || '–'],
      ['Functional area', `${fb}${t.area ? ` · ${t.area}` : ''}`],
      ['Automation processor', Number(ap) < 0 ? `${ap} (computed at the operating level)` : `AP ${ap}`],
      ['Cabinet and slot', t.cabinet ? `${t.cabinet} ${t.slot || ''}` : 'not in the signal database extract'],
      ['Block instance and I/O number', `${inst} · ${ea}`],
      ['Block type and data type', `${t.blockType ?? '–'}${t.blockName ? ` ${t.blockName}` : ''} · ${t.dataType || '–'}`],
    ];
    if (t.derived) lines.unshift(['Name', `from the block instance: the signal database extract does not list this signal; ${/^#/.test(t.sig || '') ? `output ${ea} has no connector name` : `connector ${t.sig}`}`]);
    c.innerHTML = `<button class="alt x" id="xcx">Close</button><h3>${esc(label)} <span>(${id})</span></h3><div class="hint">${esc(t.descr || 'no description in the signal database extract')}${t.derived ? ' (text of the block instance)' : ''}</div>
      <div class="big" style="color:${COL[g]}">${total.toLocaleString()}×</div><div class="hint">state changes over the whole archive, ${fmt(a).slice(0, 10)} – ${fmt(b).slice(0, 10)}</div>
      <div id="xcbars" class="bars"></div><div class="xaxis2"><span>${fmt(a).slice(0, 10)}</span><span>${fmt(b).slice(0, 10)}</span></div>
      <div class="hint" style="margin:4px 0 8px">A signal that changes once at a trip differs from one that has been changing for years.</div>
      ${lines.map(([k, v]) => `<div class="kv"><span>${k}</span><b>${esc(String(v))}</b></div>`).join('')}
      <div style="margin-top:10px;display:flex;gap:8px;flex-wrap:wrap"><button class="alt" id="xcchart">Chart 20 minutes around this event</button><button class="alt" id="xclist">Timeline of this signal only</button></div>`;
    c.classList.remove('hidden'); $('xdim').classList.remove('hidden');
    const saved = { ...on }; ORDER.forEach((k) => { on[k] = true; });
    stacked($('xcbars'), h, [a, b], 90, { gap: 1 }); Object.assign(on, saved);
    const close = () => { c.classList.add('hidden'); $('xdim').classList.add('hidden'); };
    $('xcx').onclick = close; $('xdim').onclick = close;
    $('xcchart').onclick = () => { close(); const tm = us / 1000; $('tabSig').click(); window.av.openTag(id, tm - 10 * 60000, tm + 10 * 60000); };
    $('xclist').onclick = () => { close(); $('xq').value = id; on.S = true; legend(); drawTimeline(); };
  }

  const pre = new URLSearchParams(location.search);
  window.addEventListener('av-info', () => { if (pre.get('view') === 'explorer') showTab(); });
  window.avExplorer = { go, card, showTab, setHome(r) { home = r; }, get win() { return win; } }; // for tests and screenshots
})();
