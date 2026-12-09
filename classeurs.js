// Onglet « Mes classeurs » : comptes (Firebase Authentication) et classeurs / master sets (Firestore).
// Tout le reste de l'app fonctionne sans compte.
import CONFIG from './firebase-config.js';

const V = '10.12.2';
const A = () => window.APP;
const $ = s => document.querySelector(s);
const root = () => $('#bin');
const esc = s => A().esc(s);
const eur = n => A().eur(n);

let fb = null;            // modules Firebase chargés
let auth = null, db = null;
let user = undefined;     // undefined = pas encore su, null = déconnecté
let binders = [];         // [{id, name, setId, reverse, owned:{}}]
let unsub = null;
let ready = false;
let view = { binder: null, filter: 'all', sort: 'num' };
const setCache = new Map();

/* ---------- Firebase ---------- */
async function boot() {
  if (!CONFIG) { ready = true; return; }
  try {
    const [app, au, fs] = await Promise.all([
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-app.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-auth.js`),
      import(`https://www.gstatic.com/firebasejs/${V}/firebase-firestore.js`)
    ]);
    fb = { ...au, ...fs };
    const a = app.initializeApp(CONFIG);
    auth = au.getAuth(a);
    auth.languageCode = 'fr';   // e-mails Firebase (vérification, mot de passe) en français
    db = fs.getFirestore(a);
    au.onAuthStateChanged(auth, u => {
      user = u || null;
      if (unsub) { unsub(); unsub = null; }
      binders = [];
      if (user) {
        unsub = fs.onSnapshot(fs.collection(db, 'users', user.uid, 'binders'), s => {
          binders = s.docs.map(d => ({ id: d.id, ...d.data() }))
            .sort((x, y) => String(x.name || '').localeCompare(String(y.name || ''), 'fr'));
          draw();
        }, () => { msg('Impossible de charger tes classeurs pour le moment.'); });
      }
      draw();
      window.dispatchEvent(new Event('auth-change'));
    });
  } catch (e) {
    user = null; fb = null;
    window.dispatchEvent(new Event('auth-change'));
    root().innerHTML = '<p class="stl">Le service de comptes n\'a pas pu se charger. Vérifie ta connexion internet puis recharge la page.</p>';
  }
  ready = true;
}

const ERR = {
  'auth/invalid-email': 'Adresse e-mail invalide.',
  'auth/missing-password': 'Entre un mot de passe.',
  'auth/weak-password': 'Mot de passe trop court : 6 caractères minimum.',
  'auth/email-already-in-use': 'Un compte existe déjà avec cette adresse. Clique sur « Se connecter ».',
  'auth/invalid-credential': 'E-mail ou mot de passe incorrect.',
  'auth/wrong-password': 'E-mail ou mot de passe incorrect.',
  'auth/user-not-found': 'Aucun compte avec cette adresse.',
  'auth/too-many-requests': 'Trop d\'essais. Réessaie dans quelques minutes.',
  'auth/network-request-failed': 'Pas de connexion internet.',
  'auth/unauthorized-domain': 'Ce site n\'est pas encore autorisé dans Firebase (domaines autorisés).',
  'auth/requires-recent-login': 'Par sécurité, reconnecte-toi puis réessaie.',
  'auth/operation-not-allowed': 'Cette modification n\'est pas activée pour le moment.',
  'auth/invalid-new-email': 'Nouvelle adresse e-mail invalide.',
  'permission-denied': 'Accès refusé par la base de données (règles de sécurité).'
};
const errText = e => ERR[e && e.code] || 'Une erreur est survenue. Réessaie dans un instant.';
const msg = t => { const p = $('#binMsg'); if (p) p.textContent = t || ''; };
const encK = k => k.replace(/\./g, '~');
const bref = id => fb.doc(db, 'users', user.uid, 'binders', id);

