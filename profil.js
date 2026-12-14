// Carte de visite du profil : XP, niveau et rang (purement esthétique), photo de profil
// et nombre de cartes. La valeur de la collection n'y figure jamais.
const A = () => window.APP;
const AU = () => window.AUTH;
const esc = s => A().esc(s);

/* ---------- XP et niveaux ----------
   XP = ancienneté (10 XP par jour depuis l'inscription) + utilisation de Vendre.
   Niveau L atteint à 10 × L × (L − 1) XP ; le rang dépend du niveau. */
export const XP = { jour: 10, annonce: 20, publiee: 10, vendue: 40, prixReel: 15, maxJour: 150 };
export const RANKS = [
  { id: 'bronze', nom: 'Bronze', niv: 1 },
  { id: 'argent', nom: 'Argent', niv: 6 },
  { id: 'or', nom: 'Or', niv: 10 },
  { id: 'platine', nom: 'Platine', niv: 14 },
  { id: 'diamant', nom: 'Diamant', niv: 20 }
];
// Créateur du site : rang Diamant d'office (identifiant de compte Firebase, jamais l'e-mail)
export const CREATEURS = ['D3bBcCNPZLRhCBozTn9ptqRRTqK2'];
export const isCreator = u => !!(u && CREATEURS.includes(u.uid));
export const xpFor = L => 10 * L * (L - 1);
export const levelOf = xp => { let L = 1; while (xpFor(L + 1) <= xp) L++; return L; };

const created = u => { const t = u && u.metadata && u.metadata.creationTime; const d = t ? new Date(t) : new Date(); return isNaN(d) ? new Date() : d; };
const today = () => new Date().toISOString().slice(0, 10);

// XP gagnée avec Vendre : sur l'appareil + dans le compte (Firestore, champ xpVendre)
const XKEY = uid => 'profil-xp:' + uid;
function xpStore(uid) {
  try { const s = JSON.parse(localStorage.getItem(XKEY(uid))); if (s && typeof s.v === 'number') return s; } catch (e) { }
  return { v: 0, day: '', today: 0 };
}
const xpSave = (uid, s) => { try { localStorage.setItem(XKEY(uid), JSON.stringify(s)); } catch (e) { } };

export function xpOf(u, now = new Date()) {
  const jours = Math.max(0, Math.floor((now - created(u)) / 864e5));
  const vendre = u.xpVendre != null ? Number(u.xpVendre) || 0 : xpStore(u.uid).v;   // profil d'un autre membre : valeur publiée
  const base = jours * XP.jour + vendre;
  const crea = isCreator(u) ? Math.max(0, xpFor(20) - base) : 0;   // créateur : au moins le niveau 20
  return { jours, anc: jours * XP.jour, vendre, crea, total: base + crea };
}

// Ajoute de l'XP gagnée avec Vendre (plafond par jour). cap=false pour le rattrapage des anciennes annonces.
// → XP réellement gagnée
export function award(u, n, cap = true) {
  if (!u || !(n > 0)) return 0;
  const s = xpStore(u.uid), d = today();
  if (s.day !== d) { s.day = d; s.today = 0; }
  const g = cap ? Math.max(0, Math.min(n, XP.maxJour - s.today)) : n;
  if (!g) return 0;
  const before = levelOf(xpOf(u).total);
  s.v += g; if (cap) s.today += g; xpSave(u.uid, s);
  try { const { fb } = AU(), r = ref(u.uid); if (r) fb.setDoc(r, { xpVendre: fb.increment(g) }, { merge: true }).catch(() => { }); } catch (e) { }
  const after = levelOf(xpOf(u).total);
  toast('+' + g + ' XP' + (after > before ? ' · Niveau ' + after + ' !' : ''));
  window.dispatchEvent(new Event('profil-change'));
  return g;
}

function toast(t) {
  const el = document.createElement('div'); el.className = 'xp-toast'; el.textContent = t;
  document.body.appendChild(el); setTimeout(() => el.remove(), 2600);
}

// → { r: rang, lvl: 1..5 (rang), next: rang suivant, niv: niveau, xp, pct: progression vers le niveau suivant, a, b: bornes du niveau }
export function rankOf(u, now = new Date()) {
  const x = xpOf(u, now), niv = levelOf(x.total);
  let i = 0; RANKS.forEach((r, k) => { if (niv >= r.niv) i = k; });
  if (isCreator(u)) i = RANKS.length - 1;
  const a = xpFor(niv), b = xpFor(niv + 1);
  return { r: RANKS[i], lvl: i + 1, next: RANKS[i + 1] || null, niv, xp: x, a, b, pct: Math.max(0, Math.min(100, (x.total - a) / (b - a) * 100)) };
}

