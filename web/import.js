// Plants and import tab: the plants in the data folder (switch between them) and the import of an archive disk copy and
// a signal database extract, in the browser. The decoding runs on this computer in the viewer's own program.
(() => {
  const $ = (id) => document.getElementById(id);
  const { get, esc } = window.av;
  const post = async (u, body) => {
    const r = await fetch(u, { method: 'POST', headers: { 'x-av': '1', 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    const j = await r.json().catch(() => ({ error: r.statusText })); if (!r.ok) throw new Error(j.error); return j;
  };
  const others = ['evside', 'evmain', 'sigside', 'sigmain', 'exmain', 'stmain'];
  const show = () => {
    for (const id of others) $(id).classList.add('hidden');
    $('immain').classList.remove('hidden');
    for (const id of ['tabSig', 'tabEv', 'tabEx', 'tabSt']) $(id).classList.remove('on');
    $('tabIm').classList.add('on');
    refresh();
  };
  $('tabIm').onclick = show;
  for (const id of ['tabSig', 'tabEv', 'tabEx']) $(id).addEventListener('click', () => { $('immain').classList.add('hidden'); $('tabIm').classList.remove('on'); });
  window.av.showImport = show;

  const mb = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)} GB` : `${n} MB`);
  async function refresh() {
    const [j] = await get('/api/plants');
    $('imdir').textContent = j.dataDir;
    $('implants').innerHTML = j.plants.map((p) => `<div class="it${p.current ? ' cur' : ''}"><b>${esc(p.name)}</b>
      <span>${p.files} archive file${p.files === 1 ? '' : 's'} · ${mb(p.mb)} · ${p.names ? 'with signal names' : 'no signal names yet'}</span>
      ${p.current ? '<em>open now</em>' : `<button class="alt" data-open="${esc(p.name)}">Open</button>`}</div>`).join('')
      || '<div class="hint">No plant yet. Import an archive below.</div>';
    if (!$('implant').value && j.plants.length) $('implant').placeholder = `for example ${j.plants.find((p) => p.current)?.name || j.plants[0].name}`;
    progress(j.job);
    if (j.job.state === 'running') poll();
  }
  $('implants').onclick = async (e) => {
    const b = e.target.closest('[data-open]'); if (!b) return;
    b.disabled = true; b.textContent = 'Opening…';
    try { await post(`/api/plant?name=${encodeURIComponent(b.dataset.open)}`); location.href = '/?view=explorer'; }
    catch (err) { alert(err.message); b.disabled = false; b.textContent = 'Open'; }
  };
  const choose = async (what, input) => {
    const btn = what === 'names' ? $('imchn') : $('imchs');
    btn.disabled = true;
    try {
      const r = await post(`/api/choose?what=${what}`);
      if (r.noDialog) $('immsg').textContent = 'This computer has no folder dialog: type or paste the folder path into the field.';
      else if (r.path) { input.value = r.path; if (what === 'disk' && !$('implant').value) $('implant').value = guess(r.path); }
    } catch (e) { $('immsg').textContent = e.message; }
    btn.disabled = false;
  };
  // a plant name from the folder path: the folder above the disk folder (d1001, MOD123 ...) if that looks like a plant
  const guess = (p) => {
    const parts = p.replace(/[\\/]+$/, '').split(/[\\/]/);
    const pick = parts.reverse().find((x) => x && !/^(d\d+|tav\d+|mod\d*|disk\w*|l_proz)$/i.test(x)) || 'plant';
    return pick.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'plant';
  };
  $('imchs').onclick = () => choose('disk', $('imsrc'));
  $('imchn').onclick = () => choose('names', $('imnames'));
  $('imsrc').onchange = () => { if (!$('implant').value && $('imsrc').value) $('implant').value = guess($('imsrc').value); };
  $('imgo').onclick = async () => {
    $('immsg').textContent = '';
    try { progress(await post('/api/import', { src: $('imsrc').value.trim(), names: $('imnames').value.trim(), plant: $('implant').value.trim() })); poll(); }
    catch (e) { $('immsg').textContent = e.message; }
  };
  $('imstop').onclick = () => post('/api/import/stop').catch(() => {});
  let timer = null;
  const poll = () => { clearTimeout(timer); timer = setTimeout(async () => { const [j] = await get('/api/import'); progress(j); if (j.state === 'running') poll(); else refresh(); }, 1000); };
  function progress(j) {
    const run = j.state === 'running';
    $('imgo').disabled = run; $('imstop').classList.toggle('hidden', !run);
    $('improg').classList.toggle('hidden', j.state === 'idle');
    const pct = j.total ? Math.min(100, Math.round((j.done / j.total) * 100)) : j.state === 'done' ? 100 : 0;
    $('imbar').style.width = `${pct}%`;
    $('imbar').style.background = j.state === 'failed' ? '#b3261e' : j.state === 'done' ? '#2e7d32' : 'var(--orange)';
    $('imstate').innerHTML = j.state === 'done'
      ? `${j.total && j.skipped === j.total ? `Nothing new: all ${j.total} archive files were already in plant <b>${esc(j.plant)}</b>.` : `Plant <b>${esc(j.plant)}</b> imported in ${j.seconds} s${j.skipped ? `; ${j.skipped} of ${j.total} archive files were already imported and skipped` : ''}.`} <button id="imopen">Open ${esc(j.plant)}</button>`
      : j.state === 'failed' ? `Import stopped: ${esc(j.step)}`
        : `${esc(j.plant || '')}: ${esc(j.step)}${j.total ? ` · ${j.done} of ${j.total} archive files${j.skipped ? ` (${j.skipped} already imported)` : ''}` : ''} · ${j.seconds} s`;
    $('imlog').textContent = (j.lines || []).join('\n');
    $('imlog').scrollTop = 1e9;
    if ($('imopen')) $('imopen').onclick = () => { location.href = '/?view=explorer'; };
  }
})();