/* ---------- Données des séries ---------- */
async function setData(setId) {
  if (setCache.has(setId)) return setCache.get(setId);
  const p = (async () => {
    await A().loadIndex();
    const m = A().SETS.get(setId); if (!m) return null;
    const bloc = await A().loadBloc(m.b.id);
    const s = A().arr(bloc).find(x => x.id === setId); if (!s) return null;
    return { s, b: m.b };
  })();
  setCache.set(setId, p);
  p.catch(() => setCache.delete(setId));
  return p;
}
// Emplacements du master set : chaque carte + sa version reverse quand elle existe.
function slots(s, reverse) {
  const out = [];
  for (const c of A().arr(s.cards)) {
    out.push({ k: c.i, c, rev: false });
    if (reverse && /Reverse/i.test(c.v || '')) out.push({ k: c.i + '|R', c, rev: true });
  }
  return out;
}
const allBinders = () => binders;
function stats(b, sd) {
  const sl = slots(sd.s, b.reverse), own = b.owned || {};
  let tot = 0, have = 0, n = 0;
  for (const x of sl) { const p = A().num(x.c.p); tot += p; if (own[encK(x.k)]) { have += p; n++; } }
  return { sl, tot, have, left: tot - have, n, all: sl.length };
}

/* ---------- Affichage ---------- */
function draw() {
  if ($('#vBin').hidden) return;
  const r = root();
  if (!CONFIG) {
    r.innerHTML = '<div class="bin-hero"><h2>Mes classeurs</h2><p>Range tes master sets, suis ta progression et sache combien il te reste à payer pour les finir.</p><p class="mute">Cet espace arrive très bientôt : la connexion n\'est pas encore activée sur le site.</p></div>';
    return;
  }
  if (user === undefined) { r.innerHTML = '<p class="stl">Connexion…</p>'; return; }
  if (!user) { drawLogin(); return; }
  if (view.binder) drawBinder(); else drawList();
}

// Formulaire de connexion partagé (Mes classeurs, Vendre…)
function loginForm() {
  return '<form class="auth" data-auth-form novalidate>' +
    '<label>Adresse e-mail<input name="mail" type="email" autocomplete="email" required></label>' +
    '<label>Mot de passe<input name="pass" type="password" autocomplete="current-password" minlength="6" required></label>' +
    '<div class="auth-b"><button type="submit" class="primary">Se connecter</button><button type="button" data-auth="up">Créer un compte</button></div>' +
    '<button type="button" class="linkb" data-auth="reset">Mot de passe oublié ?</button>' +
    '<p class="auth-msg" role="alert"></p></form>';
}
function drawLogin() {
  root().innerHTML =
    '<div class="bin-hero"><h2>Mes classeurs</h2><p>Connecte-toi pour ranger tes <b>master sets</b> : progression carte par carte (' + (window.GAME === 'op' ? 'versions parallèles' : 'reverses') + ' comprises), valeur du set complet et <b>ce qu\'il te reste à payer</b> pour le finir. Tes classeurs te suivent sur tous tes appareils.</p>' +
    '<p class="mute">« Mes cartes », « Mon scellé » et l\'encyclopédie restent accessibles sans compte.</p></div>' + loginForm();
}

// Classeurs du jeu choisi : ceux dont la série existe dans l'encyclopédie de ce jeu (Pokémon ou One Piece)
const OP = window.GAME === 'op';
async function drawList() {
  const r = root();
  try { await A().loadIndex(); } catch (e) { }
  if ($('#vBin').hidden || view.binder) return;
  const binders = allBinders().filter(b => A().SETS.has(b.setId));
  r.innerHTML =
    '<div class="bin-top"><div><h2>Mes classeurs</h2><p class="mute">Connecté : ' + esc(user.email) + '</p></div>' +
    '<div class="bin-act"><button type="button" class="primary" data-a="new">' + A().ico('plus') + 'Nouveau classeur</button><button type="button" data-auth="out">Se déconnecter</button></div></div>' +
    '<p id="binMsg" class="stl" role="status"></p>' +
    (binders.length ? '<div class="bins" id="bins"></div>' :
      '<div class="bin-hero"><p>Tu n\'as pas encore de classeur. Crée ton premier master set avec « Nouveau classeur ».</p></div>');
  if (!binders.length) return;
  const box = $('#bins');
  box.innerHTML = binders.map(b => '<button type="button" class="bincard" data-open="' + esc(b.id) + '"><b>' + esc(b.name) + '</b><span class="mute">Chargement…</span></button>').join('');
  binders.forEach(async b => {
    const sd = await setData(b.setId).catch(() => null);
    const el = box.querySelector('[data-open="' + CSS.escape(b.id) + '"]'); if (!el) return;
    if (!sd) { el.innerHTML = '<b>' + esc(b.name) + '</b><span class="mute">Série introuvable</span>'; return; }
    const st = stats(b, sd), pc = st.all ? st.n / st.all * 100 : 0;
    el.innerHTML = '<b>' + esc(b.name) + '</b><span class="mute">' + esc(sd.s.name) + (b.reverse ? ' · avec reverses' : '') + '</span>' +
      '<div class="bar"><i style="width:' + pc.toFixed(1) + '%"></i></div>' +
      '<span>' + st.n + ' / ' + st.all + ' · ' + Math.floor(pc) + ' %</span>' +
      '<div class="binnums"><span>Valeur du set<b>' + esc(eur(st.tot)) + '</b></span><span>Reste à payer<b class="left">' + esc(eur(st.left)) + '</b></span></div>';
  });
}

