// Onglet « Vendre » : photo de la carte -> reconnaissance -> annonce prête à copier dans Vinted.
// Rien n'est envoyé à Vinted : l'app prépare le titre, la description, le prix et la photo.
// La lecture de la carte se fait sur le téléphone (Tesseract.js), sans serveur.

const A = () => window.APP;
const $ = s => document.querySelector(s);
const root = () => $('#ven');
const esc = s => A().esc(s);
const eur = n => A().eur(n);
const num = v => A().num(v);

const LS = 'ventes-v1', LS_SHIP = 'ventes-envoi';
const SHIP0 = "Envoi soigné : carte protégée sous sleeve + toploader, dans une enveloppe à bulles.\nN'hésitez pas si vous avez une question, je réponds vite !";
const ETATS = [
  ['mint', 'Comme neuve (Mint)', 1],
  ['nm', 'Très bon état (Near Mint)', .9],
  ['ex', 'Bon état (Excellent)', .75],
  ['gd', 'État correct (Good)', .6],
  ['pl', 'Abîmée (Played)', .4]
];
const TESS = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';

let drafts = load();
let view = { mode: 'list', id: null };
let scan = null;          // { blob, url, text, cands:[...] , busy }
let worker = null, tessLoading = null;

function load() { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch (e) { return []; } }
function save() { localStorage.setItem(LS, JSON.stringify(drafts)); }
const ship = () => localStorage.getItem(LS_SHIP) ?? SHIP0;
const photoUrl = id => id ? A().PH.get(id) || '' : '';

