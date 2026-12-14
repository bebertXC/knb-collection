// Tableau de bord du créateur (page Mon compte) : lit Firestore admin/stats, calculé chaque nuit par tools/stats.mjs.
// Visible et lisible uniquement par les comptes de CREATEURS (règle Firestore « admin »).
import { isCreator } from './profil.js';

const AU = () => window.AUTH;
const A = () => window.APP;
const esc = s => A().esc(s);
const nf = n => n == null ? '–' : Number(n).toLocaleString('fr-FR');

export function panel(u) {
  if (!isCreator(u)) return '';
  return '<div class="panel dash"><h3>' + A().ico('monitor') + 'Tableau de bord <span class="dash-me">visible par toi seul</span></h3>' +
    '<div id="dashBody"><p class="mute">Chargement des statistiques…</p></div></div>';
}

// petit graphique : barres (b) ou courbe (l) ; pts = [{ lab, v }]
function chart(pts, kind) {
  if (pts.length < 2) return '<p class="mute dash-empty">Pas encore assez de jours pour un graphique : il se remplit chaque nuit.</p>';
  const W = 320, H = 120, L = 30, R = 6, T = 8, B = 20, hi = Math.max(1, ...pts.map(p => p.v));
  const X = i => L + (pts.length === 1 ? 0 : i / (pts.length - 1)) * (W - L - R), Y = v => T + (1 - v / hi) * (H - T - B);
  let g = '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + (H - B) + '" y2="' + (H - B) + '" class="dg"/><text x="' + (L - 5) + '" y="' + (T + 4) + '" text-anchor="end">' + nf(hi) + '</text><text x="' + (L - 5) + '" y="' + (H - B + 3) + '" text-anchor="end">0</text>';
  if (kind === 'b') {
    const bw = Math.max(2, (W - L - R) / pts.length - 2);
    g += pts.map((p, i) => { const x = L + i * (W - L - R) / pts.length + 1, y = Y(p.v); return '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (H - B - y).toFixed(1) + '" rx="2"><title>' + esc(p.lab + ' : ' + nf(p.v)) + '</title></rect>'; }).join('');
  } else {
    g += '<path d="' + pts.map((p, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(p.v).toFixed(1)).join(' ') + '" fill="none" class="dl"/>' +
      pts.map((p, i) => '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="2.4"><title>' + esc(p.lab + ' : ' + nf(p.v)) + '</title></circle>').join('');
  }
  g += '<text x="' + L + '" y="' + (H - 5) + '">' + esc(pts[0].lab) + '</text><text x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end">' + esc(pts[pts.length - 1].lab) + '</text>';
  return '<svg class="dchart" viewBox="0 0 ' + W + ' ' + H + '">' + g + '</svg>';
}
const lab = d => new Date(d + 'T00:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const tile = (k, v, s) => '<div class="dk"><span>' + esc(k) + '</span><b>' + v + '</b>' + (s ? '<small>' + s + '</small>' : '') + '</div>';

async function fill() {
  const box = document.getElementById('dashBody'), au = AU(), u = au && au.user; if (!box || !u || !isCreator(u)) return;
  let s;
  try { const r = await au.fb.getDoc(au.fb.doc(au.db, 'admin', 'stats')); s = r.exists() ? r.data() : null; }
  catch (e) { box.innerHTML = '<p class="mute">Lecture impossible : ajoute la règle Firebase « admin » (voir Claude). <small>' + esc(e.code || e.message) + '</small></p>'; return; }
  if (!s) { box.innerHTML = '<p class="mute">Pas encore de statistiques : elles sont calculées chaque nuit vers 5h30.</p>'; return; }
  const n = s.nouveaux || {}, a = s.actifs || {}, pct = (x, t) => t ? Math.round(x / t * 100) + ' % des comptes' : '';
  // nouveaux comptes des 30 derniers jours, jour par jour (0 les jours sans inscription)
  const days = []; for (let i = 29; i >= 0; i--) { const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); days.push({ lab: lab(d), v: (s.parJour || {})[d] || 0 }); }
  const h = (s.hist || []).slice(-90);
  box.innerHTML =
    '<div class="dkpi">' +
      tile('Comptes', nf(s.comptes), '+' + nf(n.j7) + ' cette semaine') +
      tile('Actifs aujourd\'hui', nf(a.j1), 'dernières 24 h') +
      tile('Actifs 7 jours', nf(a.j7), pct(a.j7, s.comptes)) +
      tile('Actifs 30 jours', nf(a.j30), pct(a.j30, s.comptes)) +
      tile('Nouveaux 30 jours', nf(n.j30), '') +
      tile('Profils publics', nf(s.profils), '') +
      tile('Ventes déclarées', nf(s.ventes), nf(s.ventes30) + ' sur 30 jours') +
      tile('Collections sauvegardées', nf(s.sauvegardes), 'dans le compte') +
      (s.vip && window.VIP && window.VIP.on ? tile('Abonnés VIP', nf(s.vip.abonnes), nf(s.vip.mensuels) + ' mensuels · ' + nf(s.vip.annuels) + ' annuels') + tile('Revenu mensuel', (s.vip.mrr || 0).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' }), nf(s.vip.resilies) + ' résiliation(s) en cours') : tile('Abonnés VIP', '–', 'avec le paiement')) +
    '</div>' +
    '<div class="dgrid"><div><h4>Nouveaux comptes, 30 derniers jours</h4>' + chart(days, 'b') + '</div>' +
    '<div><h4>Membres actifs sur 7 jours</h4>' + chart(h.map(x => ({ lab: lab(x.d), v: x.actifs7 || 0 })), 'l') + '</div>' +
    '<div><h4>Nombre total de comptes</h4>' + chart(h.map(x => ({ lab: lab(x.d), v: x.comptes || 0 })), 'l') + '</div></div>' +
    '<p class="mute dash-foot">Mis à jour le ' + esc(new Date(s.maj).toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })) +
      ' · ' + nf(s.verifies) + ' e-mails vérifiés · ' + nf(s.google) + ' connexions Google. Les visites du site arriveront avec Cloudflare.</p>';
}
window.addEventListener('acc-drawn', fill);