async function drawBinder() {
  const b = binders.find(x => x.id === view.binder);
  if (!b) { view.binder = null; drawList(); return; }
  const r = root();
  const sd = await setData(b.setId).catch(() => null);
  if (!sd) { r.innerHTML = '<button type="button" class="back ghost" data-a="back">' + A().ico('back') + 'Mes classeurs</button><p class="stl">Cette série n\'a pas pu être chargée.</p>'; return; }
  const st = stats(b, sd), own = b.owned || {}, pc = st.all ? st.n / st.all * 100 : 0, off = A().num(sd.s.official);
  let list = st.sl.filter(x => view.filter === 'all' || (view.filter === 'own') === !!own[encK(x.k)]);
  if (view.sort === 'price') list = list.slice().sort((x, y) => A().num(y.c.p) - A().num(x.c.p));
  const opt = (v, l, cur) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + l + '</option>';
  const keepScroll = window.scrollY;
  r.innerHTML =
    '<button type="button" class="back ghost" data-a="back">' + A().ico('back') + 'Mes classeurs</button>' +
    '<div class="shead"><div><h2>' + esc(b.name) + '</h2><p>' + esc(sd.s.name) + ' · ' + esc(sd.b.name) + (b.reverse ? ' · master set avec reverses' : '') + '</p>' +
    '<div class="bar" style="margin-top:10px;max-width:460px"><i style="width:' + pc.toFixed(1) + '%"></i></div><p style="margin-top:4px">' + st.n + ' / ' + st.all + ' emplacements · ' + Math.floor(pc) + ' %</p></div>' +
    '<div class="bin-act"><button type="button" data-a="rename">Renommer</button><button type="button" class="danger" data-a="del">Supprimer</button></div></div>' +
    '<div class="binstats"><div><span>Valeur du master set</span><b>' + esc(eur(st.tot)) + '</b></div><div><span>Valeur de ce que j\'ai</span><b>' + esc(eur(st.have)) + '</b></div><div class="hl"><span>Reste à payer</span><b>' + esc(eur(st.left)) + '</b><small>' + (st.all - st.n) + ' carte' + (st.all - st.n > 1 ? 's' : '') + ' manquante' + (st.all - st.n > 1 ? 's' : '') + '</small></div></div>' +
    '<p class="mute" style="font-size:13px;margin:6px 0 0">Cotes Cardmarket toutes langues, mises à jour chaque nuit. ' + (OP ? 'Chaque version parallèle compte comme une carte à part.' : 'Une reverse est comptée au prix de la carte normale.') + '</p>' +
    '<div class="ftr" style="margin-top:14px"><select id="bF" aria-label="Afficher">' + opt('all', 'Toutes les cartes', view.filter) + opt('miss', 'Celles qui me manquent', view.filter) + opt('own', 'Celles que j\'ai', view.filter) + '</select>' +
    '<select id="bS" aria-label="Trier">' + opt('num', 'Ordre du set', view.sort) + opt('price', 'Plus chères d\'abord', view.sort) + '</select></div>' +
    '<p id="binMsg" class="stl" role="status">Clique sur une carte pour la cocher ou la décocher.</p>' +
    '<div class="slots">' + list.map(x => {
      const has = !!own[encK(x.k)], im = A().offImg(x.c.img);
      return '<button type="button" class="slot' + (has ? ' has' : '') + (x.rev ? ' rev' : '') + '" data-k="' + esc(x.k) + '" aria-pressed="' + has + '">' +
        '<span class="sim">' + (im ? '<img loading="lazy" alt="" src="' + esc(im) + '">' : '<i>' + esc(x.c.n) + '</i>') + (x.rev ? '<em>Reverse</em>' : '') + (has ? '<u>✓</u>' : '') + '</span>' +
        '<span class="sn">' + esc(x.c.l) + (off && !OP ? '/' + off : '') + ' · ' + esc(x.c.n) + '</span>' +
        '<span class="sp">' + (x.c.p ? esc(eur(x.c.p)) : '–') + '</span></button>';
    }).join('') + '</div>';
  window.scrollTo(0, keepScroll);
}

