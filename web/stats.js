// Statistics tab: which signals, areas, APs, cabinets, block types, signal groups or classes change the most.
// Pareto chart (bars in descending order, cumulative share, 80 % line) and a sortable table; click a row to look closer.
(() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, get, esc } = window.av;
  const BY = { signal: 'Signal', area: 'Functional area', ap: 'Automation processor', cabinet: 'Cabinet', block: 'Block type', group: 'Signal group', cls: 'Message class' };
  const CLS = { A: 'alarm', W: 'warning', T: 'tolerance', F: 'fault', P: 'operator action', S: 'signal change' };
  const DRILL = { area: 'fb', ap: 'apn', cabinet: 'cab', block: 'blk', group: 'group', cls: 'cg' };
  let win = null, loaded = false, data = null, sortCol = 'c', sortDir = -1, drill = null;
  const full = () => [window.av.info.from, window.av.info.to];
  const others = ['evside', 'evmain', 'sigside', 'sigmain', 'exmain', 'immain'];
  const show = () => {
    for (const id of others) $(id).classList.add('hidden');
    $('stmain').classList.remove('hidden');
    for (const id of ['tabSig', 'tabEv', 'tabEx', 'tabIm']) $(id).classList.remove('on');
    $('tabSt').classList.add('on');
    if (!loaded) { loaded = true; refresh(); }
  };
  $('tabSt').onclick = show;
  for (const id of ['tabSig', 'tabEv', 'tabEx', 'tabIm']) $(id).addEventListener('click', () => { $('stmain').classList.add('hidden'); $('tabSt').classList.remove('on'); });
  const qs = () => { const [a, b] = win || full(); return `from=${a}&to=${b}&q=${encodeURIComponent($('sq').value.trim())}&cls=${$('scls').value}${drill ? `&${drill.k}=${encodeURIComponent(drill.v)}` : ''}`; };

  async function refresh() {
    const [a, b] = win || full();
    $('sfrom').value = fmt(a).replace(' ', 'T'); $('sto').value = fmt(b).replace(' ', 'T');
    const by = $('sby').value;
    $('scount').textContent = 'counting…';
    const [j, ms] = await get(`/api/soe/stats?${qs()}&by=${by}`);
    const days = Math.max((b - a) / 86400e3, 1 / 24);
    const sum = j.rows.reduce((s, r) => s + r[3], 0), base = by === 'group' ? sum : j.total; // a signal can sit in several groups
    let cum = 0;
    data = { by, total: j.total, signals: j.signals, base, rows: j.rows.map(([k, lab, descr, c, c1, nsig, first, last], i) => {
      cum += c;
      if (by === 'cls') { descr = CLS[k] || ''; lab = k; }
      return { rank: i + 1, k, lab: lab || k, descr: descr || '', c, c1, nsig, share: base ? c / base : 0, cum: base ? cum / base : 0, day: c / days, first, last };
    }) };
    $('scount').textContent = `${j.total.toLocaleString()} binary state changes of ${j.signals.toLocaleString()} signals in this window · ${ms} ms`;
    pareto(); table();
  }

  function pareto() {
    const box = $('spareto'), rows = data.rows.slice(0, 40);
    if (!rows.length) { box.innerHTML = '<div class="empty">No binary events match.</div>'; $('sparh').textContent = ''; return; }
    const W = Math.max(600, box.clientWidth - 2), H = 360, L = 62, R = 46, T = 14, B = 150, pw = W - L - R, ph = H - T - B;
    const max = rows[0].c, bw = pw / rows.length;
    const y = (v) => T + ph - (v / max) * ph, yc = (f) => T + ph - f * ph;
    let s = `<svg width="${W}" height="${H}">`;
    for (let i = 0; i <= 4; i++) { const v = (max * i) / 4; s += `<line x1="${L}" x2="${L + pw}" y1="${y(v)}" y2="${y(v)}" stroke="#eee"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v).toLocaleString()}</text><text x="${L + pw + 6}" y="${yc(i / 4) + 4}">${i * 25} %</text>`; }
    s += `<line x1="${L}" x2="${L + pw}" y1="${yc(0.8)}" y2="${yc(0.8)}" stroke="#b3261e" stroke-dasharray="5 4"/><text x="${L + pw - 4}" y="${yc(0.8) + 13}" text-anchor="end" style="fill:#b3261e">80 %</text>`;
    rows.forEach((r, i) => {
      const x = L + i * bw;
      s += `<rect x="${x + 1}" y="${y(r.c)}" width="${Math.max(1, bw - 2)}" height="${T + ph - y(r.c)}" fill="#1f3a5f" data-i="${i}" style="cursor:pointer"><title>${esc(r.lab)} ${esc(r.descr)}: ${r.c.toLocaleString()} changes, ${(r.share * 100).toFixed(1)} %</title></rect>`;
      // full names under the bars (the longest designations of the extract fit); only very long labels are shortened
      const t = r.lab.length > 24 ? `${r.lab.slice(0, 23)}…` : r.lab;
      s += `<text transform="translate(${x + bw / 2 + 3},${T + ph + 8}) rotate(-60)" text-anchor="end" style="font-size:${bw < 18 ? 9 : 10.5}px">${esc(t)}</text>`;
    });
    s += `<polyline fill="none" stroke="#e07b24" stroke-width="2" points="${rows.map((r, i) => `${L + i * bw + bw / 2},${yc(r.cum)}`).join(' ')}"/>`;
    s += rows.map((r, i) => `<circle cx="${L + i * bw + bw / 2}" cy="${yc(r.cum)}" r="2.5" fill="#e07b24"/>`).join('');
    s += `<text x="${L}" y="${H - 4}">state changes per ${BY[data.by].toLowerCase()} (bars, left) · cumulative share (orange line, right)</text></svg>`;
    box.innerHTML = s;
    const k80 = data.rows.findIndex((r) => r.cum >= 0.8);
    $('sparh').textContent = `${rows.length < data.rows.length ? `Top ${rows.length} of ${data.rows.length} shown in the chart. ` : ''}${k80 >= 0 ? `${k80 + 1} ${k80 ? `${BY[data.by].toLowerCase()}s` : BY[data.by].toLowerCase()} cause 80 % of the changes.` : 'The listed rows cause less than 80 % of the changes.'}${data.by === 'group' ? ' A signal can belong to several groups, so the shares refer to the sum over the groups.' : ''} Click a bar or a row to look closer.`;
  }

  const COLS = [['rank', 'Rank', 'n'], ['lab', null], ['descr', 'Description'], ['c', 'Changes', 'n'], ['share', 'Share', 'n'], ['cum', 'Cumulative', 'n'], ['c1', 'To 1', 'n'], ['nsig', 'Signals', 'n'], ['day', 'Per day', 'n'], ['first', 'First (UTC)'], ['last', 'Last (UTC)']];
  function table() {
    const rows = [...data.rows].sort((a, b) => { const x = a[sortCol], y = b[sortCol]; return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sortDir; });
    const pct = (f) => `${(f * 100).toFixed(1)} %`;
    $('stable').innerHTML = `${drill ? `<div class="bar"><span class="hint">Only ${esc(drill.label)}</span><button class="alt" id="sdx">✕ Show all again</button></div>` : ''}<table><tr>${COLS.map(([k, t]) => `<th data-k="${k}" class="${k === sortCol ? 'on' : ''}">${t || BY[data.by]}${k === sortCol ? (sortDir > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr>${rows.map((r) => `<tr data-i="${r.rank - 1}"><td class="n">${r.rank}</td><td class="l">${esc(r.lab)}</td><td>${esc(r.descr)}</td><td class="n">${r.c.toLocaleString()}</td><td class="n">${pct(r.share)}</td><td class="n">${pct(r.cum)}</td><td class="n">${r.c1.toLocaleString()}</td><td class="n">${r.nsig.toLocaleString()}</td><td class="n">${r.day >= 10 ? Math.round(r.day).toLocaleString() : r.day.toFixed(1)}</td><td>${r.first}</td><td>${r.last}</td></tr>`).join('')}</table>`;
    if (drill) $('sdx').onclick = () => { drill = null; refresh(); };
  }
  $('stable').onclick = (e) => {
    const th = e.target.closest('th');
    if (th) { const k = th.dataset.k; if (k === sortCol) sortDir = -sortDir; else { sortCol = k; sortDir = ['lab', 'descr', 'first', 'last', 'rank'].includes(k) ? 1 : -1; } table(); return; }
    const tr = e.target.closest('tr[data-i]'); if (tr) open(data.rows[Number(tr.dataset.i)]);
  };
  $('spareto').onclick = (e) => { const r = e.target.closest('rect[data-i]'); if (r) open(data.rows[Number(r.dataset.i)]); };
  // a signal opens its card in the explorer; anything else narrows the statistics to the signals in it
  function open(r) {
    if (data.by === 'signal') { $('tabEx').click(); window.avExplorer.card(r.k, Date.parse(`${r.first.replace(' ', 'T')}Z`) * 1000); return; }
    drill = { k: DRILL[data.by], v: r.k, label: `${BY[data.by].toLowerCase()} ${r.lab}${r.descr ? ` (${r.descr})` : ''}` };
    $('sby').value = 'signal'; sortCol = 'c'; sortDir = -1; refresh();
  }
  $('sby').onchange = () => { sortCol = 'c'; sortDir = -1; refresh(); };
  $('scls').onchange = () => refresh();
  let deb; $('sq').oninput = () => { clearTimeout(deb); deb = setTimeout(refresh, 300); };
  $('sapply').onclick = () => { const a = Date.parse($('sfrom').value + 'Z'), b = Date.parse($('sto').value + 'Z'); if (a < b) { win = [a, b]; refresh(); } };
  $('sfull').onclick = () => { win = null; refresh(); };
  $('scsv').onclick = () => {
    if (!data) return;
    const q = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['rank', data.by, 'description', 'changes', 'share', 'cumulative', 'to_1', 'signals', 'per_day', 'first_utc', 'last_utc', 'key'].join(',')]
      .concat(data.rows.map((r) => [r.rank, q(r.lab), q(r.descr), r.c, r.share.toFixed(5), r.cum.toFixed(5), r.c1, r.nsig, r.day.toFixed(2), r.first, r.last, q(r.k)].join(',')));
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
    a.download = `statistics-${data.by}-${window.av.info.plant}.csv`; a.click();
  };
  window.addEventListener('resize', () => { if (data && !$('stmain').classList.contains('hidden')) pareto(); });
  const pre = new URLSearchParams(location.search);
  window.addEventListener('av-info', () => { if (pre.get('view') === 'stats') { if (pre.get('by')) $('sby').value = pre.get('by'); show(); } });
  window.avStats = { show, refresh }; // for tests and screenshots
})();
