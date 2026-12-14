// Onglet « Vendre » : photo de la carte -> reconnaissance -> annonce prête à copier dans Vinted.
// Rien n'est envoyé à Vinted : l'app prépare le titre, la description, le prix et la photo.
// La lecture de la carte se fait sur le téléphone (Tesseract.js), sans serveur.
// Chaque action rapporte de l'XP pour le niveau du compte (profil.js), une seule fois par annonce.
import { award, XP } from './profil.js';

const A = () => window.APP;
const OP = window.GAME === 'op';   // One Piece : numéros « OP09-118 », annonces « Carte One Piece »
const inGame = d => (d.game === 'op') === OP;
const $ = s => document.querySelector(s);
const root = () => $('#ven');
const esc = s => A().esc(s);
const I = n => A().ico(n);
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

let drafts = [], who = null;   // annonces du compte connecté (une liste par compte sur cet appareil)
let view = { mode: 'list', id: null };
let scan = null;          // { blob, url, text, cands:[...] , busy }
let worker = null, tessLoading = null;

const key = k => k + ':' + who;
function load() { try { return JSON.parse(localStorage.getItem(key(LS))) || []; } catch (e) { return []; } }
// Change de compte : charge ses annonces. Les annonces d'avant les comptes reviennent au premier compte connecté.
function useUser(uid) {
  if (who === uid) return;
  who = uid; view = { mode: 'list', id: null }; scan = null;
  for (const k of [LS, LS_SHIP]) {
    const old = localStorage.getItem(k);
    if (old != null) { if (localStorage.getItem(key(k)) == null) localStorage.setItem(key(k), old); localStorage.removeItem(k); }
  }
  drafts = load();
  catchUp();
}
// XP : une fois par annonce et par étape (créée, publiée, vendue, prix de vente réel indiqué)
const me = () => window.AUTH && window.AUTH.user;
function gain(d, step) {
  d.xp = d.xp || {}; if (d.xp[step]) return 0;
  d.xp[step] = 1;
  return { c: XP.annonce, p: XP.publiee, v: XP.vendue, r: XP.prixReel }[step];
}
// Annonces faites avant le système d'XP : rattrapage une seule fois, sans plafond
function catchUp() {
  let n = 0;
  for (const d of drafts) {
    if (d.xp) continue;
    n += gain(d, 'c');
    if (d.statut === 'pub' || d.statut === 'vendu') n += gain(d, 'p');
    if (d.statut === 'vendu') n += gain(d, 'v');
  }
  for (const d of drafts) if (d.reelSent && !(d.xp && d.xp.r)) n += gain(d, 'r');   // prix réels envoyés avant cette récompense
  if (n) { save(); award(me(), n, false); }
}
function save() { if (who) localStorage.setItem(key(LS), JSON.stringify(drafts)); }
const ship = () => localStorage.getItem(key(LS_SHIP)) ?? SHIP0;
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
/* ---------- Préparation de l'image (lumière, contraste) ---------- */
// découpe une zone (fractions de la largeur/hauteur) et la met à une largeur fixe
async function zone(bm, z, W) {
  const [y0, y1, x0 = 0, x1 = 1] = z;
  const sx = Math.round(bm.width * x0), sw = Math.round(bm.width * (x1 - x0));
  const sy = Math.round(bm.height * y0), sh = Math.round(bm.height * (y1 - y0));
  const k = W / sw;
  const cv = document.createElement('canvas'); cv.width = Math.round(sw * k); cv.height = Math.max(1, Math.round(sh * k));
  const x = cv.getContext('2d', { willReadFrequently: true });
  x.imageSmoothingQuality = 'high';
  x.drawImage(bm, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return cv;
}
// mode : 'clair' (niveaux étirés), 'local' (seuil adapté aux ombres), 'net' (noir et blanc global)
function prep(cv, mode) {
  const x = cv.getContext('2d', { willReadFrequently: true });
  const W = cv.width, H = cv.height, im = x.getImageData(0, 0, W, H), d = im.data, n = W * H;
  const g = new Uint8ClampedArray(n);
  const hist = new Uint32Array(256);
  for (let i = 0, j = 0; i < n; i++, j += 4) { const v = (d[j] * 299 + d[j + 1] * 587 + d[j + 2] * 114) / 1000 | 0; g[i] = v; hist[v]++; }
  // étirement : 1 % les plus sombres -> noir, 1 % les plus clairs -> blanc
  let lo = 0, hi = 255, acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * .01) { lo = v; break; } }
  acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * .01) { hi = v; break; } }
  const span = Math.max(1, hi - lo);
  for (let i = 0; i < n; i++) g[i] = (g[i] - lo) * 255 / span;
  let out = g;
  if (mode === 'local') {
    // seuil de Bradley : chaque pixel est comparé à la moyenne de son voisinage (corrige ombres et lumière inégale)
    const S = Math.max(8, W >> 4) >> 1, T = .14, I = new Float64Array((W + 1) * (H + 1));
    for (let y = 0; y < H; y++) { let r = 0; for (let x2 = 0; x2 < W; x2++) { r += g[y * W + x2]; I[(y + 1) * (W + 1) + x2 + 1] = I[y * (W + 1) + x2 + 1] + r; } }
    out = new Uint8ClampedArray(n);
    for (let y = 0; y < H; y++) {
      const ya = Math.max(0, y - S), yb = Math.min(H, y + S + 1);
      for (let x2 = 0; x2 < W; x2++) {
        const xa = Math.max(0, x2 - S), xb = Math.min(W, x2 + S + 1);
        const sum = I[yb * (W + 1) + xb] - I[ya * (W + 1) + xb] - I[yb * (W + 1) + xa] + I[ya * (W + 1) + xa];
        out[y * W + x2] = g[y * W + x2] * (xb - xa) * (yb - ya) < sum * (1 - T) ? 0 : 255;
      }
    }
  } else if (mode === 'net') {
    // seuil d'Otsu
    const h2 = new Uint32Array(256); for (let i = 0; i < n; i++) h2[g[i]]++;
    let sum = 0; for (let v = 0; v < 256; v++) sum += v * h2[v];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let v = 0; v < 256; v++) { wB += h2[v]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += v * h2[v];
      const mB = sB / wB, mF = (sum - sB) / wF, b = wB * wF * (mB - mF) * (mB - mF); if (b > best) { best = b; th = v; } }
    out = new Uint8ClampedArray(n); for (let i = 0; i < n; i++) out[i] = g[i] > th ? 255 : 0;
  }
  for (let i = 0, j = 0; i < n; i++, j += 4) { d[j] = d[j + 1] = d[j + 2] = out[i]; d[j + 3] = 255; }
  x.putImageData(im, 0, 0);
  return cv;
}

