// Sauvegarde de la collection dans le compte (Firestore) : « Mes cartes », « Mon scellé » et leurs photos,
// Pokémon et One Piece. Sert à retrouver sa collection sur un autre appareil (PC ↔ iPhone, appli installée…)
// et à la protéger si le navigateur efface ses données.
// Firestore : users/{uid}/sauvegarde/
//   meta              { date, n, np, parts, photos: [ids], appareil }
//   items-0, items-1… { j: morceau du JSON de la liste des objets }
//   ph-<id>           { u: photo en « data:image/… » }
// (la règle users/{uid}/{document=**} existante suffit : seul le propriétaire lit et écrit)
const AU = () => window.AUTH;
const A = () => window.APP;
const CHUNK = 700000;          // caractères par morceau (un document Firestore ≤ 1 Mo)

const openDb = () => new Promise((res, rej) => {
  const r = indexedDB.open('ma-collection', 1);
  r.onupgradeneeded = () => { const d = r.result; d.createObjectStore('items', { keyPath: 'id' }); d.createObjectStore('photos'); };
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
async function readLocal() {
  const db = await openDb();
  const out = await new Promise((res, rej) => {
    const t = db.transaction(['items', 'photos']), o = {};
    t.objectStore('items').getAll().onsuccess = e => { o.items = e.target.result; };
    t.objectStore('photos').getAllKeys().onsuccess = e => { o.pk = e.target.result; };
    t.objectStore('photos').getAll().onsuccess = e => { o.pv = e.target.result; };
    t.oncomplete = () => res(o); t.onerror = () => rej(t.error);
  });
  db.close(); return out;
}
const toData = b => typeof b === 'string' ? Promise.resolve(b) : new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.onerror = () => r(''); f.readAsDataURL(b); });
const col = uid => { const { fb, db } = AU(); return fb.collection(db, 'users', uid, 'sauvegarde'); };
const ref = (uid, id) => { const { fb, db } = AU(); return fb.doc(db, 'users', uid, 'sauvegarde', id); };

// état de la sauvegarde en ligne (null si aucune)
export async function info(u) {
  const s = await AU().fb.getDoc(ref(u.uid, 'meta'));
  return s.exists() ? s.data() : null;
}
export async function localCount() { const l = await readLocal(); return l.items.length; }

// enregistre tout l'appareil dans le compte (remplace la sauvegarde précédente)
export async function save(u, onStep) {
  const { fb, db } = AU(), step = onStep || (() => { });
  const l = await readLocal();
  step('Préparation…');
  const json = JSON.stringify(l.items), parts = [];
  for (let i = 0; i < json.length;) {
    let e = Math.min(i + CHUNK, json.length);
    const c = json.charCodeAt(e - 1); if (e < json.length && c >= 0xD800 && c <= 0xDBFF) e--;   // ne pas couper un émoji en deux
    parts.push(json.slice(i, e)); i = e;
  }
  const old = await info(u).catch(() => null);
  const ops = parts.map((j, i) => [ref(u.uid, 'items-' + i), { j }]);
  const ids = [];
  for (let i = 0; i < l.pk.length; i++) {
    const id = String(l.pk[i]); if (!/^[\w-]{1,120}$/.test(id)) continue;
    if (old && (old.photos || []).includes(id)) { ids.push(id); continue; }   // déjà en ligne (une photo ne change pas)
    const d = await toData(l.pv[i]); if (!d || d.length > 950000) continue;
    ops.push([ref(u.uid, 'ph-' + id), { u: d }]); ids.push(id);
  }
  // envoi par paquets (taille et nombre d'écritures limités par lot)
  let batch = fb.writeBatch(db), size = 0, n = 0, done = 0;
  for (const [r, v] of ops) {
    const sz = (v.j || v.u || '').length;
    if (n && (n >= 400 || size + sz > 8e6)) { await batch.commit(); batch = fb.writeBatch(db); size = 0; n = 0; }
    batch.set(r, v); size += sz; n++; done++;
    if (done % 20 === 0) step('Envoi… ' + Math.round(done / ops.length * 100) + ' %');
  }
  if (n) await batch.commit();
  // morceaux et photos qui ne servent plus
  const keep = new Set(['meta', ...parts.map((_, i) => 'items-' + i), ...ids.map(id => 'ph-' + id)]);
  if (old) {
    const gone = [];
    for (let i = parts.length; i < (old.parts || 0); i++) gone.push('items-' + i);
    for (const id of old.photos || []) if (!keep.has('ph-' + id)) gone.push('ph-' + id);
    for (let i = 0; i < gone.length; i += 400) { const b = fb.writeBatch(db); gone.slice(i, i + 400).forEach(g => b.delete(ref(u.uid, g))); await b.commit(); }
  }
  const meta = { date: new Date().toISOString(), n: l.items.length, np: ids.length, parts: parts.length, photos: ids, appareil: device() };
  await fb.setDoc(ref(u.uid, 'meta'), meta);
  return meta;
}

