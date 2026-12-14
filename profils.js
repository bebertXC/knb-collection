// Profils publics : chacun peut rendre sa carte de visite visible, puis ses amis la trouvent
// en cherchant son pseudo (page « Mon compte ») ou par un lien #profil/<identifiant>.
// Firestore, collection « profils » (un document par membre visible) :
//   { pseudo, pseudoL (minuscules, pour la recherche), photo, depuis, xpVendre, nPk, nOp, maj }
// Jamais d'e-mail ni de valeur de collection : seulement ce qu'affiche la carte de visite.
import { card, xpOf } from './profil.js';
const A = () => window.APP;
const AU = () => window.AUTH;
const $ = s => document.querySelector(s);
const esc = s => A().esc(s);
const I = n => A().ico(n);

const col = () => { const { fb, db } = AU(); return fb.collection(db, 'profils'); };
const ref = uid => { const { fb, db } = AU(); return fb.doc(db, 'profils', uid); };
const norm = s => A().norm(String(s || '')).trim();

let mine = { uid: null, on: null, data: null };   // mon profil public : on = visible ?
// lit l'état de mon profil public (une fois par connexion)
async function loadMine(u) {
  if (!u) { mine = { uid: null, on: null, data: null }; return mine; }
  if (mine.uid === u.uid && mine.on !== null) return mine;
  mine = { uid: u.uid, on: null, data: null };
  try { const s = await AU().fb.getDoc(ref(u.uid)); mine.on = s.exists(); mine.data = s.exists() ? s.data() : null; }
  catch (e) { mine.on = false; mine.err = e; }
  return mine;
}
// ce que montre ma carte, à publier
function payload(u) {
  const x = xpOf(u), s = A().summary, game = window.GAME === 'op' ? 'nOp' : 'nPk';
  const old = mine.data || {};
  const p = (localStorage.getItem('profil-photo:' + u.uid) || '');
  const pseudo = (u.displayName || '').trim().slice(0, 40);
  return {
    pseudo, pseudoL: norm(pseudo), photo: p.length < 150000 ? p : '',
    depuis: (u.metadata && u.metadata.creationTime) ? new Date(u.metadata.creationTime).toISOString() : '',
    xpVendre: x.vendre,
    nPk: game === 'nPk' && s ? s.nc : Number(old.nPk) || 0,
    nOp: game === 'nOp' && s ? s.nc : Number(old.nOp) || 0,
    maj: AU().fb.serverTimestamp(),
    // badge VIP public (seulement une fois l'abonnement lancé : la règle Firestore vérifie le statut dans le jeton de connexion)
    ...(window.VIP && window.VIP.on ? { vip: !!window.VIP.isVip() } : {})
  };
}
let lastPub = 0;
export async function publish(u, force) {
  if (!u || !mine.on) return;
  if (!force && Date.now() - lastPub < 5 * 60e3) return;
  lastPub = Date.now();
  try { const d = payload(u); await AU().fb.setDoc(ref(u.uid), d); mine.data = d; } catch (e) { }
}
export async function setVisible(u, on) {
  if (on) {
    if (!(u.displayName || '').trim()) throw new Error('pseudo');
    const d = payload(u); await AU().fb.setDoc(ref(u.uid), d); mine = { uid: u.uid, on: true, data: d }; lastPub = Date.now();
  } else { await AU().fb.deleteDoc(ref(u.uid)); mine = { uid: u.uid, on: false, data: null }; }
}
export const isVisible = () => mine.on;
export { loadMine };

// recherche par début de pseudo (sans accents, sans majuscules)
async function search(q) {
  const { fb } = AU(), k = norm(q); if (!k) return [];
  const s = await fb.getDocs(fb.query(col(), fb.where('pseudoL', '>=', k), fb.where('pseudoL', '<=', k + ''), fb.orderBy('pseudoL'), fb.limit(12)));
  return s.docs.map(d => ({ uid: d.id, ...d.data() }));
}
// « utilisateur » fictif pour dessiner la carte d'un autre membre
const asUser = p => ({ uid: p.uid, vip: !!p.vip, displayName: p.pseudo, email: '', photoUrl: p.photo || '', xpVendre: Number(p.xpVendre) || 0, metadata: { creationTime: p.depuis || new Date().toISOString() } });
const total = p => (Number(p.nPk) || 0) + (Number(p.nOp) || 0);