// photo recadrée par le viseur : on connaît la place du nom et du numéro sur la carte
const Z_CROP = { num0: [.92, 1, 0, .5], numN: [.935, .985, 0, .45], num1: [.9, 1, .5, 1], name: [.02, .14, .05, .8], opnum: [.92, 1, .55, 1], opname: [.85, .94, .12, .88], all: [0, 1] };
const Z_FREE = { num0: [.84, 1, 0, .55], numN: [.86, 1, 0, .5], num1: [.8, 1, .45, 1], name: [0, .22], opnum: [.82, 1, .5, 1], opname: [.75, .95, .05, .95], all: [0, 1] };
function invert(cv) {
  const x = cv.getContext('2d', { willReadFrequently: true }), im = x.getImageData(0, 0, cv.width, cv.height), d = im.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  x.putImageData(im, 0, 0); return cv;
}
async function ocr(w, cv, psm) {
  await w.setParameters({ tessedit_pageseg_mode: psm });
  const { data } = await w.recognize(cv);
  return data.text || '';
}
// essais du plus rapide au plus lourd ; on s'arrête dès que la carte est sûre
const PASSES = [
  [['num0', 'local', '11', 1000], ['numN', 'local', '11', 1000], ['name', 'clair', '6', 1400]],
  [['num1', 'local', '11', 1000], ['all', 'clair', '3', 1400]],
  [['num0', 'net', '11', 1000], ['num0', 'local', '11', 1400, true], ['name', 'local', '6', 1400]]
];
// (One Piece : les versions parallèles ont le même nom et le même numéro ; l'image les départage)
const sure = res => { const a = res[0], b = res[1]; return a && a[1] >= 14 && (!b || a[1] - b[1] >= 4 || (OP && b[0].l === a[0].l)); };
// One Piece : numéro en bas à droite, nom en bas au centre
const PASSES_OP = [
  [['opnum', 'local', '11', 1000], ['opname', 'clair', '6', 1400]],
  [['opnum', 'net', '11', 1000], ['all', 'clair', '3', 1400]],
  [['opnum', 'local', '11', 1400, true], ['opname', 'local', '6', 1400]]
];
// step(message, cartes trouvées jusqu'ici) est appelé après chaque essai ;
// enough(résultats) permet d'arrêter plus tôt (ex. : la lecture confirme la reconnaissance par l'image)
async function readAndFind(blob, cropped, step, enough) {
  const w = await getWorker();
  const bm = await createImageBitmap(blob);
  const Z = cropped ? Z_CROP : Z_FREE, PP = OP ? PASSES_OP : PASSES;
  let text = '', res = [];
  for (let i = 0; i < PP.length; i++) {
    for (const [k, mode, psm, W, inv] of PP[i]) {
      try { let cv = prep(await zone(bm, Z[k], W), mode); if (inv) cv = invert(cv); text += '\n' + await ocr(w, cv, psm); } catch (e) { }
    }
    res = await findScored(text);
    if (sure(res) || (enough && enough(res)) || i === PP.length - 1) break;
    step && await step('Lecture de la carte… essai ' + (i + 2) + '/' + PP.length, res.map(x => x[0]));
  }
  try { await w.setParameters({ tessedit_pageseg_mode: '3' }); } catch (e) { }
  return { text, rows: res.map(x => x[0]), scored: res };
}
async function readCard(blob) { return (await readAndFind(blob, false)).text; }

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
  if (OP) return opCodes(text).map(c => ({ code: c }));
  // "TG" est souvent lu T1G, 1G, IG, T6… sur les petits caractères blancs des cartes TG
  const T = String(text).toUpperCase().replace(/(?:T1G|T1|1G|IG|T6|7G)(?=\s?[0-9O][0-9OILTA])/g, 'TG');
  const out = [];
  // Galeries (TG05, GG12) : dans ces numéros, les lettres lues sont forcément des chiffres mal lus
  const DIG = { O: '0', I: '1', L: '1', T: '1', A: '1', Z: '2', S: '5', B: '8' };
  for (const m of T.matchAll(/(?<![\/|]\s?)(TG|GG)\s?([0-9OILTAZSB]{2})(?![0-9])/g)) {
    const n = parseInt(m[2].replace(/[OILTAZSB]/g, c => DIG[c]), 10);
    if (n > 0 && n <= 99) out.push({ p: m[1], n, off: 0 });
  }
  for (const m of T.matchAll(/([A-Z]{0,4}\s?[0-9OIL]{1,3})\s*[\/|]\s*[:\-.,']?\s*([A-Z]{0,4}\s?[0-9OIL]{2,3})/g)) {
    const a = splitNo(m[1]), b = splitNo(m[2]);
    if (a && b && /\d/.test(m[0])) out.push({ p: a.p.slice(-2), n: a.n, off: b.n });
  }
  // numéros sans "/total" : TG05, GG12, SV045…
  for (const m of T.matchAll(/\b(TG|GG|SV|RC)\s?([0-9O]{2,3})\b/g)) {
    const a = splitNo(m[1] + m[2]); if (a) out.push({ p: a.p, n: a.n, off: 0 });
  }
  return out;
}
// One Piece : « OP09-118 », « ST15-001 », « EB02-017 », « P-027 » (tirets et zéros souvent mal lus)
function opCodes(text) {
  const T = String(text).toUpperCase().replace(/[–—_~]/g, '-'), out = new Set();
  const D = s => s.replace(/O/g, '0').replace(/[IL]/g, '1');
  for (const m of T.matchAll(/\b(OP|0P|ST|EB|PRB)\s?([0-9OIL]{2})\s?[-.]?\s?([0-9OIL]{3})\b/g)) out.add((m[1] === '0P' ? 'OP' : m[1]) + D(m[2]) + '-' + D(m[3]));
  for (const m of T.matchAll(/\bP\s?-\s?([0-9OIL]{3})\b/g)) out.add('P-' + D(m[1]));
  return [...out];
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
async function findScored(text) {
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
    if (OP) { if (nums.some(x => x.code === r.l)) s += 10; }
    else if (nums.length) {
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
  return [...score.entries()].sort((x, y) => y[1] - x[1]).slice(0, 12);
}
async function findCards(text) { return (await findScored(text)).map(x => x[0]); }
function manualSearch(q) {
  return A().loadSearch().then(rs => {
    if (OP) {
      const codes = opCodes(q), words = N(String(q).replace(/\b(OP|ST|EB|PRB|P)\s?\d{0,2}\s?-?\s?\d{3}\b/gi, '')).split(' ').filter(Boolean);
      if (!codes.length && !words.length) return [];
      return rs.filter(r => (!codes.length || codes.includes(r.l)) && words.every(w => r.k.includes(w))).slice(0, 40);
    }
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
  const G = OP ? 'One Piece' : 'Pokémon';
  const title = ('Carte ' + G + ' ' + d.n + ' ' + no + variante + ' – ' + d.set + ' – FR').slice(0, 100);
  const lines = [
    'Carte ' + G + ' ' + d.n + ' – ' + d.set + (d.bloc ? ' (' + d.bloc + ')' : ''),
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
    (OP ? [tag('onepiece'), tag('one piece card game'), tag(d.n), '#tcg'] : [tag('pokemon'), tag('carte pokemon'), tag(d.n), tag(d.set), '#tcg']).join(' ')
  ];
  return { title, desc: lines.filter(x => x !== null).join('\n').trim() };
}

/* ---------- Écrans ---------- */
// Vendre demande un compte (comme Mes classeurs)
function gate() {
  const au = window.AUTH;
  if (!au || au.user === undefined) { root().innerHTML = '<p class="stl">Connexion…</p>'; return false; }
  if (!au.enabled) { root().innerHTML = '<div class="bin-hero"><h2>Vendre</h2><p class="mute">Cet espace demande un compte, mais la connexion n\'est pas encore activée sur le site.</p></div>'; return false; }
  if (au.user) { useUser(au.user.uid); return true; }
  closeCam();
  root().innerHTML =
    '<div class="bin-hero"><h2>Vendre</h2><p>Connecte-toi pour scanner tes cartes et préparer tes annonces Vinted : reconnaissance de la carte, <b>prix conseillé</b> selon l\'état, titre et description prêts à copier.</p>' +
    '<p class="mute">« Mes cartes », « Mon scellé » et l\'encyclopédie restent accessibles sans compte.</p></div>' + au.loginForm();
  return false;
}
function draw() {
  if (!gate()) return;
  if (view.mode === 'edit') return drawEdit();
  if (view.mode === 'scan') return drawScan();
  if (view.mode === 'pay') return drawPay();
  drawList();
}
/* ---------- Abonnement VIP : essai gratuit puis abonnement (vip.js ; inactif tant que VIP_ON = false) ---------- */
const VIPx = () => window.VIP;
async function vipGate() {
  const V = VIPx(); if (!V || !V.on) return true;
  const r = await V.canCreate(me()); if (r.ok) return true;
  scan = null; view = { mode: 'pay', raison: r.raison }; draw(); window.scrollTo(0, 0); return false;
}
function drawPay() {
  const V = VIPx(), n = V ? V.ESSAI : 3, email = view.raison === 'email';
  root().innerHTML = '<div class="ven-pay">' + I('zap') +
    (email ? '<h2>Confirme ton adresse e-mail</h2><p>Pour profiter de tes ' + n + ' annonces gratuites, confirme d\'abord ton adresse e-mail : clique sur le lien reçu à l\'inscription.</p>' +
        '<div class="acts-h"><button type="button" class="primary" id="vmailre">Renvoyer l\'e-mail</button><button type="button" id="vback">Retour</button></div>'
      : '<h2>Tu as utilisé tes ' + n + ' annonces gratuites</h2><p>Passe VIP pour créer des annonces sans limite, avec les prix FR détaillés, le badge VIP et les nouveautés en premier.</p>' +
        '<p class="mute">Tes annonces déjà créées restent visibles et modifiables.</p>' +
        '<div class="acts-h"><button type="button" class="primary" data-vip-open>Découvrir le VIP</button><button type="button" id="vback">Retour à mes annonces</button></div>') +
    '<p class="stl" id="vpaymsg"></p></div>';
}
async function essaiInfo() {
  const V = VIPx(), el = $('#vEssai'); if (!el || !V || !V.on || V.isVip()) return;
  const r = await V.canCreate(me()); if (!el.isConnected) return;
  el.innerHTML = r.ok ? 'Il te reste <b>' + r.reste + '</b> annonce' + (r.reste > 1 ? 's' : '') + ' gratuite' + (r.reste > 1 ? 's' : '') + ' · <button type="button" class="linkb" data-vip-open>Passer VIP</button>'
    : 'Annonces gratuites utilisées · <button type="button" class="linkb" data-vip-open>Passer VIP pour continuer</button>';
  el.hidden = false;
}
function drawList() {
  const st = { pret: 'Prête', pub: 'Publiée', vendu: 'Vendue' };
  const list = drafts.filter(inGame).sort((a, b) => b.created - a.created);
  const tot = list.filter(d => d.statut !== 'vendu').reduce((s, d) => s + num(d.prix), 0);
  root().innerHTML =
    '<div class="page-head"><div><h2>Vendre</h2><p>Scanne une carte : l\'app la reconnaît, propose un prix et prépare l\'annonce Vinted (titre, description, prix), prête à copier.</p></div>' +
    '<div class="acts-h ven-go"><button type="button" id="vman">' + I('search') + 'Chercher</button>' +
    '<label class="btn">' + I('image') + 'Importer une photo<input id="vpick" type="file" accept="image/*" hidden></label>' +
    '<button type="button" id="vlive" class="primary">' + I('camera') + 'Scanner une carte</button><input id="vcam" type="file" accept="image/*" capture="environment" hidden></div></div>' +
    '<p class="ven-essai" id="vEssai" hidden></p>' +
    '<h3 class="section-t" style="margin-top:8px">Mes annonces <span class="mute">' + list.length + (list.length ? ' · ' + esc(eur(tot)) + ' à vendre' : '') + '</span></h3>' +
    (list.length ? '<div class="ven-list">' + list.map(d =>
      '<button type="button" class="ven-item" data-d="' + esc(d.id) + '">' +
      '<span class="ven-th">' + (photoUrl(d.photo) || d.img ? '<img alt="" src="' + esc(photoUrl(d.photo) || A().offImg(d.img)) + '">' : '') + '</span>' +
      '<span class="ven-tx"><b>' + esc(d.n) + '</b><small>' + esc(d.set) + ' · ' + esc(fno(d.l, d.off)) + '</small>' +
      '<span class="ven-st ' + esc(d.statut || 'pret') + '">' + esc(st[d.statut] || 'Prête') + '</span></span>' +
      '<span class="ven-pr">' + esc(eur(d.prix)) + '</span></button>').join('') + '</div>'
      : '<div class="panel mute">Aucune annonce pour l\'instant. Scanne ta première carte pour préparer une annonce.</div>') +
    '<details class="ven-ship"><summary>Mon texte d\'envoi (ajouté à chaque annonce)</summary>' +
    '<textarea id="vship" rows="4">' + esc(ship()) + '</textarea><p class="mute">Enregistré automatiquement.</p></details>' +
    '<p class="mute ven-acct">Connecté : ' + esc(window.AUTH.user.email) + ' · <button type="button" class="linkb" data-auth="out">Se déconnecter</button></p>';
  essaiInfo();
}
function drawScan() {
  const s = scan || {};
  let h = '<div class="ven-top"><button type="button" id="vback" class="ghost">' + I('back') + 'Retour</button><h2>Quelle carte ?</h2></div>';
  if (s.url) h += '<img class="ven-shot" alt="Ta photo" src="' + esc(s.url) + '">';
  if (s.busy) h += '<p class="stl ven-busy">' + esc(s.busy) + '</p>';
  if (s.cands && s.cands.length) {
    h += '<p>' + (s.busy && s.partial ? 'Premières propositions (je continue à chercher) — touche la bonne si elle y est :' : s.fromText ? 'Voici les cartes qui correspondent le mieux. Touche la bonne :' : 'Résultats :') + '</p><div class="ven-cands">' +
      s.cands.map((x, i) => '<button type="button" class="ven-cand" data-c="' + i + '">' +
        (x.img ? '<img alt="" loading="lazy" src="' + esc(x.img) + '">' : '<span class="ven-noimg">?</span>') +
        '<b>' + esc(x.n) + '</b><small>' + esc(x.setName) + ' · ' + esc(fno(x.l, x.off)) + '</small>' +
        '<small>' + (x.p ? 'Cote ' + esc(eur(x.p)) : 'Pas de cote') + '</small></button>').join('') + '</div>';
  } else if (s.done) h += '<p>' + (s.fromText ? 'Je n\'ai pas réussi à lire la carte. Cherche-la par son nom et son numéro :' : 'Aucune carte trouvée.') + '</p>';
  h += '<form id="vsf" class="ven-sf"><input id="vsq" placeholder="' + (OP ? 'Ex. : Luffy OP09-118' : 'Ex. : Dracaufeu 4/102') + '" autocomplete="off" value="' + esc(s.q || '') + '"><button class="primary">' + I('search') + 'Chercher</button></form>' +
    '<p class="mute">' + (OP ? 'Astuce : le numéro est en bas à droite de la carte (ex. OP09-118).' : 'Astuce : le numéro est en bas de la carte (ex. 025/165).') + '</p>';
  root().innerHTML = h;
}
async function candsFrom(rows) {
  const out = [];
  for (const r of rows.slice(0, 12)) {
    try {
      const f = await cardFull(r); if (!f) continue;
      out.push({ r, img: cardImg(f.c), n: f.c.n, l: f.c.l, off: OP ? '' : f.set.official || '', setName: f.set.name, p: f.c.p || 0 });
    } catch (e) { }
  }
  return out;
}
// lignes de recherche (comme loadSearch) à partir d'identifiants de cartes
let byId = null;
async function rowsOf(ids) {
  if (!byId) byId = new Map((await A().loadSearch()).map(r => [r.i, r]));
  return ids.map(id => byId.get(id)).filter(Boolean);
}
// Combine l'image (similarités) et la lecture du texte (scores). Le texte ne prend le dessus
// que s'il est sûr (nom + numéro) ; sinon l'image décide et le texte ne fait que départager
// (ex. « Évolution de : Dracaufeu-V » écrit sur un Dracaufeu VMAX).
async function fuse(scored, img) {
  const sc = new Map();
  if (img && img.length) {
    const top = img[0][1], rows = await rowsOf(img.map(x => x[0]));
    const sim = new Map(img);
    for (const r of rows) sc.set(r, Math.max(0, 100 * (sim.get(r.i) - (top - 0.1))));
  }
  const w = !img || !img.length || sure(scored || []) ? 1 : 0.5;
  for (const [r, s] of scored || []) {
    const k = [...sc.keys()].find(x => x.i === r.i) || r;
    sc.set(k, (sc.get(k) || 0) + s * w);
  }
  return [...sc.entries()].filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => x[0]);
}
async function startScan(file, cropped) {
  if (!file) return;
  const blob = await A().shrink(file, 1800) || file;
  scan = { blob, url: URL.createObjectURL(blob), busy: 'Reconnaissance de la carte…', fromText: true };
  const my = scan; view = { mode: 'scan' }; draw();
  const live = () => view.mode === 'scan' && scan === my;
  let img = null;   // résultat de la reconnaissance par l'image : [[idCarte, similarité], …]
  const show = async rows => { const c = await candsFrom(rows); if (live()) { scan.cands = c; scan.partial = true; draw(); } };
  const step = async (t, rows) => {
    if (!live()) return;
    scan.busy = t;
    if (rows && rows.length && !img) await show(rows);          // propositions de la lecture, tant que l'image n'a rien donné
    else { const b = $('.ven-busy'); if (b) b.textContent = t; }
  };
  try {
    await A().loadIndex();
    // 1. Reconnaissance par l'image (rapide) : premières propositions en quelques secondes
    const imgP = (window.RECO ? window.RECO.match(blob, !!cropped, t => step(t)) : Promise.resolve(null))
      .then(async r => {
        if (!r || !r.length || !live()) return;
        img = r;
        const rows = await rowsOf(r.slice(0, 12).map(x => x[0]));
        if (live() && !scan.done) { scan.busy = 'Vérification avec le texte de la carte…'; await show(rows); }
      }).catch(() => null);
    // 2. Lecture du texte (nom, numéro) : confirme ou corrige ; s'arrête dès qu'elle est d'accord avec l'image
    const agree = res => img && res[0] && res[0][0].i === img[0][0] && res[0][1] >= 8;
    const { scored } = await readAndFind(blob, !!cropped, step, agree);
    await imgP;
    if (!live()) return;
    const c = await candsFrom(await fuse(scored, img));
    if (view.mode !== 'scan' || scan !== my) return;
    scan.cands = c;
  } catch (e) { if (scan === my) scan.cands = []; }
  if (view.mode !== 'scan' || scan !== my) return;
  scan.busy = ''; scan.done = true; scan.partial = false;
  draw();
}

/* ---------- Viseur : caméra dans l'app, cadre de carte, flash ---------- */
let cam = null;   // { stream, track, el, torch }
async function openCam() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { $('#vcam').click(); return; }
  const el = document.createElement('div'); el.className = 'ven-ov';
  el.innerHTML = '<video playsinline muted autoplay></video><div class="ven-frame"><i></i><i></i><i></i><i></i></div>' +
    '<p class="ven-tip">Place la carte dans le cadre, bien à plat, sans reflet</p>' +
    '<div class="ven-bar"><button type="button" data-cam="x" aria-label="Fermer">' + I('x') + '</button>' +
    '<button type="button" data-cam="shot" class="ven-shoot" aria-label="Prendre la photo"></button>' +
    '<button type="button" data-cam="torch" aria-label="Flash" hidden>' + I('zap') + '</button></div>';
  document.body.appendChild(el); document.body.style.overflow = 'hidden';
  cam = { el, torch: false };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    if (!cam) { stream.getTracks().forEach(t => t.stop()); return; }
    cam.stream = stream; cam.track = stream.getVideoTracks()[0];
    const v = el.querySelector('video'); v.srcObject = stream; await v.play().catch(() => { });
    const caps = cam.track.getCapabilities ? cam.track.getCapabilities() : {};
    if (caps.torch) el.querySelector('[data-cam=torch]').hidden = false;
    if (caps.focusMode && caps.focusMode.includes('continuous')) cam.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => { });
  } catch (e) {
    closeCam();
    $('#vcam').click();   // pas d'accès à la caméra : appareil photo du téléphone
  }
  el.addEventListener('click', async ev => {
    const b = ev.target.closest('[data-cam]'); if (!b) return;
    const a = b.dataset.cam;
    if (a === 'x') return closeCam();
    if (a === 'torch' && cam && cam.track) {
      cam.torch = !cam.torch;
      cam.track.applyConstraints({ advanced: [{ torch: cam.torch }] }).catch(() => { });
      b.classList.toggle('on', cam.torch); return;
    }
    if (a === 'shot') { const blob = await grab(); closeCam(); if (blob) startScan(blob, true); }
  });
}
function closeCam() {
  if (!cam) return;
  if (cam.stream) cam.stream.getTracks().forEach(t => t.stop());
  cam.el.remove(); document.body.style.overflow = ''; cam = null;
}
// découpe exactement la zone du cadre dans l'image de la caméra
async function grab() {
  const v = cam.el.querySelector('video'), f = cam.el.querySelector('.ven-frame');
  const vw = v.videoWidth, vh = v.videoHeight; if (!vw || !vh) return null;
  const vr = v.getBoundingClientRect(), fr = f.getBoundingClientRect();
  const k = Math.max(vr.width / vw, vr.height / vh);              // object-fit: cover
  const ox = vr.left + (vr.width - vw * k) / 2, oy = vr.top + (vr.height - vh * k) / 2;
  let sx = (fr.left - ox) / k, sy = (fr.top - oy) / k, sw = fr.width / k, sh = fr.height / k;
  sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
  const cv = document.createElement('canvas'); cv.width = Math.round(sw); cv.height = Math.round(sh);
  cv.getContext('2d').drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height);
  return await new Promise(r => cv.toBlob(r, 'image/jpeg', .92));
}
async function pick(i) {
  const x = scan.cands[i]; if (!x) return;
  if (!(await vipGate())) return;
  const f = await cardFull(x.r); if (!f) return;
  const c = f.c;
  let photo = '';
  if (scan.blob) { try { photo = (await A().assets.upload(scan.blob)).id; } catch (e) { } }
  const vs = OP ? [] : String(c.v || '').split(',').map(s => s.trim()).filter(Boolean);
  const d = {
    id: 'v' + Date.now().toString(36), created: Date.now(), statut: 'pret',
    tcg: c.i, n: c.n, l: c.l, off: OP ? '' : f.set.official || '', set: f.set.name, bloc: f.bloc.name, r: c.r || '',
    vs, variante: vs.length === 1 ? vs[0] : (vs.includes('Normale') ? 'Normale' : vs[0] || ''),
    img: c.img || '', cm: c.cm || 0, q: c.q || '', u: c.u || '', x: c.x || 0, cote: c.p || c.p30 || 0, cote30: c.p30 || 0, low: c.pl || 0,
    etat: 'nm', note: '', photo
  };
  if (OP) { d.game = 'op'; if (/parallèle/.test(d.r)) d.variante = 'Parallèle'; }
  d.prix = suggest(d);
  award(me(), gain(d, 'c'));
  if (window.VIP) window.VIP.countCreate(me());
  drafts.push(d); save();
  if (scan.url) URL.revokeObjectURL(scan.url);
  scan = null; view = { mode: 'edit', id: d.id }; draw(); window.scrollTo(0, 0);
}
function drawEdit() {
  const d = drafts.find(x => x.id === view.id); if (!d) { view = { mode: 'list' }; return drawList(); }
  // annonces d'avant : on retrouve l'adresse Cardmarket exacte de la carte (ou son nom, pour la recherche)
  const day = (A().EI && A().EI.updated) || '';   // réessayé à chaque nouvelle mise à jour des données
  if (!d.u && d.tcg && d.qTry !== day) {
    d.qTry = day;
    rowsOf([d.tcg]).then(rs => rs[0] && cardFull(rs[0])).then(f => { if (f && (f.c.q || f.c.u)) { d.q = f.c.q || d.q; d.u = f.c.u || ''; d.x = f.c.x || 0; save(); if (view.id === d.id) draw(); } }).catch(() => { });
  }
  const { title, desc } = texts(d);
  const sug = suggest(d);
  const pu = photoUrl(d.photo);
  const vq = encodeURIComponent((d.n + ' ' + fno(d.l, d.off)).trim());
  root().innerHTML =
    '<div class="ven-top"><button type="button" id="vback" class="ghost">' + I('back') + 'Mes annonces</button><h2>' + esc(d.n) + '</h2></div>' +
    '<div class="ven-ed">' +
    '<div class="ven-ph">' + (pu ? '<img alt="Ta photo" src="' + esc(pu) + '">' : (d.img ? '<img alt="" src="' + esc(A().offImg(d.img, 'high')) + '">' : '')) +
    '<div class="ven-row">' +
    '<label class="btn">' + I('camera') + (pu ? 'Changer la photo' : 'Ajouter ta photo') + '<input id="vrep" type="file" accept="image/*" capture="environment" hidden></label>' +
    (pu ? '<button type="button" id="vshare">' + I('download') + 'Enregistrer la photo</button>' : '') + '</div>' +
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
    '<div class="ven-row"><a class="btn" target="_blank" rel="noopener" href="https://www.vinted.fr/catalog?search_text=' + vq + '">' + I('ext') + 'Prix sur Vinted</a>' +
    '<a class="btn" target="_blank" rel="noopener" href="' + esc(A().cmLink(d)) + '">' + I('ext') + 'Cardmarket</a></div>' +
    '</div></div>' +
    '<div class="ven-out"><div class="ven-hd"><h3>Titre</h3><button type="button" class="cmb" data-copy="t">' + I('copy') + 'Copier</button></div><p class="ven-box" id="vtitle">' + esc(title) + '</p>' +
    '<div class="ven-hd"><h3>Description</h3><button type="button" class="cmb" data-copy="d">' + I('copy') + 'Copier</button></div><pre class="ven-box" id="vdesc">' + esc(desc) + '</pre>' +
    '<div class="ven-hd"><h3>Prix</h3><button type="button" class="cmb" data-copy="p">' + I('copy') + 'Copier</button></div><p class="ven-box">' + esc(eur(d.prix)) + '</p>' +
    '<p class="stl" id="vmsg"></p>' +
    '<div class="ven-row"><label>Statut <select id="vstat"><option value="pret"' + (d.statut === 'pret' ? ' selected' : '') + '>Prête</option><option value="pub"' + (d.statut === 'pub' ? ' selected' : '') + '>Publiée sur Vinted</option><option value="vendu"' + (d.statut === 'vendu' ? ' selected' : '') + '>Vendue</option></select></label>' +
    '<button type="button" class="danger" id="vdel">Supprimer l\'annonce</button></div>' + (d.statut === 'vendu' ? saleBox(d) : '') + '</div>';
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

/* ---------- Prix de vente réel (prix du marché français) ----------
   Quand une annonce passe en « Vendue », on demande le prix auquel la carte est vraiment partie.
   Il est envoyé à Firestore sans nom ni pseudo : ventesFr/{uid}_{annonce} { k, g, p, d, e, v, m }.
   Personne ne peut relire ces ventes depuis le site ; chaque jour, la mise à jour automatique calcule
   la médiane des 90 derniers jours par carte (à partir de 3 ventes) et publie seulement ce résumé. */
const saleRef = d => { const au = window.AUTH, u = me(); return au && au.fb && u ? au.fb.doc(au.db, 'ventesFr', u.uid + '_' + d.id) : null; };
async function sendSale(d) {
  const r = saleRef(d); if (!r || !d.tcg || !(num(d.reel) > 0)) return false;
  await window.AUTH.fb.setDoc(r, {
    k: (OP ? 'op:' : 'pk:') + d.tcg, g: OP ? 'op' : 'pk', p: Math.round(num(d.reel) * 100) / 100,
    d: new Date().toISOString().slice(0, 10), e: String(d.etat || ''), v: String(d.variante || ''), m: num(d.cote) || 0
  });
  return true;
}
async function unsendSale(d) { const r = saleRef(d); if (r && d.reelSent) { try { await window.AUTH.fb.deleteDoc(r); } catch (e) { } } }
function saleBox(d) {
  if (!d.tcg) return '';
  const v = d.reel != null ? d.reel : d.prix;
  return '<div class="ven-sale"><h3>À combien l\'as-tu vendue ?</h3>' +
    '<p class="mute ven-small">Ce prix sert à calculer le <b>prix réel en France</b> de cette carte. Il est partagé <b>anonymement</b> : sans ton nom ni ton pseudo, et uniquement sous forme de moyenne de plusieurs ventes.</p>' +
    '<div class="ven-row"><label>Prix de vente réel (€)<input id="vreel" inputmode="decimal" value="' + esc(String(v || '').replace('.', ',')) + '"></label>' +
    '<button type="button" class="primary" id="vreelok">' + (d.reelSent ? 'Mettre à jour' : 'Valider') + '</button></div>' +
    '<p class="stl" id="vreelmsg">' + (d.reelSent ? 'Merci, ta vente à ' + esc(eur(d.reel)) + ' est prise en compte.' : '') + '</p></div>';
}

/* ---------- Événements ---------- */
function wire() {
  const r = root();
  r.addEventListener('change', async e => {
    const id = e.target.id;
    if (id === 'vcam' || id === 'vpick') { const f = e.target.files[0]; e.target.value = ''; if (f && !(await vipGate())) return; startScan(f); return; }
    if (id === 'vrep') {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      const d = drafts.find(x => x.id === view.id); if (!d) return;
      const b = await A().shrink(f, 1600) || f;
      try { const old = d.photo; d.photo = (await A().assets.upload(b)).id; save(); if (old) A().assets.delete(old).catch(() => { }); } catch (x) { }
      draw(); return;
    }
    if (id === 'vetat') { const d = drafts.find(x => x.id === view.id); const was = suggest(d); upd({ etat: e.target.value }); if (!d.prix || num(d.prix) === was) upd({ prix: suggest(d) }); draw(); return; }
    if (id === 'vvar') { upd({ variante: e.target.value }); draw(); return; }
    if (id === 'vstat') {
      const v = e.target.value, d = drafts.find(x => x.id === view.id);
      upd({ statut: v });
      if (d && (v === 'pub' || v === 'vendu')) { const n = gain(d, 'p') + (v === 'vendu' ? gain(d, 'v') : 0); save(); award(me(), n); }
      if (d && v !== 'vendu' && d.reelSent) { await unsendSale(d); upd({ reelSent: false }); }
      draw(); return;
    }
    if (id === 'vnote') { upd({ note: e.target.value.trim() }); draw(); return; }
    if (id === 'vprix') { const v = num(String(e.target.value).replace(',', '.')); upd({ prix: v > 0 ? Math.round(v * 100) / 100 : 0 }); draw(); return; }
  });
  r.addEventListener('input', e => { if (e.target.id === 'vship' && who) localStorage.setItem(key(LS_SHIP), e.target.value); });
  r.addEventListener('submit', async e => {
    if (e.target.id !== 'vsf') return; e.preventDefault();
    const q = $('#vsq').value.trim(); if (!q) return;
    scan = scan || {}; scan.q = q; scan.busy = 'Recherche…'; scan.fromText = false; draw();
    try { await A().loadIndex(); scan.cands = await candsFrom(await manualSearch(q)); } catch (x) { scan.cands = []; }
    scan.busy = ''; scan.done = true; draw();
  });
  r.addEventListener('click', async e => {
    const t = e.target.closest('button,[data-d]'); if (!t) return;
    if (t.id === 'vlive') { if (!(await vipGate())) return; openCam(); return; }
    if (t.id === 'vback') { view = { mode: 'list' }; draw(); return; }
    if (t.id === 'vmailre') { const m = $('#vpaymsg'); try { await window.AUTH.fb.sendEmailVerification(me()); m.textContent = 'E-mail envoyé : clique sur le lien qu\'il contient, puis recharge la page.'; } catch (x) { m.textContent = 'L\'envoi a échoué, réessaie dans quelques minutes.'; } return; }
    if (t.id === 'vman') { if (!(await vipGate())) return; scan = { fromText: false }; view = { mode: 'scan' }; draw(); setTimeout(() => $('#vsq') && $('#vsq').focus(), 50); return; }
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
    if (t.id === 'vreelok') {
      const d = drafts.find(x => x.id === view.id); if (!d) return;
      const v = num(String(($('#vreel') || {}).value || '').replace(',', '.')), m = $('#vreelmsg');
      if (!(v > 0) || v > 100000) { if (m) m.textContent = 'Indique un prix valide.'; return; }
      upd({ reel: Math.round(v * 100) / 100 });
      try { if (await sendSale(d)) { const first = !d.reelSent; upd({ reelSent: true }); const n = first ? gain(d, 'r') : 0; save(); if (n) award(me(), n); draw(); if (n) { const mm = $('#vreelmsg'); if (mm) mm.textContent += ' +' + n + ' XP'; } } else if (m) m.textContent = 'Connecte-toi pour enregistrer le prix de vente.'; }
      catch (x) { if (m) m.textContent = 'L\'envoi a échoué, réessaie plus tard.'; }
      return;
    }
    if (t.id === 'vdel') {
      const d = drafts.find(x => x.id === view.id); if (!d || !confirm('Supprimer l\'annonce « ' + d.n + ' » ?')) return;
      unsendSale(d);
      if (d.photo) A().assets.delete(d.photo).catch(() => { });
      drafts = drafts.filter(x => x.id !== d.id); save(); view = { mode: 'list' }; draw(); return;
    }
  });
}

wire();
window.addEventListener('auth-change', () => { const v = $('#vVen'); if (v && !v.hidden) draw(); });
window.VEN = {
  route() { if (view.mode === 'scan' && !scan) view = { mode: 'list' }; draw(); },
  _test: { readCard, readAndFind, findCards, numbersIn, prep, zone, fuse, rowsOf, startScan }
};
window.dispatchEvent(new Event('ven-ready'));
