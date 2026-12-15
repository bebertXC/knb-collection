// Abonnement VIP (Stripe, via l'extension Firebase « Run Payments with Stripe »).
// TANT QUE VIP_ON = false : rien ne change pour les utilisateurs (Vendre reste gratuit et illimité,
// la page VIP affiche « Bientôt disponible »).
// Le jour du lancement : installer l'extension, créer les 2 prix dans Stripe, remplir STRIPE ci-dessous, passer VIP_ON à true.
//
// Données écrites par l'extension (schéma officiel) :
//   products/{prod}/prices/{price}            catalogue (lecture publique)
//   customers/{uid}/checkout_sessions/{id}    le site crée la demande, l'extension répond avec { url } ou { error }
//   customers/{uid}/subscriptions/{id}        { status, current_period_end, cancel_at_period_end, items… }
//   jeton de connexion : claim stripeRole = 'vip' (métadonnée firebaseRole = vip sur le produit Stripe)
import { isCreator } from './profil.js';

export const VIP_ON = false;
// Mode test, pour ce navigateur seulement : ouvrir knbcollection.com/?viptest=1 (et ?viptest=0 pour l'arrêter).
// L'abonnement s'active ici sans changer quoi que ce soit pour les autres ; le créateur n'est alors plus VIP d'office.
try { const q = new URLSearchParams(location.search).get('viptest'); if (q === '1') localStorage.setItem('knb-vip-test', '1'); if (q === '0') localStorage.removeItem('knb-vip-test'); } catch (e) { }
export const TEST = (() => { try { return localStorage.getItem('knb-vip-test') === '1'; } catch (e) { return false; } })();
const ON = VIP_ON || TEST;
export const STRIPE = {
  mois: 'price_1Un4IWBK4o84y3SbadtQC8PX',   // prix mensuel 4,99 € (MODE TEST : à remplacer par le prix réel au lancement)
  an: 'price_1Un4JhBK4o84y3SbMVBtKf5r',     // prix annuel 48 € (MODE TEST : à remplacer par le prix réel au lancement)
  region: 'europe-west1',   // région choisie à l'installation de l'extension
  portal: 'ext-firestore-stripe-payments-createPortalLink'
};
export const ESSAI = 3;     // annonces Vendre gratuites, au total, par compte
export const PLANS = [
  { id: 'mois', nom: 'Mensuel', prix: '4,99 €', per: 'par mois', note: 'Sans engagement, résiliable à tout moment' },
  { id: 'an', nom: 'Annuel', prix: '48 €', per: 'par an', note: 'Soit 4 € par mois : 2 mois offerts', top: true }
];
export const PERKS = [
  ['zap', 'Vendre en illimité', 'Crée autant d\'annonces que tu veux, après tes ' + ESSAI + ' annonces gratuites.'],
  ['tag', 'Prix FR détaillés', 'Le prix des cartes françaises selon leur état (Near Mint, Excellent, Played…).'],
  ['user', 'Badge VIP', 'Un badge VIP sur ta carte de profil, visible par les autres membres.'],
  ['plus', 'Les nouveautés en premier', 'Population et ventes des cartes gradées, alertes de prix… réservées aux VIP.']
];

const AU = () => window.AUTH;
const A = () => window.APP;
const esc = s => A().esc(s);
const I = n => A().ico(n);
const $ = s => document.querySelector(s);

/* ---------- Statut de l'utilisateur ---------- */
let st = { vip: false, createur: false, sub: null, loaded: false };
async function refresh() {
  const au = AU(), u = au && au.user;
  const next = { vip: false, createur: false, sub: null, loaded: true };
  if (u) {
    if (isCreator(u) && !TEST) { next.vip = true; next.createur = true; }
    if (ON && au.fb) {
      try { const t = await u.getIdTokenResult(true); if (t.claims && t.claims.stripeRole === 'vip') next.vip = true; } catch (e) { }
      try {
        const fb = au.fb, q = fb.query(fb.collection(au.db, 'customers', u.uid, 'subscriptions'), fb.where('status', 'in', ['active', 'trialing']));
        const s = await fb.getDocs(q);
        if (!s.empty) {
          const d = s.docs[0].data(), it = d.items && d.items[0], pr = it && it.price;
          const end = d.current_period_end && (d.current_period_end.toDate ? d.current_period_end.toDate() : new Date(d.current_period_end.seconds * 1000));
          next.sub = { plan: pr && pr.recurring && pr.recurring.interval === 'year' ? 'an' : 'mois', fin: end, stop: !!d.cancel_at_period_end, statut: d.status };
          next.vip = true;
        }
      } catch (e) { }
    }
  }
  st = next;
  window.dispatchEvent(new Event('vip-change'));
}
window.addEventListener('auth-change', refresh);
export const isVip = () => st.vip;
export const state = () => st;