/* ---------- Lecture de la carte (OCR) ---------- */
function loadTess() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (!tessLoading) tessLoading = new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = TESS; s.async = true;
    s.onload = () => res(window.Tesseract); s.onerror = () => { tessLoading = null; rej(new Error('tess')); };
    document.head.appendChild(s);
  });
  return tessLoading;
}
async function getWorker() {
  if (worker) return worker;
  const T = await loadTess();
  worker = await T.createWorker('fra');
  return worker;
}
// découpe une zone de l'image (fractions de la largeur et de la hauteur), agrandie et en niveaux de gris
async function band(blob, y0, y1, scale, x0 = 0, x1 = 1) {
  const bm = await createImageBitmap(blob);
  const sx = Math.round(bm.width * x0), sw = Math.round(bm.width * (x1 - x0));
  const sy = Math.round(bm.height * y0), sh = Math.round(bm.height * (y1 - y0));
  const k = Math.min(scale, 2400 / sw);
  const cv = document.createElement('canvas'); cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
  const x = cv.getContext('2d'); x.filter = 'grayscale(1) contrast(1.5)';
  x.drawImage(bm, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv;
}
async function readCard(blob) {
  const w = await getWorker();
  const parts = [];
  // haut (nom), bas (numéro), coin bas-gauche très agrandi (petits numéros type TG05/TG30), carte entière
  for (const z of [[0, .2, 1.6], [.8, 1, 2.2], [.86, 1, 3.2, 0, .5], [0, 1, 1]]) {
    try { const { data } = await w.recognize(await band(blob, ...z)); parts.push(data.text || ''); } catch (e) { }
  }
  return parts.join('\n');
}

/* ---------- Trouver la carte à partir du texte lu ---------- */
// numéro tel qu'imprimé : 4/102, TG05/TG30
const fno = (l, off) => { l = String(l || ''); const p = (l.match(/^[A-Za-z]+/) || [''])[0]; return l + (off ? '/' + p + off : ''); };
const N = s => A().norm(s).replace(/[^a-z0-9]+/g, ' ').trim();
// "TG05" -> {p:'TG', n:5} ; "025" -> {p:'', n:25} ; tolère O/I/L lus à la place de 0/1
function splitNo(s) {
  const m = String(s || '').toUpperCase().replace(/\s+/g, '').match(/^([A-Z]*?)([0-9OIL]+)$/);
  if (!m) return null;
  const n = parseInt(m[2].replace(/O/g, '0').replace(/[IL]/g, '1'), 10);
  return isNaN(n) ? null : { p: m[1], n };
}
function numbersIn(text) {
  const T = String(text).toUpperCase();
  const out = [];
  for (const m of T.matchAll(/([A-Z]{0,4}\s?[0-9OIL]{1,3})\s*[\/|]\s*([A-Z]{0,4}\s?[0-9OIL]{2,3})(?![0-9])/g)) {
    const a = splitNo(m[1]), b = splitNo(m[2]);
    if (a && b && /\d/.test(m[0])) out.push({ p: a.p.slice(-2), n: a.n, off: b.n });
  }
  // numéros sans "/total" : TG05, GG12, SV045…
  for (const m of T.matchAll(/\b(TG|GG|SV|RC)\s?([0-9O]{2,3})\b/g)) {
    const a = splitNo(m[1] + m[2]); if (a) out.push({ p: a.p, n: a.n, off: 0 });
  }
  return out;
}
function lev1(a, b) { // distance d'édition <= 1 ?
  if (a === b) return true;
  const la = a.length, lb = b.length; if (Math.abs(la - lb) > 1) return false;
  let i = 0, j = 0, e = 0;
  while (i < la && j < lb) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++e > 1) return false;
    if (la > lb) i++; else if (lb > la) j++; else { i++; j++; }
  }
  return e + (la - i) + (lb - j) <= 1;
}
async function findCards(text) {
  await A().loadIndex();
  const rows = await A().loadSearch();
  const t = ' ' + N(text) + ' ';
  const toks = new Set(t.trim().split(' ').filter(x => x.length >= 4));
  const tokArr = [...toks];
  const nums = numbersIn(text);
  const wordHit = new Map();
  const hit = w => {
    if (wordHit.has(w)) return wordHit.get(w);
    let v = toks.has(w) ? 1 : 0;
    if (!v && w.length >= 5) for (const x of tokArr) if (lev1(w, x)) { v = .8; break; }
    wordHit.set(w, v); return v;
  };
  const score = new Map();
  for (const r of rows) {
    const nm = N(r.n);
    let s = 0;
    if (nm.length >= 3 && t.includes(' ' + nm + ' ')) s += 6 + Math.min(nm.length, 20) / 4;
    else {
      const w = nm.split(' ').filter(x => x.length >= 4);
      if (w.length) { const h = w.reduce((a, x) => a + hit(x), 0) / w.length; if (h >= .8) s += 4 * h; }
    }
    if (nums.length) {
      const k = splitNo(r.l);
      if (k) {
        const m = A().SETS.get(r.s), off = m ? num(m.s.official) : 0;
        let best = 0;
        for (const x of nums) {
          if (x.n !== k.n) continue;
          const pOk = x.p === k.p || (k.p && x.p && x.p.slice(-1) === k.p.slice(-1));
          if (!pOk && k.p) continue;              // TG05 ne doit pas correspondre à 005
          if (x.off && x.off === off) best = Math.max(best, k.p ? 10 : 8);
          else if (k.p && pOk) best = Math.max(best, 6);
          else if (s > 0) best = Math.max(best, 2);
        }
        s += best;
      }
    }
    if (s > 0) score.set(r, s);
  }
  return [...score.entries()].sort((x, y) => y[1] - x[1]).slice(0, 8).map(x => x[0]);
}
function manualSearch(q) {
  return A().loadSearch().then(rs => {
    const m = String(q).toUpperCase().match(/\b([A-Z]{0,4}\d{1,3})\s*(?:\/\s*[A-Z]{0,4}(\d{2,3}))?\b/);
    const no = m ? splitNo(m[1]) : null;
    const words = N(String(q).replace(/\b[A-Za-z]{0,4}\d{1,3}\s*(\/\s*[A-Za-z]{0,4}\d+)?\b/g, '')).split(' ').filter(Boolean);
    const out = [];
    for (const r of rs) {
      if (words.length && !words.every(w => r.k.includes(w))) continue;
      if (no) { const k = splitNo(r.l); if (!k || k.n !== no.n || (no.p && k.p !== no.p)) continue; }
      if (m && m[2]) { const s = A().SETS.get(r.s); if (s && num(s.s.official) !== parseInt(m[2], 10)) continue; }
      if (!words.length && !no) continue;
      out.push(r); if (out.length >= 40) break;
    }
    return out;
  });
}
// détail complet d'une carte (image, rareté, variantes, cotes) depuis les données de son bloc
async function cardFull(r) {
  const m = A().SETS.get(r.s); if (!m) return null;
  const sets = await A().loadBloc(m.b.id);
  const set = sets.find(x => x.id === r.s); const c = set && set.cards.find(x => x.i === r.i);
  return c ? { c, set: m.s, bloc: m.b } : null;
}
// image de la carte ; TCGdex n'a pas d'image pour les Galeries de Dresseurs (TG) :
// on prend alors la version anglaise (pokemontcg.io), juste pour reconnaître la carte
function cardImg(c, q) {
  if (c.img) return A().offImg(c.img, q);
  const m = String(c.i || '').match(/^(swsh\d+tg)-(TG\d+)$/);
  return m ? 'https://images.pokemontcg.io/' + m[1] + '/' + m[2] + (q === 'high' ? '_hires' : '') + '.png' : '';
}