// récupère la sauvegarde sur cet appareil : ajoute ce qui manque, met à jour ce qui existe, n'efface rien
export async function restore(u, onStep) {
  const { fb } = AU(), step = onStep || (() => { });
  const m = await info(u); if (!m) throw new Error('aucune');
  step('Téléchargement…');
  const parts = [];
  for (let i = 0; i < m.parts; i++) { const s = await fb.getDoc(ref(u.uid, 'items-' + i)); parts.push(s.exists() ? s.data().j : ''); }
  const items = JSON.parse(parts.join('') || '[]');
  const have = new Set((await readLocal()).pk.map(String));
  const photos = [];
  for (const id of m.photos || []) {
    if (have.has(id)) continue;
    const s = await fb.getDoc(ref(u.uid, 'ph-' + id)); if (!s.exists()) continue;
    photos.push([id, await (await fetch(s.data().u)).blob()]);
    if (photos.length % 10 === 0) step('Photos… ' + photos.length);
  }
  const db = await openDb();
  await new Promise((res, rej) => {
    const t = db.transaction(['items', 'photos'], 'readwrite');
    for (const it of items) if (it && typeof it.id === 'string') t.objectStore('items').put(it);
    for (const [id, b] of photos) t.objectStore('photos').put(b, id);
    t.oncomplete = res; t.onerror = t.onabort = () => rej(t.error);
  });
  db.close();
  return { n: items.length, np: photos.length };
}

