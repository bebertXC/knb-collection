// Page « Mon compte » : identifiant, e-mail, mot de passe, abonnement (bientôt), déconnexion.
// La connexion Firebase est gérée par classeurs.js (window.AUTH).
import { card, rankOf, photo, setPhoto, syncPhoto, RANKS, XP, xpFor } from './profil.js';
import { panel, loadMine, publish } from './profils.js';
import { panel as svgPanel } from './sauvegarde.js';
import { panel as dashPanel } from './tableau.js';
import { panel as vipPanel } from './vip.js';
const A = () => window.APP;
const AU = () => window.AUTH;
const $ = s => document.querySelector(s);
const root = () => $('#acc');
const esc = s => A().esc(s);
const I = n => A().ico(n);

const initial = u => (u.displayName || u.email || '?').trim().charAt(0).toUpperCase();
const since = u => {
  const t = u.metadata && u.metadata.creationTime; if (!t) return '';
  return 'Membre depuis le ' + new Date(t).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
};

/* ---------- Bouton en haut à droite ---------- */
function drawBtn() {
  const b = $('#tAcc'); if (!b) return;
  const u = AU() && AU().user;
  b.classList.toggle('in', !!u);
  const p = u && photo(u.uid);
  $('#accAv').innerHTML = p ? '<img src="' + esc(p) + '" alt="">' : u ? esc(initial(u)) : I('user');
  if (u) syncPhoto(u);
  $('#accL').textContent = u ? (u.displayName || 'Mon compte') : 'Se connecter';
  b.title = u ? 'Mon compte (' + u.email + ')' : 'Se connecter';
}

/* ---------- Carte de visite ---------- */
function profile(u) {
  const k = rankOf(u), s = A().summary, n = s ? s.nc : 0, f = x => x.toLocaleString('fr-FR');
  const nxt = k.next ? 'Prochain rang : <b>' + esc(k.next.nom) + '</b> au niveau ' + k.next.niv + ' (encore ' + f(xpFor(k.next.niv) - k.xp.total) + ' XP)' : 'Tu as atteint le rang le plus haut. Continue pour monter en niveau !';
  return '<div class="panel acc-prof">' + card(u, n) +
    '<div class="acc-pi"><span class="acc-rk rk-' + k.r.id + '">Rang ' + esc(k.r.nom) + ' · Niveau ' + k.niv + '</span>' +
    '<b class="acc-pn">' + esc(u.displayName || u.email) + '</b>' +
    '<small>' + (u.displayName ? esc(u.email) + ' · ' : '') + esc(since(u)) + '</small>' +
    '<div class="acc-xp"><div class="acc-xph"><span>Niveau ' + k.niv + '</span><span>' + f(k.xp.total - k.a) + ' / ' + f(k.b - k.a) + ' XP</span><span>Niveau ' + (k.niv + 1) + '</span></div>' +
    '<span class="acc-xpb"><i style="width:' + Math.round(k.pct) + '%"></i></span>' +
    '<small>' + f(k.xp.total) + ' XP au total : ' + f(k.xp.anc) + ' d\'ancienneté + ' + f(k.xp.vendre) + ' avec Vendre' + (k.xp.crea ? ' + ' + f(k.xp.crea) + ' de bonus créateur' : '') + '</small></div>' +
    '<p class="acc-nx">' + nxt + '</p>' +
    '<ol class="acc-rl">' + RANKS.map((r, i) => '<li class="' + (i < k.lvl ? 'on' : '') + '"><span class="rk-' + r.id + '">' + esc(r.nom) + '</span><small>niveau ' + r.niv + '</small></li>').join('') + '</ol>' +
    '<details class="acc-how"><summary>Comment gagner de l\'XP</summary><ul>' +
    '<li><b>+' + XP.jour + ' XP</b> par jour depuis ton inscription</li>' +
    '<li><b>+' + XP.annonce + ' XP</b> par annonce créée avec Vendre</li>' +
    '<li><b>+' + XP.publiee + ' XP</b> quand tu la passes en « Publiée sur Vinted »</li>' +
    '<li><b>+' + XP.vendue + ' XP</b> quand tu la passes en « Vendue »</li>' +
    '<li><b>+' + XP.prixReel + ' XP</b> quand tu indiques le prix auquel tu l\'as vraiment vendue</li>' +
    '</ul><p class="mute">Avec Vendre, tu peux gagner jusqu\'à ' + XP.maxJour + ' XP par jour. Le rang change seulement le style de ta carte.</p></details>' +
    '<div class="acts-h"><label class="btn">' + I('camera') + (photo(u.uid) ? 'Changer la photo' : 'Ajouter une photo') + '<input type="file" accept="image/*" id="accPhoto" hidden></label>' +
    (photo(u.uid) ? '<button type="button" class="linkb" id="accPhotoDel">Retirer la photo</button>' : '') + '</div>' +
    '<p class="acc-msg" id="accPhotoMsg"></p></div></div>';
}