/* ---------- Nouveau classeur ---------- */
function dlg() {
  let d = $('#bdlg'); if (d) return d;
  d = document.createElement('dialog'); d.id = 'bdlg'; d.style.width = 'min(520px,calc(100vw - 24px))';
  d.innerHTML = '<form id="bform" novalidate><div class="dh"><h2>Nouveau classeur</h2><button type="button" data-a="bx" aria-label="Fermer"><svg class="ico"><use href="#i-x"/></svg></button></div>' +
    '<div class="cbody"><label class="fl">Bloc<select id="bBloc"></select></label><label class="fl">Série<select id="bSet"></select></label>' +
    '<label class="fl">Nom du classeur<input id="bName" maxlength="80"></label>' +
    (OP ? '<input type="checkbox" id="bRev" hidden>' : '<label class="chk"><input type="checkbox" id="bRev" checked> Master set : inclure les versions reverse</label>') +
    '<p id="bErr" class="auth-msg" role="alert"></p></div>' +
    '<div class="df"><span></span><button type="submit" class="primary" id="bOk">Créer le classeur</button></div></form>';
  document.body.appendChild(d);
  const blocs = () => A().EI.blocs.filter(b => A().arr(b.sets).some(s => A().num(s.n) > 0)).slice().reverse();
  const fillSets = () => {
    const b = A().EI.blocs.find(x => x.id === $('#bBloc').value);
    const ss = A().arr(b && b.sets).filter(s => A().num(s.n) > 0).sort((x, y) => String(y.date || '').localeCompare(String(x.date || '')));
    $('#bSet').innerHTML = ss.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' (' + A().num(s.n) + ' cartes)</option>').join('');
    setName();
  };
  const setName = () => { const o = $('#bSet').selectedOptions[0]; $('#bName').value = o ? 'Master set ' + A().SETS.get(o.value).s.name : ''; };
  $('#bBloc').innerHTML = blocs().map(b => '<option value="' + esc(b.id) + '">' + esc(b.name) + '</option>').join('');
  $('#bBloc').addEventListener('change', fillSets);
  $('#bSet').addEventListener('change', setName);
  fillSets();
  d.addEventListener('click', e => { if (e.target.closest('[data-a="bx"]')) d.close(); });
  $('#bform').addEventListener('submit', async e => {
    e.preventDefault();
    const setId = $('#bSet').value, name = $('#bName').value.trim() || 'Master set';
    if (!setId) { $('#bErr').textContent = 'Choisis une série.'; return; }
    const ok = $('#bOk'); ok.disabled = true;
    try {
      const ref = fb.doc(fb.collection(db, 'users', user.uid, 'binders'));
      await fb.setDoc(ref, { name, setId, reverse: $('#bRev').checked, owned: {}, created: fb.serverTimestamp() });
      d.close(); view.binder = ref.id; location.hash = 'classeurs/' + ref.id;
    } catch (err) { $('#bErr').textContent = errText(err); }
    finally { ok.disabled = false; }
  });
  return d;
}

