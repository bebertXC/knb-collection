// Déménagement vers knbcollection.com : « Mes cartes », « Mon scellé », les photos et les réglages
// sont enregistrés dans le navigateur, séparément pour chaque adresse. Sur la nouvelle adresse,
// si rien n'est encore enregistré, on propose de récupérer ce qui est resté à l'ancienne
// (bebertxc.github.io) : une petite fenêtre s'ouvre sur l'ancienne adresse et renvoie les données ici.
const OLD = 'https://bebertxc.github.io';
const PAGE = OLD + '/ma-collection-pokemon/transfert.html';
const DONE = 'transfert-fait';
const NEW_SITE = /(^|\.)knbcollection\.com$/.test(location.hostname);

const openDb = () => new Promise((res, rej) => {
  const r = indexedDB.open('ma-collection', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('photos'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function count() {
  const db = await openDb();
  return new Promise(res => { const q = db.transaction('items').objectStore('items').count(); q.onsuccess = () => { db.close(); res(q.result); }; q.onerror = () => { db.close(); res(0); }; });
}
// ajoute ce qui manque (sans rien écraser de ce qui existe déjà ici)
async function importData(d) {
  const db = await openDb();
  await new Promise((res, rej) => {
    const t = db.transaction(['items', 'photos'], 'readwrite');
    const it = d.idb && d.idb.items, ph = d.idb && d.idb.photos;
    if (it) for (const v of it.values || []) if (v && v.id) { const s = t.objectStore('items'); const g = s.get(v.id); g.onsuccess = () => { if (!g.result) s.put(v); }; }
    if (ph) (ph.keys || []).forEach((k, i) => { const s = t.objectStore('photos'); const g = s.get(k); g.onsuccess = () => { if (g.result === undefined) s.put(ph.values[i], k); }; });
    t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
  });
  db.close();
  for (const [k, v] of Object.entries(d.ls || {})) {
    if (k === DONE || /^firebase/i.test(k)) continue;
    if (localStorage.getItem(k) === null) try { localStorage.setItem(k, v); } catch (e) { }
  }
}

let win = null, box = null;
function banner() {
  if (box) return;
  box = document.createElement('div'); box.className = 'mv-bar';
  box.innerHTML = '<div><b>Le site a changé d\'adresse.</b> Tu avais une collection sur l\'ancienne adresse ? Récupère-la ici en un clic.</div>' +
    '<div class="mv-acts"><button type="button" class="primary" id="mvGo">Récupérer ma collection</button><button type="button" class="linkb" id="mvNo">Non merci</button></div><p class="mv-msg" id="mvMsg"></p>';
  document.body.prepend(box);
}
const say = t => { const m = document.getElementById('mvMsg'); if (m) m.textContent = t; };
function close(done) { if (done) localStorage.setItem(DONE, '1'); if (box) { box.remove(); box = null; } }

window.addEventListener('message', async e => {
  if (e.origin !== OLD || !e.data || e.data.type !== 'knb-transfert') return;
  try {
    if (!e.data.n) { say('Aucune collection trouvée à l\'ancienne adresse sur ce navigateur. Rien à récupérer.'); localStorage.setItem(DONE, '1'); return; }
    say('Récupération de ' + e.data.n + ' élément' + (e.data.n > 1 ? 's' : '') + '…');
    await importData(e.data);
    localStorage.setItem(DONE, '1');
    try { e.source.postMessage({ type: 'knb-transfert-ok' }, OLD); } catch (x) { }
    say('C\'est fait ! Rechargement…');
    setTimeout(() => location.reload(), 700);
  } catch (err) { say('Le transfert n\'a pas marché. Réessaie, ou garde l\'ancienne adresse ouverte.'); }
});
document.addEventListener('click', e => {
  if (e.target.closest('#mvNo')) { close(true); return; }
  if (e.target.closest('#mvGo')) {
    win = window.open(PAGE, 'knb-transfert', 'width=480,height=560');
    say(win ? 'Une petite fenêtre s\'est ouverte sur l\'ancienne adresse…' : 'Ton navigateur a bloqué la fenêtre : autorise les fenêtres pop-up pour ce site, puis réessaie.');
  }
});
// à lancer aussi à la main (Mon compte) : window.TRANSFERT.open()
window.TRANSFERT = { open() { localStorage.removeItem(DONE); banner(); }, active: NEW_SITE, _test: { importData, count, banner } };

if (NEW_SITE && !localStorage.getItem(DONE)) count().then(n => { if (!n) banner(); else localStorage.setItem(DONE, '1'); }).catch(() => { });