/* ---------- Texte de l'annonce ---------- */
function rnd(v) {
  if (!(v > 0)) return 0;
  if (v < 1) return 1;
  if (v < 20) return Math.max(1, Math.round(v * 2) / 2);
  return Math.round(v);
}
function suggest(d) {
  const e = ETATS.find(x => x[0] === d.etat) || ETATS[1];
  return rnd(num(d.cote) * e[2]);
}
const tag = s => '#' + A().norm(s).replace(/[^a-z0-9]+/g, '');
function texts(d) {
  const e = (ETATS.find(x => x[0] === d.etat) || ETATS[1])[1];
  const no = fno(d.l, d.off);
  const variante = d.variante && d.variante !== 'Normale' ? ' ' + d.variante : '';
  const title = ('Carte Pokémon ' + d.n + ' ' + no + variante + ' – ' + d.set + ' – FR').slice(0, 100);
  const lines = [
    'Carte Pokémon ' + d.n + ' – ' + d.set + (d.bloc ? ' (' + d.bloc + ')' : ''),
    '',
    '• Numéro : ' + no,
    d.r ? '• Rareté : ' + d.r : null,
    d.variante ? '• Version : ' + d.variante : null,
    '• Langue : Français',
    '• État : ' + e,
    d.note ? '• ' + d.note : null,
    '',
    ship(),
    '',
    [tag('pokemon'), tag('carte pokemon'), tag(d.n), tag(d.set), '#tcg'].join(' ')
  ];
  return { title, desc: lines.filter(x => x !== null).join('\n').trim() };
}

