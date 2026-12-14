// Tabs: which sections each tab shows. Loaded last, so it has the final word after each tab's own handler.
(() => {
  const $ = (id) => document.getElementById(id);
  const MAP = { tabSig: ['sigside', 'sigmain'], tabEv: ['evside', 'evmain'], tabEx: ['exmain'], tabSt: ['stmain'], tabRe: ['remain'],
    tabRg: ['rgmain'], tabIm: ['immain'], tabMa: ['mamain'] };
  const all = [...new Set(Object.values(MAP).flat())];
  let current = 'tabSig';
  const go = (tab) => {
    current = tab;
    for (const id of all) $(id).classList.toggle('hidden', !MAP[tab].includes(id));
    for (const t of Object.keys(MAP)) $(t).classList.toggle('on', t === tab);
    if (tab === 'tabMa' && $('maframe').src === 'about:blank') $('maframe').src = '/manual.html';
    window.dispatchEvent(new CustomEvent('av-tab', { detail: tab }));
  };
  for (const t of Object.keys(MAP)) $(t).addEventListener('click', () => go(t));
  const showImport = window.av.showImport;
  window.av.showImport = () => { showImport(); go('tabIm'); };
  window.av.tab = go;
  Object.defineProperty(window.av, 'currentTab', { get: () => current });
  const pre = new URLSearchParams(location.search).get('view');
  const VIEW = { reports: 'tabRe', range: 'tabRg', manual: 'tabMa' };
  if (VIEW[pre]) window.addEventListener('av-info', () => $(VIEW[pre]).click());
  if (pre === 'manual') setTimeout(() => $('tabMa').click()); // the manual also works before a plant is open
})();