/* ---------- Panneau « Profils » de la page Mon compte ---------- */
export function panel(u) {
  const on = mine.uid === u.uid ? mine.on : null;
  const link = location.origin + location.pathname + '#profil/' + u.uid;
  return '<div class="panel pf-panel"><h3>' + I('user') + 'Mon profil public</h3>' +
    '<p class="mute">Pour voir la carte d\'un ami, touche la loupe en haut de l\'écran et tape son pseudo.</p>' +
    '<div class="pf-me"><label class="chk"><input type="checkbox" id="pfVis"' + (on ? ' checked' : '') + (on === null ? ' disabled' : '') + '> Rendre mon profil visible</label>' +
    '<p class="mute">Les autres membres pourront trouver ta carte de visite avec ton pseudo' + (u.displayName ? ' (« ' + esc(u.displayName) + ' »)' : '') + ' : rang, niveau, photo, ancienneté et nombre de cartes. Jamais ton e-mail ni la valeur de ta collection.</p>' +
    (on ? '<div class="acts-h"><button type="button" id="pfShare">' + I('copy') + 'Copier le lien de mon profil</button></div><p class="mute pf-link">' + esc(link) + '</p>' : '') +
    '<p class="acc-msg" id="pfMsg"></p></div></div>';
}
function showResults(box, list) {
  if (!box) return;
  box.innerHTML = list.length ? list.map(p =>
    '<button type="button" class="pf-it" data-pf="' + esc(p.uid) + '"><span class="pf-av">' + (p.photo ? '<img src="' + esc(p.photo) + '" alt="">' : esc((p.pseudo || '?').charAt(0).toUpperCase())) + '</span>' +
    '<span class="pf-tx"><b>' + esc(p.pseudo || 'Membre') + '</b><small>' + total(p).toLocaleString('fr-FR') + ' carte' + (total(p) > 1 ? 's' : '') + '</small></span>' + I('arrow') + '</button>').join('')
    : '<p class="mute">Aucun membre visible avec ce pseudo.</p>';
  box._list = list;
}

