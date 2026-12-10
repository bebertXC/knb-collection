// Déménagement vers knbcollection.com : « Mes cartes », « Mon scellé », les photos et les réglages
// sont enregistrés dans le navigateur, séparément pour chaque adresse. Sur la nouvelle adresse,
// si rien n'est encore enregistré, on propose de récupérer ce qui est resté à l'ancienne
// (bebertxc.github.io) : une petite fenêtre s'ouvre sur l'ancienne adresse et renvoie les données ici.
const OLD = 'https://bebertxc.github.io';
const PAGE = OLD + '/ma-collection-pokemon/transfert.html?v=2';   // ?v : jamais une vieille copie en cache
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
  const p0 = d.idb && d.idb.photos;
  if (p0) p0.values = await Promise.all((p0.values || []).map(v => typeof v === 'string' && v.startsWith('data:') ? fetch(v).then(r => r.blob()).catch(() => v) : v));
  const db = await openDb();
  await new Promise((res, rej) => {
    const t = db.transaction(['items', 'photos'], 'readwrite');
    const it = d.idb && d.idb.items, ph = d.idb && d.idb.photos;
    if (it) for (const v of it.values || []) if (v && v.id) { const s = t.objectStore('items'); const g = s.get(v.id); g.onsuccess = () => { if (!g.result) s.put(v); }; }
    // (plan B : les photos arrivent en texte « data:… » et sont remises en images avant l'écriture)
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
    // iPhone/iPad (surtout l'appli ajoutée à l'écran d'accueil) : une fenêtre s'ouvrirait dans Safari, qui ne voit pas
    // les données de l'appli ; on reste donc dans la même fenêtre (aller-retour par l'ancienne adresse)
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    win = ios || navigator.standalone || matchMedia('(display-mode: standalone)').matches ? null : window.open(PAGE, 'knb-transfert', 'width=480,height=560');
    if (win) say('Une petite fenêtre s\'est ouverte sur l\'ancienne adresse…');
    else { say('Passage par l\'ancienne adresse…'); location.href = PAGE + '#retour'; }   // fenêtre bloquée : aller-retour
  }
  if (e.target.closest('#mvOk') && pending) {
    const d = pending; pending = null; say('Récupération…');
    importData(d).then(() => { localStorage.setItem(DONE, '1'); say(d.noPhotos ? 'C\'est fait ! (les photos étaient trop lourdes pour ce chemin : elles restent à l\'ancienne adresse.) Rechargement…' : 'C\'est fait ! Rechargement…'); setTimeout(() => location.reload(), 900); })
      .catch(() => say('Le transfert n\'a pas marché. Réessaie.'));
  }
});

// Plan B : retour de l'ancienne adresse avec les données dans l'adresse (#knb-transfert=…).
// On demande confirmation avant d'ajouter quoi que ce soit (un lien pourrait être fabriqué).
let pending = null;
const unb64 = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/')); const a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
async function fromHash() {
  const m = location.hash.match(/^#knb-transfert=([zj])([\w-]+)$/); if (!m) return;
  history.replaceState(null, '', location.pathname + location.search + '#accueil');
  try {
    const bytes = unb64(m[2]);
    const txt = m[1] === 'z' ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text() : new TextDecoder().decode(bytes);
    const d = JSON.parse(txt); if (!d || d.type !== 'knb-transfert' || !d.n) return;
    pending = d; banner();
    box.querySelector('div').innerHTML = '<b>Récupérer ta collection de l\'ancienne adresse ?</b> ' + d.n + ' élément' + (d.n > 1 ? 's' : '') + ' (cartes et scellé) vont être ajoutés ici. Rien n\'est remplacé.';
    box.querySelector('#mvGo').outerHTML = '<button type="button" class="primary" id="mvOk">Oui, récupérer</button>';
  } catch (e) { banner(); say('Le transfert n\'a pas marché. Réessaie.'); }
}
// à lancer aussi à la main (Mon compte) : window.TRANSFERT.open()
window.TRANSFERT = { open() { localStorage.removeItem(DONE); banner(); }, active: NEW_SITE, _test: { importData, count, banner } };

if (/^#knb-transfert=/.test(location.hash)) fromHash();
else if (NEW_SITE && !localStorage.getItem(DONE)) count().then(n => { if (!n) banner(); else localStorage.setItem(DONE, '1'); }).catch(() => { });