/* ---------- Essai gratuit de Vendre : compteur par compte (Firestore essaisVendre/{uid} ; la règle n'autorise
   qu'à ajouter 1 et interdit la suppression, pour qu'on ne puisse pas remettre son compteur à zéro) ---------- */
const essaiRef = u => AU().fb.doc(AU().db, 'essaisVendre', u.uid);
export async function essaiUsed(u) {
  try { const s = await AU().fb.getDoc(essaiRef(u)); return s.exists() ? Number(s.data().n) || 0 : 0; } catch (e) { return 0; }
}
// avant de créer une annonce : { ok, reste, raison }
export async function canCreate(u) {
  if (!ON || isVip()) return { ok: true, reste: Infinity };
  if (!u) return { ok: false, raison: 'login' };
  const pw = (u.providerData || []).some(p => p.providerId === 'password');
  if (pw && !u.emailVerified) return { ok: false, raison: 'email' };
  const n = await essaiUsed(u);
  return n < ESSAI ? { ok: true, reste: ESSAI - n } : { ok: false, raison: 'essai', reste: 0 };
}
// après la création d'une annonce (les annonces supprimées ne rendent pas de crédit)
export async function countCreate(u) {
  if (!ON || isVip() || !u) return;
  try { await AU().fb.setDoc(essaiRef(u), { n: AU().fb.increment(1), maj: new Date().toISOString() }, { merge: true }); } catch (e) { }
}

/* ---------- Paiement et gestion ---------- */
async function checkout(plan, btn, msg) {
  const au = AU(), u = au && au.user;
  if (!u) { location.hash = 'compte'; close(); return; }
  const price = STRIPE[plan]; if (!ON || !price) { msg.textContent = 'Le paiement arrive très bientôt.'; return; }
  btn.disabled = true; msg.textContent = 'Ouverture du paiement sécurisé…';
  try {
    const fb = au.fb;
    const ref = await fb.addDoc(fb.collection(au.db, 'customers', u.uid, 'checkout_sessions'), {
      price, mode: 'subscription', allow_promotion_codes: true,
      success_url: location.origin + '/#vip-merci', cancel_url: location.origin + '/#vip'
    });
    const stop = fb.onSnapshot(ref, s => {
      const d = s.data() || {};
      if (d.url) { stop(); location.assign(d.url); }
      if (d.error) { stop(); btn.disabled = false; msg.textContent = 'Le paiement n\'a pas pu s\'ouvrir : ' + (d.error.message || 'erreur'); }
    });
  } catch (e) { btn.disabled = false; msg.textContent = 'Le paiement n\'a pas pu s\'ouvrir. Réessaie dans un instant.'; }
}
async function portal(btn, msg) {
  btn.disabled = true; msg.textContent = 'Ouverture de ton espace d\'abonnement…';
  try {
    const fn = await import('https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js');
    const call = fn.httpsCallable(fn.getFunctions(AU().auth.app, STRIPE.region), STRIPE.portal);
    const r = await call({ returnUrl: location.origin + '/#vip' });
    location.assign(r.data.url);
  } catch (e) { btn.disabled = false; msg.textContent = 'L\'espace d\'abonnement n\'a pas pu s\'ouvrir. Réessaie plus tard.'; }
}