/* ---------- Actions ---------- */
let pending = Promise.resolve();
document.addEventListener('click', async e => {
  if (!e.target.closest('#bin')) return;
  const a = e.target.closest('[data-a]'), o = e.target.closest('[data-open]'), s = e.target.closest('.slot');
  if (o) { location.hash = 'classeurs/' + o.dataset.open; return; }
  if (s) {
    const b = binders.find(x => x.id === view.binder); if (!b) return;
    const k = encK(s.dataset.k), has = !!(b.owned || {})[k];
    b.owned = { ...(b.owned || {}) }; if (has) delete b.owned[k]; else b.owned[k] = true;
    drawBinder();
    pending = pending.then(() => fb.updateDoc(bref(b.id), { ['owned.' + k]: has ? fb.deleteField() : true }))
      .catch(err => msg(errText(err)));
    return;
  }
  if (!a) return;
  const act = a.dataset.a;
  if (act === 'back') { location.hash = 'classeurs'; return; }
  if (act === 'new') { try { await A().loadIndex(); dlg().showModal(); } catch (err) { msg('L\'encyclopédie n\'a pas pu se charger.'); } return; }
  if (act === 'rename') {
    const b = binders.find(x => x.id === view.binder); const n = b && prompt('Nouveau nom du classeur :', b.name);
    if (n && n.trim()) fb.updateDoc(bref(b.id), { name: n.trim().slice(0, 80) }).catch(err => msg(errText(err)));
    return;
  }
  if (act === 'del') {
    const b = binders.find(x => x.id === view.binder);
    if (b && confirm('Supprimer le classeur « ' + b.name + ' » ? Ta progression sera perdue.')) {
      try { await fb.deleteDoc(bref(b.id)); location.hash = 'classeurs'; } catch (err) { msg(errText(err)); }
    }
    return;
  }
});
// Connexion / déconnexion, où que soit le formulaire
document.addEventListener('click', e => {
  const b = e.target.closest('[data-auth]'); if (!b) return;
  if (b.dataset.auth === 'out') { if (fb) fb.signOut(auth).then(() => { if (view.binder) location.hash = 'classeurs'; }); return; }
  authAct(b.dataset.auth, b.closest('form'));
});
document.addEventListener('submit', e => { if (e.target.matches('[data-auth-form]')) { e.preventDefault(); authAct('in', e.target); } });
document.addEventListener('change', e => {
  if (e.target.id === 'bF') { view.filter = e.target.value; drawBinder(); }
  if (e.target.id === 'bS') { view.sort = e.target.value; drawBinder(); }
});
async function authAct(act, f) {
  if (!f) return;
  const mail = f.elements.mail.value.trim(), pass = f.elements.pass.value;
  const msg = t => { f.querySelector('.auth-msg').textContent = t || ''; };
  msg('');
  if (!fb) { msg('Le service de comptes n\'a pas pu se charger. Recharge la page.'); return; }
  try {
    if (act === 'reset') {
      if (!mail) { msg('Entre ton adresse e-mail, puis clique à nouveau sur « Mot de passe oublié ? ».'); return; }
      await fb.sendPasswordResetEmail(auth, mail);
      msg('Si un compte existe pour cette adresse, un e-mail de réinitialisation vient d\'être envoyé.');
      return;
    }
    if (act === 'up') await fb.createUserWithEmailAndPassword(auth, mail, pass);
    else await fb.signInWithEmailAndPassword(auth, mail, pass);
  } catch (err) { msg(errText(err)); }
}

/* ---------- Navigation ---------- */
// État du compte, lu par les autres onglets (Vendre…)
window.AUTH = { get enabled() { return !!CONFIG; }, get user() { return user; }, get fb() { return fb; }, get auth() { return auth; }, get db() { return db; }, loginForm, errText };
window.BIN = {
  route() {
    const m = location.hash.match(/^#classeurs\/(.+)$/);
    view.binder = m ? decodeURIComponent(m[1]) : null;
    if (!m) { view.filter = 'all'; }
    if (ready) draw();
  }
};
boot().then(() => { draw(); });
window.dispatchEvent(new Event('bin-ready'));