/* ---------- Écrans ---------- */
function draw() {
  if (view.mode === 'edit') return drawEdit();
  if (view.mode === 'scan') return drawScan();
  drawList();
}
function drawList() {
  const st = { pret: 'Prête', pub: 'Publiée', vendu: 'Vendue' };
  const list = drafts.slice().sort((a, b) => b.created - a.created);
  const tot = list.filter(d => d.statut !== 'vendu').reduce((s, d) => s + num(d.prix), 0);
  root().innerHTML =
    '<div class="bin-hero ven-hero"><h2>Vendre une carte</h2>' +
    '<p>Prends ta carte en photo : l\'app la reconnaît, te propose un prix et prépare l\'annonce Vinted (titre, description, prix). Tu n\'as plus qu\'à copier-coller.</p>' +
    '<div class="ven-go"><label class="btn cmb ven-cam">📷 Scanner une carte<input id="vcam" type="file" accept="image/*" capture="environment" hidden></label>' +
    '<label class="btn">🖼️ Choisir une photo<input id="vpick" type="file" accept="image/*" hidden></label>' +
    '<button type="button" id="vman">🔎 Chercher la carte</button></div></div>' +
    '<h3 class="ven-h">Mes annonces prêtes <span class="mute">' + list.length + (list.length ? ' · ' + esc(eur(tot)) + ' à vendre' : '') + '</span></h3>' +
    (list.length ? '<div class="ven-list">' + list.map(d =>
      '<button type="button" class="ven-item" data-d="' + esc(d.id) + '">' +
      '<span class="ven-th">' + (photoUrl(d.photo) || d.img ? '<img alt="" src="' + esc(photoUrl(d.photo) || A().offImg(d.img)) + '">' : '') + '</span>' +
      '<span class="ven-tx"><b>' + esc(d.n) + '</b><small>' + esc(d.set) + ' · ' + esc(fno(d.l, d.off)) + '</small>' +
      '<span class="ven-st ' + esc(d.statut || 'pret') + '">' + esc(st[d.statut] || 'Prête') + '</span></span>' +
      '<span class="ven-pr">' + esc(eur(d.prix)) + '</span></button>').join('') + '</div>'
      : '<p class="mute">Aucune annonce pour l\'instant. Scanne ta première carte !</p>') +
    '<details class="ven-ship"><summary>Mon texte d\'envoi (ajouté à chaque annonce)</summary>' +
    '<textarea id="vship" rows="4">' + esc(ship()) + '</textarea><p class="mute">Enregistré automatiquement.</p></details>';
}
function drawScan() {
  const s = scan || {};
  let h = '<div class="ven-top"><button type="button" id="vback">← Retour</button><h2>Quelle carte ?</h2></div>';
  if (s.url) h += '<img class="ven-shot" alt="Ta photo" src="' + esc(s.url) + '">';
  if (s.busy) h += '<p class="stl ven-busy">' + esc(s.busy) + '</p>';
  if (s.cands && s.cands.length) {
    h += '<p>' + (s.fromText ? 'Voici les cartes qui correspondent le mieux. Touche la bonne :' : 'Résultats :') + '</p><div class="ven-cands">' +
      s.cands.map((x, i) => '<button type="button" class="ven-cand" data-c="' + i + '">' +
        (x.img ? '<img alt="" loading="lazy" src="' + esc(x.img) + '">' : '<span class="ven-noimg">?</span>') +
        '<b>' + esc(x.n) + '</b><small>' + esc(x.setName) + ' · ' + esc(fno(x.l, x.off)) + '</small>' +
        '<small>' + (x.p ? 'Cote ' + esc(eur(x.p)) : 'Pas de cote') + '</small></button>').join('') + '</div>';
  } else if (s.done) h += '<p>' + (s.fromText ? 'Je n\'ai pas réussi à lire la carte. Cherche-la par son nom et son numéro :' : 'Aucune carte trouvée.') + '</p>';
  h += '<form id="vsf" class="ven-sf"><input id="vsq" placeholder="Ex. : Dracaufeu 4/102" autocomplete="off" value="' + esc(s.q || '') + '"><button class="cmb">Chercher</button></form>' +
    '<p class="mute">Astuce : le numéro est en bas de la carte (ex. 025/165).</p>';
  root().innerHTML = h;
}
async function candsFrom(rows) {
  const out = [];
  for (const r of rows.slice(0, 12)) {
    try {
      const f = await cardFull(r); if (!f) continue;
      out.push({ r, img: cardImg(f.c), n: f.c.n, l: f.c.l, off: f.set.official || '', setName: f.set.name, p: f.c.p || 0 });
    } catch (e) { }
  }
  return out;
}
async function startScan(file) {
  if (!file) return;
  const blob = await A().shrink(file, 1600) || file;
  scan = { blob, url: URL.createObjectURL(blob), busy: 'Lecture de la carte… (la première fois, l\'outil de lecture se télécharge : quelques secondes)', fromText: true };
  view = { mode: 'scan' }; draw();
  try {
    await A().loadIndex();
    const text = await readCard(blob);
    if (view.mode !== 'scan') return;
    scan.busy = 'Recherche de la carte…'; draw();
    const rows = await findCards(text);
    scan.cands = await candsFrom(rows);
  } catch (e) { scan.cands = []; }
  scan.busy = ''; scan.done = true;
  if (view.mode === 'scan') draw();
}
async function pick(i) {
  const x = scan.cands[i]; if (!x) return;
  const f = await cardFull(x.r); if (!f) return;
  const c = f.c;
  let photo = '';
  if (scan.blob) { try { photo = (await A().assets.upload(scan.blob)).id; } catch (e) { } }
  const vs = String(c.v || '').split(',').map(s => s.trim()).filter(Boolean);
  const d = {
    id: 'v' + Date.now().toString(36), created: Date.now(), statut: 'pret',
    tcg: c.i, n: c.n, l: c.l, off: f.set.official || '', set: f.set.name, bloc: f.bloc.name, r: c.r || '',
    vs, variante: vs.length === 1 ? vs[0] : (vs.includes('Normale') ? 'Normale' : vs[0] || ''),
    img: c.img || '', cm: c.cm || 0, cote: c.p || c.p30 || 0, cote30: c.p30 || 0, low: c.pl || 0,
    etat: 'nm', note: '', photo
  };
  d.prix = suggest(d);
  drafts.push(d); save();
  if (scan.url) URL.revokeObjectURL(scan.url);
  scan = null; view = { mode: 'edit', id: d.id }; draw(); window.scrollTo(0, 0);
}
function drawEdit() {
  const d = drafts.find(x => x.id === view.id); if (!d) { view = { mode: 'list' }; return drawList(); }
  const { title, desc } = texts(d);
  const sug = suggest(d);
  const pu = photoUrl(d.photo);
  const vq = encodeURIComponent((d.n + ' ' + fno(d.l, d.off)).trim());
  root().innerHTML =
    '<div class="ven-top"><button type="button" id="vback">← Mes annonces</button><h2>' + esc(d.n) + '</h2></div>' +
    '<div class="ven-ed">' +
    '<div class="ven-ph">' + (pu ? '<img alt="Ta photo" src="' + esc(pu) + '">' : (d.img ? '<img alt="" src="' + esc(A().offImg(d.img, 'high')) + '">' : '')) +
    '<div class="ven-row">' +
    '<label class="btn">📷 ' + (pu ? 'Changer la photo' : 'Ajouter ta photo') + '<input id="vrep" type="file" accept="image/*" capture="environment" hidden></label>' +
    (pu ? '<button type="button" id="vshare">⬇️ Photo</button>' : '') + '</div>' +
    (pu ? '' : '<p class="mute">Sur Vinted, mets une vraie photo de ta carte (recto et verso).</p>') + '</div>' +
    '<div class="ven-form">' +
    '<label>État<select id="vetat">' + ETATS.map(e => '<option value="' + e[0] + '"' + (e[0] === d.etat ? ' selected' : '') + '>' + esc(e[1]) + '</option>').join('') + '</select></label>' +
    (d.vs && d.vs.length > 1 ? '<label>Version<select id="vvar">' + d.vs.map(v => '<option' + (v === d.variante ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '</select></label>' : '') +
    '<label>Précision (facultatif)<input id="vnote" value="' + esc(d.note || '') + '" placeholder="Ex. : petite marque au dos"></label>' +
    '<div class="ven-price"><div><span>Cote Cardmarket</span><b>' + (d.cote ? esc(eur(d.cote)) : '–') + '</b></div>' +
    '<div><span>Moins chère en vente</span><b>' + (d.low ? esc(eur(d.low)) : '–') + '</b></div>' +
    '<div><span>Prix conseillé</span><b>' + (sug ? esc(eur(sug)) : '–') + '</b></div></div>' +
    '<p class="mute ven-small">Cotes Cardmarket toutes langues ; le prix conseillé tient compte de l\'état. Compare avec les annonces Vinted avant de publier.</p>' +
    '<label>Ton prix (€)<input id="vprix" inputmode="decimal" value="' + esc(String(d.prix || '').replace('.', ',')) + '"></label>' +
    '<div class="ven-row"><a class="btn" target="_blank" rel="noopener" href="https://www.vinted.fr/catalog?search_text=' + vq + '">Voir les prix sur Vinted</a>' +
    '<a class="btn" target="_blank" rel="noopener" href="' + esc(A().cmLink(d)) + '">Voir sur Cardmarket</a></div>' +
    '</div></div>' +
    '<div class="ven-out"><div class="ven-hd"><h3>Titre</h3><button type="button" class="cmb" data-copy="t">Copier</button></div><p class="ven-box" id="vtitle">' + esc(title) + '</p>' +
    '<div class="ven-hd"><h3>Description</h3><button type="button" class="cmb" data-copy="d">Copier</button></div><pre class="ven-box" id="vdesc">' + esc(desc) + '</pre>' +
    '<div class="ven-hd"><h3>Prix</h3><button type="button" class="cmb" data-copy="p">Copier</button></div><p class="ven-box">' + esc(eur(d.prix)) + '</p>' +
    '<p class="stl" id="vmsg"></p>' +
    '<div class="ven-row"><label>Statut <select id="vstat"><option value="pret"' + (d.statut === 'pret' ? ' selected' : '') + '>Prête</option><option value="pub"' + (d.statut === 'pub' ? ' selected' : '') + '>Publiée sur Vinted</option><option value="vendu"' + (d.statut === 'vendu' ? ' selected' : '') + '>Vendue</option></select></label>' +
    '<button type="button" class="danger" id="vdel">Supprimer l\'annonce</button></div></div>';
}
function upd(p) {
  const d = drafts.find(x => x.id === view.id); if (!d) return;
  Object.assign(d, p); save();
}
async function copy(t) {
  try { await navigator.clipboard.writeText(t); return true; }
  catch (e) {
    const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (x) { } a.remove(); return ok;
  }
}

/* ---------- Événements ---------- */
function wire() {
  const r = root();
  r.addEventListener('change', async e => {
    const id = e.target.id;
    if (id === 'vcam' || id === 'vpick') { const f = e.target.files[0]; e.target.value = ''; startScan(f); return; }
    if (id === 'vrep') {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const d = drafts.find(x => x.id === view.id); if (!d) return;
      const b = await A().shrink(f, 1600) || f;
      try { const old = d.photo; d.photo = (await A().assets.upload(b)).id; save(); if (old) A().assets.delete(old).catch(() => { }); } catch (x) { }
      draw(); return;
    }
    if (id === 'vetat') { const d = drafts.find(x => x.id === view.id); const was = suggest(d); upd({ etat: e.target.value }); if (!d.prix || num(d.prix) === was) upd({ prix: suggest(d) }); draw(); return; }
    if (id === 'vvar') { upd({ variante: e.target.value }); draw(); return; }
    if (id === 'vstat') { upd({ statut: e.target.value }); return; }
    if (id === 'vnote') { upd({ note: e.target.value.trim() }); draw(); return; }
    if (id === 'vprix') { const v = num(String(e.target.value).replace(',', '.')); upd({ prix: v > 0 ? Math.round(v * 100) / 100 : 0 }); draw(); return; }
  });
  r.addEventListener('input', e => { if (e.target.id === 'vship') localStorage.setItem(LS_SHIP, e.target.value); });
  r.addEventListener('submit', async e => {
    if (e.target.id !== 'vsf') return; e.preventDefault();
    const q = $('#vsq').value.trim(); if (!q) return;
    scan = scan || {}; scan.q = q; scan.busy = 'Recherche…'; scan.fromText = false; draw();
    try { await A().loadIndex(); scan.cands = await candsFrom(await manualSearch(q)); } catch (x) { scan.cands = []; }
    scan.busy = ''; scan.done = true; draw();
  });
  r.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-d]'); if (!t) return;
    if (t.id === 'vman') { scan = { fromText: false }; view = { mode: 'scan' }; draw(); setTimeout(() => $('#vsq') && $('#vsq').focus(), 50); return; }
    if (t.id === 'vback') { if (scan && scan.url) URL.revokeObjectURL(scan.url); scan = null; view = { mode: 'list' }; draw(); return; }
    if (t.dataset.d) { view = { mode: 'edit', id: t.dataset.d }; draw(); window.scrollTo(0, 0); return; }
    if (t.dataset.c != null) { t.disabled = true; pick(Number(t.dataset.c)); return; }
    if (t.dataset.copy) {
      const d = drafts.find(x => x.id === view.id); const x = texts(d);
      const v = t.dataset.copy === 't' ? x.title : t.dataset.copy === 'd' ? x.desc : String(d.prix).replace('.', ',');
      const ok = await copy(v);
      $('#vmsg').textContent = ok ? ({ t: 'Titre', d: 'Description', p: 'Prix' }[t.dataset.copy] + ' copié ! Colle-le dans Vinted.') : 'Copie impossible : sélectionne le texte à la main.';
      return;
    }
    if (t.id === 'vshare') {
      const d = drafts.find(x => x.id === view.id); const u = photoUrl(d.photo); if (!u) return;
      const blob = await (await fetch(u)).blob();
      const file = new File([blob], (A().norm(d.n).replace(/[^a-z0-9]+/g, '-') || 'carte') + '.jpg', { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], title: texts(d).title }); return; } catch (x) { if (x.name === 'AbortError') return; } }
      const a = document.createElement('a'); a.href = u; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
      return;
    }
    if (t.id === 'vdel') {
      const d = drafts.find(x => x.id === view.id); if (!d || !confirm('Supprimer l\'annonce « ' + d.n + ' » ?')) return;
      if (d.photo) A().assets.delete(d.photo).catch(() => { });
      drafts = drafts.filter(x => x.id !== d.id); save(); view = { mode: 'list' }; draw(); return;
    }
  });
}

wire();
window.VEN = {
  route() { if (view.mode === 'scan' && !scan) view = { mode: 'list' }; draw(); },
  _test: { readCard, findCards, numbersIn }
};
window.dispatchEvent(new Event('ven-ready'));