/* ---------- Fenêtre : carte d'un membre ---------- */
function dlg() {
  let d = $('#pfDlg'); if (d) return d;
  d = document.createElement('dialog'); d.id = 'pfDlg'; d.className = 'pf-dlg';
  d.innerHTML = '<div class="dh"><h2 id="pfDlgT">Profil</h2><button type="button" data-pf-x aria-label="Fermer">' + I('x') + '</button></div><div class="cbody" id="pfDlgB"></div>';
  document.body.appendChild(d);
  d.addEventListener('click', e => { if (e.target.closest('[data-pf-x]') || e.target === d) d.close(); });
  d.addEventListener('close', () => { if (/^#profil\//.test(location.hash)) history.replaceState(null, '', '#accueil'); });
  return d;
}
async function openProfile(uid, known) {
  const d = dlg(), b = $('#pfDlgB');
  $('#pfDlgT').textContent = 'Profil';
  b.innerHTML = '<p class="stl">Chargement…</p>'; if (!d.open) d.showModal();
  const au = AU();
  if (!au || !au.user) { b.innerHTML = '<p>Connecte-toi pour voir les profils des membres.</p>' + (au && au.loginForm ? au.loginForm() : ''); return; }
  try {
    let p = known;
    if (!p) { const s = await au.fb.getDoc(ref(uid)); p = s.exists() ? { uid, ...s.data() } : null; }
    if (!p) { b.innerHTML = '<p>Ce profil n\'existe pas ou n\'est plus visible.</p>'; return; }
    $('#pfDlgT').textContent = p.pseudo || 'Profil';
    b.innerHTML = '<div class="pf-card">' + card(asUser(p), total(p)) + '</div>';
  } catch (e) { b.innerHTML = '<p>' + esc(au.errText ? au.errText(e) : 'Impossible de charger ce profil.') + '</p>'; }
}

/* ---------- Fenêtre : chercher un membre (loupe de la barre du haut) ---------- */
function openSearch() {
  let d = $('#pfFind');
  if (!d) {
    d = document.createElement('dialog'); d.id = 'pfFind'; d.className = 'pf-dlg';
    d.innerHTML = '<div class="dh"><h2>Chercher un membre</h2><button type="button" data-pf-x aria-label="Fermer">' + I('x') + '</button></div><div class="cbody" id="pfFindB"></div>';
    document.body.appendChild(d);
    d.addEventListener('click', e => { if (e.target.closest('[data-pf-x]') || e.target === d) d.close(); });
  }
  const b = $('#pfFindB'), au = AU();
  if (!au || !au.user) {
    b.innerHTML = '<p>Connecte-toi pour chercher les profils des membres.</p><div class="acts-h"><a class="btn primary" href="#compte" data-pf-x>' + I('user') + 'Se connecter</a></div>';
  } else if (!b.querySelector('.pf-sf')) {
    b.innerHTML = '<p class="mute">Tape le pseudo d\'un ami (ou son début) pour voir sa carte de visite.</p>' +
      '<form class="pf-sf" autocomplete="off"><input name="q" type="search" placeholder="Pseudo d\'un membre" maxlength="40" aria-label="Pseudo d\'un membre"><button class="primary">' + I('search') + 'Chercher</button></form>' +
      '<div class="pf-res"></div>' +
      (mine.on ? '' : '<p class="mute pf-hint">Pour que tes amis te trouvent aussi, coche « Rendre mon profil visible » dans <a href="#compte" data-pf-x>Mon compte</a>.</p>');
  }
  if (!d.open) d.showModal();
  const q = b.querySelector('input[name=q]'); if (q) { q.focus(); q.select(); }
}
document.addEventListener('click', e => { if (e.target.closest('#tFind')) openSearch(); });
window.addEventListener('auth-change', () => { const b = $('#pfFindB'); if (b) b.innerHTML = ''; });

/* ---------- Événements ---------- */
document.addEventListener('submit', async e => {
  if (!e.target.classList.contains('pf-sf')) return; e.preventDefault();
  const q = e.target.elements.q.value, box = e.target.nextElementSibling; if (!norm(q)) return;
  box.innerHTML = '<p class="stl">Recherche…</p>';
  try { showResults(box, await search(q)); } catch (err) { box.innerHTML = '<p class="acc-msg err">' + esc(AU().errText(err)) + '</p>'; }
});
document.addEventListener('click', async e => {
  const it = e.target.closest('[data-pf]');
  if (it) { const l = (it.closest('.pf-res') || {})._list || []; openProfile(it.dataset.pf, l.find(x => x.uid === it.dataset.pf)); return; }
  if (e.target.closest('#pfShare')) {
    const u = AU().user, link = location.origin + location.pathname + '#profil/' + u.uid;
    try { await navigator.clipboard.writeText(link); $('#pfMsg').textContent = 'Lien copié : envoie-le à tes amis.'; $('#pfMsg').className = 'acc-msg ok'; }
    catch (x) { $('#pfMsg').textContent = 'Copie impossible : sélectionne le lien à la main.'; }
  }
});
document.addEventListener('change', async e => {
  if (e.target.id !== 'pfVis') return;
  const u = AU().user, box = e.target, msg = $('#pfMsg'); if (!u) return;
  box.disabled = true;
  try {
    await setVisible(u, box.checked);
    window.dispatchEvent(new Event('profil-change'));
  } catch (err) {
    box.checked = !box.checked;
    msg.textContent = err.message === 'pseudo' ? 'Choisis d\'abord un pseudo (plus haut), puis coche cette case.' : AU().errText(err);
    msg.className = 'acc-msg err';
  } finally { box.disabled = false; }
});
// lien partagé #profil/<identifiant>
function fromHash() { const m = location.hash.match(/^#profil\/([A-Za-z0-9]{10,40})$/); if (m && AU() && AU().user !== undefined) openProfile(m[1]); }
window.addEventListener('hashchange', fromHash);
window.addEventListener('auth-change', async () => {
  const u = AU() && AU().user;
  await loadMine(u);
  if (u) { publish(u); fromHash(); }
  window.dispatchEvent(new Event('profils-ready'));
});
window.addEventListener('stats-change', () => { const u = AU() && AU().user; if (u) publish(u); });
window.PROFILS = { openProfile, openSearch, publish, _test: { search, asUser } };
window.addEventListener('profil-change', () => { const u = AU() && AU().user; if (u && mine.on) publish(u, true); });
window.addEventListener('vip-change', () => { const u = AU() && AU().user; if (u && window.VIP && window.VIP.on && mine.on) publish(u, true).catch(() => { }); });