/* ---------- Photo : sur l'appareil + dans le compte (Firestore) ---------- */
const KEY = uid => 'profil-photo:' + uid;
const mem = {};
export function photo(uid) {
  if (!uid) return '';
  if (!(uid in mem)) { try { mem[uid] = localStorage.getItem(KEY(uid)) || ''; } catch (e) { mem[uid] = ''; } }
  return mem[uid];
}
function keep(uid, data) {
  mem[uid] = data || '';
  try { data ? localStorage.setItem(KEY(uid), data) : localStorage.removeItem(KEY(uid)); } catch (e) { }
  window.dispatchEvent(new Event('profil-change'));
}
const ref = uid => { const { fb, db } = AU(); return db ? fb.doc(db, 'users', uid, 'profile', 'card') : null; };

let synced = null;
export async function syncPhoto(u) {
  if (!u || synced === u.uid) return; synced = u.uid;
  try {
    const r = ref(u.uid); if (!r) return;
    const s = await AU().fb.getDoc(r);
    const p = s.exists() ? s.data().photo || '' : '';
    if (p !== photo(u.uid)) keep(u.uid, p);
    // XP Vendre : on garde la plus grande des deux (les autres appareils ont pu en ajouter)
    const rx = s.exists() ? Number(s.data().xpVendre) || 0 : 0, lx = xpStore(u.uid);
    if (rx > lx.v) { lx.v = rx; xpSave(u.uid, lx); window.dispatchEvent(new Event('profil-change')); }
  } catch (e) { /* hors ligne ou non autorisé : on garde la copie locale */ }
}

// Recadre au format de l'hexagone et réduit (≈ 20 ko)
async function shrinkPhoto(file) {
  const bm = await createImageBitmap(file);
  const W = 232, H = 264, k = Math.max(W / bm.width, H / bm.height);
  const sw = W / k, sh = H / k;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(bm, (bm.width - sw) / 2, (bm.height - sh) / 2, sw, sh, 0, 0, W, H);
  bm.close && bm.close();
  return c.toDataURL('image/jpeg', 0.82);
}

// → true si enregistrée dans le compte, false si seulement sur cet appareil
export async function setPhoto(u, file) {
  const data = file ? await shrinkPhoto(file) : '';
  keep(u.uid, data);
  try {
    const { fb } = AU(), r = ref(u.uid); if (!r) return false;
    await fb.setDoc(r, { photo: data, updated: fb.serverTimestamp() }, { merge: true });
    return true;
  } catch (e) { return false; }
}

/* ---------- Carte ---------- */
// badge VIP : profil public (champ vip) ou mon propre compte (statut d'abonnement en cours)
const vipOf = u => !!(u.vip || (window.VIP && window.AUTH && window.AUTH.user && u.uid === window.AUTH.user.uid && window.VIP.isVip()));
export function card(u, nCartes) {
  const k = rankOf(u), p = u.photoUrl != null ? u.photoUrl : photo(u.uid), nm = (u.displayName || String(u.email || '?').split('@')[0]).trim();
  const since = created(u).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
  const hud = ['tl', 'tr'].concat(k.lvl > 2 ? ['bl', 'br'] : []).map(c => '<span class="rc-hud ' + c + '"></span>').join('');
  const gems = k.r.id === 'diamant' ? ['tl', 'tr', 'bl', 'br', 'tc', 'bc'].map(c => '<span class="rc-gem ' + c + '"></span>').join('') : '';
  return '<div class="rc rc-' + k.r.id + '" role="img" aria-label="Carte de visite, rang ' + esc(k.r.nom) + '">' +
    '<div class="rc-f"><div class="rc-i">' + hud +
    '<span class="rc-rk">' + esc(k.r.nom.toUpperCase()) + '</span>' +
    '<span class="rc-lv">' + [1, 2, 3, 4, 5].map(x => '<b' + (x <= k.lvl ? ' class="on"' : '') + '></b>').join('') + '</span>' +
    '<span class="rc-hw"><span class="rc-hx"><span class="rc-ph">' + (p ? '<img src="' + esc(p) + '" alt="">' : '<span>' + esc(nm.charAt(0).toUpperCase()) + '</span>') + '</span></span>' +
    '<span class="rc-lvl">NIV. ' + k.niv + '</span></span>' +
    '<span class="rc-nm">' + esc(nm.toUpperCase()) + '</span>' +
    '<span class="rc-dp">' + (isCreator(u) ? 'Créateur du site · depuis ' : 'Membre depuis ') + esc(since) + '</span>' +
    (vipOf(u) ? '<span class="rc-vip" title="Membre VIP">VIP</span>' : '') +
    '<span class="rc-st"><b>' + esc((nCartes || 0).toLocaleString('fr-FR')) + '</b>' + (nCartes > 1 ? 'cartes' : 'carte') + '</span>' +
    '<span class="rc-pg"><i style="width:' + Math.round(k.pct) + '%"></i></span>' +
    '</div></div>' + gems + '</div>';
}