function device() {
  const ua = navigator.userAgent;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'PC Windows' : 'Appareil';
  return os;
}
export const fmtDate = iso => { try { return new Date(iso).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch (e) { return iso; } };

/* ---------- Appareil vide : on propose de récupérer la sauvegarde ---------- */
let asked = null;
window.addEventListener('auth-change', async () => {
  const u = AU() && AU().user; if (!u || asked === u.uid) return; asked = u.uid;
  try {
    if (await localCount()) return;
    const m = await info(u); if (!m || !m.n) return;
    if (sessionStorage.getItem('svg-non')) return;
    const box = document.createElement('div'); box.className = 'mv-bar'; box.id = 'svgBar';
    box.innerHTML = '<div><b>Ta collection est sauvegardée dans ton compte</b> (' + m.n + ' élément' + (m.n > 1 ? 's' : '') + ', le ' + fmtDate(m.date) + '). La récupérer sur cet appareil ?</div>' +
      '<div class="mv-acts"><button type="button" class="primary" id="svgGo">Récupérer</button><button type="button" class="linkb" id="svgNo">Plus tard</button></div><p class="mv-msg" id="svgMsg"></p>';
    document.body.prepend(box);
  } catch (e) { }
});
document.addEventListener('click', async e => {
  if (e.target.closest('#svgNo')) { sessionStorage.setItem('svg-non', '1'); const b = document.getElementById('svgBar'); if (b) b.remove(); return; }
  if (!e.target.closest('#svgGo')) return;
  const u = AU() && AU().user, msg = document.getElementById('svgMsg'); if (!u) return;
  e.target.closest('#svgGo').disabled = true;
  try {
    const r = await restore(u, t => { msg.textContent = t; });
    msg.textContent = 'C\'est fait : ' + r.n + ' élément' + (r.n > 1 ? 's' : '') + ' récupéré' + (r.n > 1 ? 's' : '') + '. Rechargement…';
    localStorage.setItem('transfert-fait', '1');
    setTimeout(() => location.reload(), 900);
  } catch (err) { msg.textContent = 'La récupération a échoué : ' + (AU().errText ? AU().errText(err) : err.message); e.target.closest('#svgGo').disabled = false; }
});

window.SVG = { save, restore, info, localCount, fmtDate };

/* ---------- Panneau « Sauvegarde de ma collection » (page Mon compte) ---------- */
export function panel() {
  return '<div class="panel svg-panel"><h3>' + A().ico('upload') + 'Sauvegarde de ma collection</h3>' +
    '<p class="mute">Ta collection (cartes, scellé et photos, Pokémon et One Piece) est enregistrée sur cet appareil. Sauvegarde-la dans ton compte pour la retrouver sur ton téléphone, ton ordinateur ou un nouvel appareil.</p>' +
    '<p class="svg-st" id="svgSt">Vérification de la sauvegarde…</p>' +
    '<div class="acts-h"><button type="button" class="primary" id="svgSave">' + A().ico('upload') + 'Sauvegarder maintenant</button>' +
    '<button type="button" id="svgRest" disabled>Récupérer sur cet appareil</button></div>' +
    '<p class="acc-msg" id="svgPMsg"></p></div>';
}
async function fill() {
  const st = document.getElementById('svgSt'), u = AU() && AU().user; if (!st || !u) return;
  try {
    const [m, n] = await Promise.all([info(u), localCount()]);
    st.innerHTML = (m ? 'Dernière sauvegarde : <b>' + fmtDate(m.date) + '</b> depuis ' + A().esc(m.appareil || 'un appareil') + ' — ' + m.n + ' élément' + (m.n > 1 ? 's' : '') + ', ' + m.np + ' photo' + (m.np > 1 ? 's' : '') + '.' : 'Aucune sauvegarde dans ton compte pour l\'instant.') +
      '<br>Sur cet appareil : <b>' + n + ' élément' + (n > 1 ? 's' : '') + '</b>.';
    const r = document.getElementById('svgRest'); if (r) r.disabled = !m;
    st.dataset.n = n; st.dataset.m = m ? m.n : '';
  } catch (e) { st.textContent = 'Impossible de lire la sauvegarde : ' + (AU().errText ? AU().errText(e) : e.message); }
}
window.addEventListener('acc-drawn', fill);
document.addEventListener('click', async e => {
  const b = e.target.closest('#svgSave, #svgRest'); if (!b) return;
  const u = AU() && AU().user, msg = document.getElementById('svgPMsg'), st = document.getElementById('svgSt'); if (!u) return;
  const say = (t, ok) => { msg.textContent = t; msg.className = 'acc-msg' + (ok === undefined ? '' : ok ? ' ok' : ' err'); };
  if (b.id === 'svgSave') {
    const n = +(st.dataset.n || 0), m = st.dataset.m === '' ? null : +st.dataset.m;
    if (!n) { say('Rien à sauvegarder : cet appareil n\'a aucune carte ni aucun scellé.', false); return; }
    if (m != null && n < m && !confirm('La sauvegarde de ton compte contient ' + m + ' éléments, cet appareil seulement ' + n + '. La remplacer quand même par celle de cet appareil ?')) return;
  }
  if (b.id === 'svgRest' && !confirm('Récupérer la sauvegarde de ton compte sur cet appareil ? Ce qui manque est ajouté et les objets en commun sont mis à jour ; rien n\'est supprimé.')) return;
  document.querySelectorAll('#svgSave, #svgRest').forEach(x => { x.disabled = true; });
  try {
    if (b.id === 'svgSave') { const m = await save(u, t => say(t)); say('Sauvegardé : ' + m.n + ' élément' + (m.n > 1 ? 's' : '') + ' et ' + m.np + ' photo' + (m.np > 1 ? 's' : '') + '.', true); }
    else { const r = await restore(u, t => say(t)); say('Récupéré : ' + r.n + ' élément' + (r.n > 1 ? 's' : '') + '. Rechargement…', true); setTimeout(() => location.reload(), 900); }
  } catch (err) { say('Échec : ' + (AU().errText ? AU().errText(err) : err.message), false); }
  finally { document.querySelectorAll('#svgSave, #svgRest').forEach(x => { x.disabled = false; }); fill(); }
});