/* ---------- Page ---------- */
function draw() {
  drawBtn();
  if ($('#vAcc').hidden) return;
  const au = AU(), r = root();
  if (!au || au.user === undefined) { r.innerHTML = '<p class="stl">Connexion…</p>'; return; }
  if (!au.enabled) { r.innerHTML = '<div class="bin-hero"><h2>Mon compte</h2><p class="mute">La connexion n\'est pas encore activée sur le site.</p></div>'; return; }
  const u = au.user;
  if (!u) {
    r.innerHTML = '<div class="bin-hero"><h2>Mon compte</h2><p>Connecte-toi ou crée un compte pour accéder à <b>Vendre</b> et à <b>Mes classeurs</b>.</p>' +
      '<p class="mute">« Mes cartes », « Mon scellé » et l\'encyclopédie restent accessibles sans compte.</p></div>' + au.loginForm();
    return;
  }
  r.innerHTML =
    '<div class="page-head"><div><h2>Mon compte</h2><p>Tes informations de connexion et ton abonnement.</p></div>' +
    '<div class="acts-h"><button type="button" data-auth="out">' + I('logout') + 'Se déconnecter</button></div></div>' +
    '<div class="acc-grid">' +

    // Carte de visite, puis recherche des profils des membres
    dashPanel(u) + profile(u) + vipPanel() + panel(u) + svgPanel() +

    // Identifiants
    '<div class="panel"><h3>' + I('user') + 'Identifiants</h3>' +
    '<div class="acc-row"><div><span>Adresse e-mail (identifiant de connexion)</span><b>' + esc(u.email) + '</b></div>' +
    (u.emailVerified ? '<span class="badge ok">Vérifiée</span>' : '<div class="acts-h"><span class="badge warn">Non vérifiée</span><button type="button" class="linkb" id="accVerif">Envoyer l\'e-mail de vérification</button></div>') + '</div>' +
    '<form class="acc-f acc-row" id="accName" novalidate><label class="fl">Pseudo (affiché dans l\'appli)<input name="name" maxlength="40" autocomplete="nickname" value="' + esc(u.displayName || '') + '" placeholder="Ex. : KNB"></label>' +
    '<div class="acts-h"><button type="submit">Enregistrer le pseudo</button></div><p class="acc-msg"></p></form>' +
    '<p class="acc-msg" id="accTop"></p></div>' +

    // E-mail
    '<div class="panel"><h3>' + I('mail') + 'Changer d\'adresse e-mail</h3><p class="mute">Un lien de confirmation est envoyé à la nouvelle adresse. Le changement est fait quand tu cliques dessus ; il faudra ensuite te reconnecter.</p>' +
    '<form class="acc-f" id="accMail" novalidate>' +
    '<label class="fl">Nouvelle adresse e-mail<input name="mail" type="email" autocomplete="email" required></label>' +
    '<label class="fl">Mot de passe actuel<input name="pass" type="password" autocomplete="current-password" required></label>' +
    '<div class="acts-h"><button type="submit" class="primary">Changer l\'adresse e-mail</button></div><p class="acc-msg"></p></form></div>' +

    // Mot de passe
    '<div class="panel"><h3>' + I('lock') + 'Changer le mot de passe</h3><p class="mute">6 caractères minimum.</p>' +
    '<form class="acc-f" id="accPass" novalidate>' +
    '<label class="fl">Mot de passe actuel<input name="cur" type="password" autocomplete="current-password" required></label>' +
    '<label class="fl">Nouveau mot de passe<input name="nw" type="password" autocomplete="new-password" minlength="6" required></label>' +
    '<label class="fl">Confirme le nouveau mot de passe<input name="nw2" type="password" autocomplete="new-password" minlength="6" required></label>' +
    '<div class="acts-h"><button type="submit" class="primary">Changer le mot de passe</button><button type="button" class="linkb" id="accForgot">Mot de passe actuel oublié ?</button></div><p class="acc-msg"></p></form></div>' +

    // Abonnement (à venir)
    '<div class="panel acc-soon"><h3>' + I('card') + 'Abonnement et paiement <span class="badge">Bientôt</span></h3>' +
    '<div class="acc-row"><div><span>Formule</span><b>Gratuite</b></div></div>' +
    '<div class="acc-row"><div><span>Moyen de paiement</span><b>Aucun</b></div><button type="button" disabled>Gérer le paiement</button></div>' +
    '<p class="mute" style="margin-top:8px">Tu pourras bientôt choisir une formule et enregistrer ou modifier ta carte ici.</p></div>' +

    // Session
    '<div class="panel"><h3>' + I('logout') + 'Changer d\'utilisateur</h3><p class="mute">Déconnecte-toi pour qu\'une autre personne puisse se connecter à son propre compte sur cet appareil. Les annonces de Vendre et les classeurs sont propres à chaque compte.</p>' +
    '<button type="button" data-auth="out">' + I('logout') + 'Se déconnecter</button></div>' +
    '<p class="mute acc-legal"><a href="confidentialite.html" target="_blank">Confidentialité</a></p>' +
    '</div>';
  window.dispatchEvent(new Event('acc-drawn'));
}