/* ---------- Page « Devenir VIP » (fenêtre, adresse #vip) ---------- */
function dlg() {
  let d = $('#vipDlg'); if (d) return d;
  d = document.createElement('dialog'); d.id = 'vipDlg'; d.className = 'vip-dlg';
  d.innerHTML = '<div class="dh"><h2>Abonnement VIP</h2><button type="button" data-vip-x aria-label="Fermer">' + I('x') + '</button></div><div class="cbody" id="vipB"></div>';
  document.body.appendChild(d);
  d.addEventListener('click', e => {
    if (e.target.closest('[data-vip-x]') || e.target === d) { d.close(); return; }
    const b = e.target.closest('[data-plan]'); if (b) { checkout(b.dataset.plan, b, $('#vipMsg')); return; }
    const p = e.target.closest('#vipPortal'); if (p) { portal(p, $('#vipMsg')); return; }
    if (e.target.closest('#vipLogin')) { d.close(); location.hash = 'compte'; }
  });
  d.addEventListener('close', () => { if (/^#vip/.test(location.hash)) history.replaceState(null, '', '#accueil'); });
  return d;
}
function body(merci) {
  const u = AU() && AU().user, s = st;
  let top = '';
  if (merci) top = '<div class="vip-ok">' + I('zap') + '<div><b>Merci, tu es VIP !</b><p>Ton abonnement est actif. Il peut falloir quelques secondes pour que tous tes avantages s\'affichent.</p></div></div>';
  else if (s.createur) top = '<div class="vip-ok">' + I('zap') + '<div><b>Tu es VIP en tant que créateur du site.</b><p>Tous les avantages sont débloqués sur ton compte.</p></div></div>';
  else if (s.sub) top = '<div class="vip-ok">' + I('zap') + '<div><b>Tu es VIP</b> · formule ' + (s.sub.plan === 'an' ? 'annuelle' : 'mensuelle') +
    '<p>' + (s.sub.fin ? (s.sub.stop ? 'Se termine le ' : 'Prochain renouvellement le ') + esc(s.sub.fin.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })) + '.' : '') + '</p>' +
    '<button type="button" id="vipPortal">Gérer mon abonnement</button></div></div>';
  const plans = s.vip ? '' : '<div class="vip-plans">' + PLANS.map(p => '<div class="vip-plan' + (p.top ? ' top' : '') + '">' + (p.top ? '<span class="vip-best">Le plus avantageux</span>' : '') +
    '<h3>' + esc(p.nom) + '</h3><p class="vip-pr"><b>' + esc(p.prix) + '</b> ' + esc(p.per) + '</p><p class="mute">' + esc(p.note) + '</p>' +
    (!u ? '<button type="button" class="primary" id="vipLogin">Se connecter pour s\'abonner</button>'
      : '<button type="button" class="primary" data-plan="' + p.id + '"' + (ON ? '' : ' disabled') + '>' + (ON ? 'S\'abonner' : 'Bientôt disponible') + '</button>') + '</div>').join('') + '</div>';
  return top +
    '<p class="vip-lead">Soutiens KNB TCG et débloque tous les outils pour ta collection.</p>' +
    '<ul class="vip-perks">' + PERKS.map(p => '<li>' + I(p[0]) + '<div><b>' + esc(p[1]) + '</b><span>' + esc(p[2]) + '</span></div></li>').join('') + '</ul>' +
    plans + '<p class="stl" id="vipMsg"></p>' +
    '<p class="mute vip-legal">Paiement sécurisé par Stripe. Sans engagement : tu peux résilier à tout moment depuis « Gérer mon abonnement », l\'accès reste actif jusqu\'à la fin de la période payée. ' +
    '<a href="cgv.html" target="_blank">Conditions de vente</a> · <a href="confidentialite.html" target="_blank">Confidentialité</a></p>';
}
export function open(merci) { const d = dlg(); $('#vipB').innerHTML = body(merci); if (!d.open) d.showModal(); }
function close() { const d = $('#vipDlg'); if (d && d.open) d.close(); }
function fromHash() { if (location.hash === '#vip') open(false); else if (location.hash === '#vip-merci') { open(true); setTimeout(refresh, 1500); } }
window.addEventListener('hashchange', fromHash);
window.addEventListener('vip-change', () => { const d = $('#vipDlg'); if (d && d.open) $('#vipB').innerHTML = body(location.hash === '#vip-merci'); });

/* ---------- Panneau « Abonnement VIP » (page Mon compte) ---------- */
export function panel() {
  const s = st;
  return '<div class="panel vip-panel"><h3>' + I('zap') + 'Abonnement VIP</h3>' +
    (s.vip ? '<p>' + (s.createur ? 'Tu es VIP en tant que créateur du site.' : 'Tu es VIP. Merci pour ton soutien !') + '</p><button type="button" data-vip-open>Voir mon abonnement</button>'
      : '<p class="mute">Vendre en illimité, prix FR détaillés, badge VIP et les nouveautés en premier. 4,99 € par mois ou 48 € par an.</p><button type="button" class="primary" data-vip-open>Découvrir le VIP</button>') + '</div>';
}
document.addEventListener('click', e => { if (e.target.closest('[data-vip-open]')) { e.preventDefault(); open(false); } });

window.VIP = { on: ON, test: TEST, isVip, state, open, canCreate, countCreate, ESSAI, refresh };
if (document.readyState !== 'loading') fromHash(); else document.addEventListener('DOMContentLoaded', fromHash);
