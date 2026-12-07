// Carte de visite du profil : rang selon l'ancienneté du compte (purement esthétique),
// photo de profil et nombre de cartes. La valeur de la collection n'y figure jamais.
const A = () => window.APP;
const AU = () => window.AUTH;
const esc = s => A().esc(s);

// Rangs : mois d'ancienneté depuis l'inscription
export const RANKS = [
  { id: 'bronze', nom: 'Bronze', mois: 0 },
  { id: 'argent', nom: 'Argent', mois: 1 },
  { id: 'or', nom: 'Or', mois: 3 },
  { id: 'platine', nom: 'Platine', mois: 6 },
  { id: 'diamant', nom: 'Diamant', mois: 12 }
];

const addMonths = (d, n) => { const x = new Date(d); x.setMonth(x.getMonth() + n); return x; };
const created = u => { const t = u && u.metadata && u.metadata.creationTime; const d = t ? new Date(t) : new Date(); return isNaN(d) ? new Date() : d; };

// → { r: rang actuel, lvl: 1..5, next: rang suivant ou null, pct: progression vers le suivant, jours: jours restants }
export function rankOf(u, now = new Date()) {
  const c = created(u);
  let i = 0; RANKS.forEach((r, k) => { if (now >= addMonths(c, r.mois)) i = k; });
  const r = RANKS[i], next = RANKS[i + 1] || null;
  if (!next) return { r, lvl: i + 1, next: null, pct: 100, jours: 0 };
  const a = addMonths(c, r.mois), b = addMonths(c, next.mois);
  return { r, lvl: i + 1, next, pct: Math.max(0, Math.min(100, (now - a) / (b - a) * 100)), jours: Math.max(1, Math.ceil((b - now) / 864e5)) };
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
export function card(u, nCartes) {
  const k = rankOf(u), p = photo(u.uid), nm = (u.displayName || u.email.split('@')[0]).trim();
  const since = created(u).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
  const hud = ['tl', 'tr'].concat(k.lvl > 2 ? ['bl', 'br'] : []).map(c => '<span class="rc-hud ' + c + '"></span>').join('');
  const gems = k.r.id === 'diamant' ? ['tl', 'tr', 'bl', 'br', 'tc', 'bc'].map(c => '<span class="rc-gem ' + c + '"></span>').join('') : '';
  return '<div class="rc rc-' + k.r.id + '" role="img" aria-label="Carte de visite, rang ' + esc(k.r.nom) + '">' +
    '<div class="rc-f"><div class="rc-i">' + hud +
    '<span class="rc-rk">' + esc(k.r.nom.toUpperCase()) + '</span>' +
    '<span class="rc-lv">' + [1, 2, 3, 4, 5].map(x => '<b' + (x <= k.lvl ? ' class="on"' : '') + '></b>').join('') + '</span>' +
    '<span class="rc-hx"><span class="rc-ph">' + (p ? '<img src="' + esc(p) + '" alt="">' : '<span>' + esc(nm.charAt(0).toUpperCase()) + '</span>') + '</span></span>' +
    '<span class="rc-nm">' + esc(nm.toUpperCase()) + '</span>' +
    '<span class="rc-dp">Membre depuis ' + esc(since) + '</span>' +
    '<span class="rc-st"><b>' + esc((nCartes || 0).toLocaleString('fr-FR')) + '</b>' + (nCartes > 1 ? 'cartes' : 'carte') + '</span>' +
    '<span class="rc-pg"><i style="width:' + Math.round(k.pct) + '%"></i></span>' +
    '</div></div>' + gems + '</div>';
}