/* ---------- Actions ---------- */
const say = (f, t, ok) => { const p = f.querySelector('.acc-msg') || f; p.textContent = t || ''; p.className = 'acc-msg' + (t ? ok ? ' ok' : ' err' : ''); };
async function reauth(pass) {
  const { fb, auth } = AU();
  await fb.reauthenticateWithCredential(auth.currentUser, fb.EmailAuthProvider.credential(auth.currentUser.email, pass));
}
const busy = (f, on) => f.querySelectorAll('button').forEach(b => { b.disabled = on; });

document.addEventListener('submit', async e => {
  const f = e.target; if (!f.closest('#acc') || !['accName', 'accMail', 'accPass'].includes(f.id)) return;
  e.preventDefault();
  const { fb, auth, errText } = AU(); const u = auth && auth.currentUser; if (!u) return;
  say(f, ''); busy(f, true);
  try {
    if (f.id === 'accName') {
      await fb.updateProfile(u, { displayName: f.elements.name.value.trim().slice(0, 40) || null });
      publish(u, true); draw(); say($('#accName'), 'Pseudo enregistré.', true);
    }
    if (f.id === 'accMail') {
      const mail = f.elements.mail.value.trim(), pass = f.elements.pass.value;
      if (!mail) return say(f, 'Entre la nouvelle adresse e-mail.');
      if (mail.toLowerCase() === u.email.toLowerCase()) return say(f, 'C\'est déjà ton adresse actuelle.');
      if (!pass) return say(f, 'Entre ton mot de passe actuel.');
      await reauth(pass);
      await fb.verifyBeforeUpdateEmail(u, mail);
      f.reset(); say(f, 'Lien envoyé à ' + mail + '. Clique dessus pour confirmer (pense à regarder les spams), puis reconnecte-toi.', true);
    }
    if (f.id === 'accPass') {
      const cur = f.elements.cur.value, nw = f.elements.nw.value, nw2 = f.elements.nw2.value;
      if (!cur) return say(f, 'Entre ton mot de passe actuel.');
      if (nw.length < 6) return say(f, 'Nouveau mot de passe trop court : 6 caractères minimum.');
      if (nw !== nw2) return say(f, 'Les deux nouveaux mots de passe ne sont pas identiques.');
      if (nw === cur) return say(f, 'Le nouveau mot de passe doit être différent de l\'actuel.');
      await reauth(cur);
      await fb.updatePassword(u, nw);
      f.reset(); say(f, 'Mot de passe changé.', true);
    }
  } catch (err) { say(f, errText(err)); }
  finally { busy(f, false); }
});

document.addEventListener('click', async e => {
  const b = e.target.closest('#accVerif, #accForgot'); if (!b) return;
  const { fb, auth, errText } = AU(); const u = auth && auth.currentUser; if (!u) return;
  const f = b.id === 'accVerif' ? $('#accTop') : b.closest('form');
  b.disabled = true;
  try {
    if (b.id === 'accVerif') { await fb.sendEmailVerification(u); say(f, 'E-mail de vérification envoyé à ' + u.email + '.', true); }
    else { await fb.sendPasswordResetEmail(auth, u.email); say(f, 'Un e-mail pour choisir un nouveau mot de passe a été envoyé à ' + u.email + '.', true); }
  } catch (err) { say(f, errText(err)); }
  finally { b.disabled = false; }
});

/* ---------- Photo de profil ---------- */
async function photoAct(file) {
  const u = AU() && AU().auth && AU().auth.currentUser; if (!u) return;
  if (file && !/^image\//.test(file.type)) { say($('#accPhotoMsg'), 'Choisis une image (photo JPG, PNG…).'); return; }
  say($('#accPhotoMsg'), file ? 'Enregistrement de la photo…' : '', true);
  try {
    const online = await setPhoto(u, file);
    draw();
    say($('#accPhotoMsg'), (file ? 'Photo enregistrée' : 'Photo retirée') + (online ? '.' : ' sur cet appareil (elle sera visible seulement ici).'), true);
  } catch (e) { say($('#accPhotoMsg'), 'Impossible de lire cette image. Essaie avec une autre photo.'); }
}
document.addEventListener('change', e => { if (e.target.id === 'accPhoto' && e.target.files[0]) photoAct(e.target.files[0]); });
document.addEventListener('click', e => { if (e.target.closest('#accPhotoDel')) photoAct(null); });

/* ---------- Navigation ---------- */
window.addEventListener('auth-change', draw);
window.addEventListener('profils-ready', () => { if (!$('#vAcc').hidden) draw(); });
window.addEventListener('vip-change', () => { if (!$('#vAcc').hidden) draw(); });
window.addEventListener('profil-change', () => { if ($('#vAcc').hidden) drawBtn(); else draw(); });
window.addEventListener('stats-change', () => { if (!$('#vAcc').hidden) draw(); });
window.ACC = { route: draw, _test: { profile } };
drawBtn();
window.dispatchEvent(new Event('acc-ready'));
