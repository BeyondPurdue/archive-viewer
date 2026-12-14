// Reports tab: values of up to 40 signals per time step (minute, hour, shift, day), as a table to read, print or save as
// CSV. Layouts (signals, statistics, step, period) can be saved in the plant's data folder.
(() => {
  const $ = (id) => document.getElementById(id);
  const { fmt, get, esc, postJ } = window.av;
  const STAT = { avg: 'average', min: 'minimum', max: 'maximum', first: 'value at start', last: 'value at end', chg: 'state changes', on: 'time in state 1' };
  const AN = ['avg', 'min', 'max', 'first', 'last'], BI = ['chg', 'on', 'last'];
  const MAX = 40;
  let items = [], meta = {}, result = null, layoutId = null, loaded = false;
  const full = () => [window.av.info.from, window.av.info.to];
  const setPeriod = (a, b) => { $('rfrom').value = fmt(a).replace(' ', 'T'); $('rto').value = fmt(b).replace(' ', 'T'); };
  const period = () => [Date.parse($('rfrom').value + 'Z'), Date.parse($('rto').value + 'Z')];

  async function info(id) {
    if (meta[id]) return meta[id];
    const n = window.av.names[id];
    if (n && n.bin !== undefined) return (meta[id] = { kks: n.kks, sig: n.sig, descr: n.descr, unit: n.unit, bin: n.bin });
    const [t] = await get(`/api/tag?tag=${id}`);
    return (meta[id] = { kks: t.kks, sig: t.sig, descr: t.descr, unit: t.unit, bin: !!t.bin });
  }
  async function add(ids) {
    for (const id of ids) {
      if (items.length >= MAX) { alert(`A report holds up to ${MAX} signals.`); break; }
      if (items.some((x) => x.id === id)) continue;
      const m = await info(id); items.push({ id, stat: m.bin ? 'chg' : 'avg' });
    }
    list();
  }
  function list() {
    $('rn').textContent = `${items.length} of up to ${MAX}`;
    $('rlist').innerHTML = items.map((x, i) => { const m = meta[x.id] || {};
      return `<div class="it"><b>${esc(m.kks ? `${m.kks} ${m.sig || ''}` : x.id)}</b><span>${esc(m.descr || '')}${m.unit && !m.bin ? ` [${esc(m.unit)}]` : ''}${m.bin ? ' · binary' : ''}</span>
        <select data-i="${i}">${(m.bin ? BI : AN).map((k) => `<option value="${k}"${k === x.stat ? ' selected' : ''}>${STAT[k]}</option>`).join('')}</select>
        <button class="alt" data-up="${i}" title="Move up"${i ? '' : ' disabled'}>▲</button><button class="alt" data-rm="${i}" title="Remove">✕</button></div>`; }).join('')
      || '<div class="hint">No signals yet. Take the selection of the Signals tab, add a signal group, or search below.</div>';
  }
  $('rlist').onchange = (e) => { const s = e.target.closest('select[data-i]'); if (s) items[Number(s.dataset.i)].stat = s.value; };
  $('rlist').onclick = (e) => {
    const up = e.target.closest('[data-up]'), rm = e.target.closest('[data-rm]');
    if (up) { const i = Number(up.dataset.up); [items[i - 1], items[i]] = [items[i], items[i - 1]]; list(); }
    if (rm) { items.splice(Number(rm.dataset.rm), 1); list(); }
  };
  $('rsel').onclick = () => { const s = window.av.selection; if (!s.length) return alert('No signals are selected on the Signals tab.'); add(s); };
  $('rgrp').onchange = async () => {
    const gid = $('rgrp').value; $('rgrp').value = ''; if (!gid) return;
    const [g] = await get(`/api/group?gid=${encodeURIComponent(gid)}`);
    if (!$('rname').value) $('rname').value = `${g.name}${g.text ? ` · ${g.text}` : ''}`;
    add(g.members.map((m) => m.id));
  };
  let deb;
  $('rq').oninput = () => { clearTimeout(deb); deb = setTimeout(async () => {
    const q = $('rq').value.trim(); if (!q) { $('rhits').classList.add('hidden'); return; }
    const [j] = await get(`/api/tags?q=${encodeURIComponent(q)}&limit=15&named=1`);
    $('rhits').innerHTML = j.rows.map((r) => { const id = r.slice(0, 4).join('.');
      meta[id] = { kks: r[10], sig: r[11], descr: r[12], unit: r[13], bin: r[6] === -3 };
      return `<div data-id="${id}"><b>${esc(`${r[10]} ${r[11] || ''}`)}</b> <span>${esc(r[12] || '')}${r[6] === -3 ? ' · binary' : r[13] ? ` [${esc(r[13])}]` : ''}</span></div>`; }).join('')
      || '<div class="hint">No named signal matches.</div>';
    $('rhits').classList.remove('hidden');
  }, 200); };
  $('rhits').onclick = (e) => { const d = e.target.closest('[data-id]'); if (!d) return; add([d.dataset.id]); $('rq').value = ''; $('rhits').classList.add('hidden'); };
  document.addEventListener('click', (e) => { if (!e.target.closest('#rhits') && e.target.id !== 'rq') $('rhits').classList.add('hidden'); });
  $('rall').onclick = () => setPeriod(...full());
  $('rday').onclick = () => { const b = full()[1]; setPeriod(Math.max(full()[0], b - 86400e3), b); };
  $('rweek').onclick = () => { const b = full()[1]; setPeriod(Math.max(full()[0], b - 7 * 86400e3), b); };

  const num = (x, stat) => {
    if (x == null) return '';
    if (stat === 'chg') return Math.round(x).toLocaleString();
    if (stat === 'on') return `${(x * 100).toFixed(1)} %`;
    const a = Math.abs(x);
    return a >= 1000 ? Math.round(x).toLocaleString() : a >= 100 ? x.toFixed(1) : a >= 1 ? x.toFixed(2) : x.toFixed(3);
  };
  const tlabel = (t, step) => { const s = fmt(t); return step >= 86400e3 ? s.slice(0, 10) : step >= 60e3 ? s.slice(0, 16) : s; };
  async function run() {
    if (!items.length) return alert('Add at least one signal.');
    const [a, b] = period(); if (!(b > a)) return alert('The period must end after it starts.');
    const step = Number($('rstep').value);
    $('rout').innerHTML = '<div class="empty">Working…</div>';
    try {
      const [j, ms] = await get(`/api/report?tags=${items.map((x) => x.id).join(',')}&stats=${items.map((x) => x.stat).join(',')}&from=${a}&to=${b}&step=${step}`);
      result = { ...j, name: $('rname').value.trim() || 'Report', created: Date.now(), ms };
      render();
    } catch (e) { $('rout').innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
  }
  function render() {
    const r = result, stepTxt = $('rstep').selectedOptions[0].textContent.replace(/ \(.*\)/, '');
    const head = r.cols.map((c) => `<th><b>${esc(c.kks ? `${c.kks} ${c.sig || ''}` : c.id)}</b><br>${esc(c.descr || '')}${c.unit && !c.bin ? `<br>[${esc(c.unit)}]` : ''}<br><i>${STAT[c.stat]}</i></th>`).join('');
    const rows = r.t.map((t, i) => `<tr><td>${tlabel(t, r.step)}</td>${r.cols.map((c) => `<td class="n">${num(c.v[i], c.stat)}</td>`).join('')}</tr>`).join('');
    const tot = `<tr class="tot"><td>Whole period</td>${r.cols.map((c) => `<td class="n">${num(c.total, c.stat)}</td>`).join('')}</tr>`;
    $('rout').innerHTML = `<div class="rhead"><h2>${esc(r.name)}</h2><div class="hint">Plant ${esc(r.plant)} · ${fmt(r.from)} – ${fmt(r.to)} UTC · step ${esc(stepTxt)} · ${r.t.length.toLocaleString()} rows · ${r.cols.length} signals · created ${fmt(r.created)} UTC</div></div>
      <div class="wrap"><table><tr><th>Time (UTC), start of step</th>${head}</tr>${rows}${tot}</table></div>
      <div class="rprintfoot">Archive Viewer · values read from decoded copies of the plant's archive disks · ${r.cols.some((c) => c.missing) ? 'some signals are not in this archive · ' : ''}${fmt(r.created)} UTC</div>`;
  }
  $('rgo').onclick = run;
  $('rprint').onclick = () => { if (!result) return alert('Create the report first.'); window.print(); };
  $('rcsv').onclick = () => {
    if (!result) return alert('Create the report first.');
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`, r = result;
    const lines = [['time_utc', ...r.cols.map((c) => q(`${c.kks || c.id} ${c.sig || ''} ${STAT[c.stat]}${c.unit && !c.bin ? ` [${c.unit}]` : ''}`.trim()))].join(','),
      ['description', ...r.cols.map((c) => q(c.descr || ''))].join(','),
      ...r.t.map((t, i) => [fmt(t), ...r.cols.map((c) => (c.v[i] == null ? '' : c.v[i]))].join(',')),
      ['whole_period', ...r.cols.map((c) => (c.total == null ? '' : c.total))].join(',')];
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([`\ufeff${lines.join('\r\n')}\r\n`], { type: 'text/csv' }));
    a.download = `${r.name.replace(/[^A-Za-z0-9 _.-]/g, '').trim() || 'report'} - ${r.plant}.csv`; a.click();
  };
  async function saved() {
    const [j] = await get('/api/myreports');
    $('rsaved').innerHTML = j.rows.map((x) => `<div class="it"><a data-open="${esc(x.id)}">${esc(x.name)}</a><span class="hint">${x.tags.length} signals</span><button class="alt" data-del="${esc(x.id)}" title="Delete this layout">✕</button></div>`).join('')
      || '<div class="hint">None yet. Save layout keeps the signals, statistics, step and period of this report.</div>';
    return j.rows;
  }
  $('rsave').onclick = async () => {
    try {
      const [a, b] = period();
      const x = await postJ('/api/myreports', { id: layoutId || undefined, name: $('rname').value.trim(), tags: items, step: Number($('rstep').value), from: a, to: b });
      layoutId = x.id; saved();
    } catch (e) { alert(e.message); }
  };
  $('rsaved').onclick = async (e) => {
    const o = e.target.closest('[data-open]'), d = e.target.closest('[data-del]');
    if (d) { if (confirm('Delete this saved layout?')) { await postJ(`/api/myreports/delete?id=${d.dataset.del}`); if (layoutId === d.dataset.del) layoutId = null; saved(); } return; }
    if (!o) return;
    const x = (await saved()).find((r) => r.id === o.dataset.open); if (!x) return;
    layoutId = x.id; $('rname').value = x.name; items = [];
    for (const t of x.tags) { await info(t.id); items.push({ ...t }); }
    $('rstep').value = String(x.step); if (x.from && x.to) setPeriod(x.from, x.to); list(); run();
  };
  async function groups() {
    const [j] = await get('/api/groups');
    $('rgrp').innerHTML = `<option value="">Add a signal group…</option>${j.rows.map(([gid, kks, sig, text, n, found, own]) => `<option value="${esc(gid)}">${own ? 'Your group: ' : ''}${esc(`${kks || ''} ${sig || ''}`.trim())}${text ? ` · ${esc(text)}` : ''} (${found})</option>`).join('')}`;
  }
  window.addEventListener('av-tab', (e) => {
    if (e.detail !== 'tabRe') return;
    if (!loaded) { loaded = true; setPeriod(...full()); list(); saved(); }
    groups();
  });
  window.avReports = { add, run, get items() { return items; } };
})();
