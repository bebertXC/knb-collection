// Page « Boutique » : boutiques partenaires (liens vers leurs sites), lues dans data/boutique.json.
// Pour ajouter un partenaire : copier une fiche dans data/boutique.json, la remplir et retirer "exemple": true.
const A = () => window.APP;
const $ = s => document.querySelector(s);
const root = () => $('#shop');
const esc = s => A().esc(s);
const I = n => A().ico(n);

let data = null, loading = null;
function load() {
  if (!loading) loading = fetch('data/boutique.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); })
    .then(d => { data = d; }).catch(() => { data = { partenaires: [] }; loading = null; });
  return loading;
}

const okUrl = u => /^https?:\/\//i.test(u || '');
const ini = n => String(n || '?').trim().split(/\s+/).slice(0, 2).map(w => w.charAt(0).toUpperCase()).join('');
// Liens partenaires : marqués « sponsored » ; le site partenaire voit que la visite vient de KNB Collection
const out = (url, cls, label, ex, rel = 'sponsored noopener') => ex || !okUrl(url)
  ? '<span class="' + cls + ' off" title="Exemple : le lien sera celui du partenaire">' + label + '</span>'
  : '<a class="' + cls + '" href="' + esc(url) + '" target="_blank" rel="' + rel + '">' + label + '</a>';

// Image : lien direct, ou image officielle TCGdex (adresse de base, la taille est ajoutée ici)
const local = u => /^img\/[\w\/.-]+$/.test(u || '');
const pic = u => A().offImg(u) || (okUrl(u) || local(u) ? u : '');
function product(p, ex, rel) {
  const imgs = (Array.isArray(p.imgs) ? p.imgs : [p.img]).map(pic).filter(Boolean).slice(0, 3);
  const img = imgs.length > 1
    ? '<span class="shp-fan n' + imgs.length + '">' + imgs.map(u => '<img src="' + esc(u) + '" alt="" loading="lazy">').join('') + '</span>'
    : imgs.length ? '<img' + (A().offImg(p.img) ? '' : ' class="ph"') + ' src="' + esc(imgs[0]) + '" alt="" loading="lazy">' : I('box');
  const inner = '<span class="shp-pi">' + img + '</span><span class="shp-pn">' + esc(p.nom || '') + '</span>' + (p.prix ? '<b>' + esc(p.prix) + '</b>' : '');
  return ex || !okUrl(p.url) ? '<span class="shp-p">' + inner + '</span>'
    : '<a class="shp-p" href="' + esc(p.url) + '" target="_blank" rel="' + rel + '" title="' + esc(p.nom || '') + '">' + inner + '</a>';
}

function partner(s) {
  const ex = !!s.exemple, own = !!s.perso;
  // Boutique perso : pas de commission, donc pas de lien « sponsored »
  const rel = own ? 'noopener' : 'sponsored noopener';
  return '<article class="shp' + (ex ? ' ex' : '') + (own ? ' own' : '') + '">' +
    '<div class="shp-h"><span class="shp-logo">' + (okUrl(s.logo) ? '<img src="' + esc(s.logo) + '" alt="">' : esc(ini(s.nom))) + '</span>' +
    '<div class="shp-t"><h3>' + esc(s.nom) + '</h3><span class="badge' + (ex ? '' : ' ok') + '">' + (ex ? 'Exemple' : own ? 'Ma boutique' : 'Partenaire') + '</span>' +
    (s.plateforme ? '<span class="shp-plat">' + esc(s.plateforme) + '</span>' : '') + '</div></div>' +
    (s.accroche ? '<p class="shp-a">' + esc(s.accroche) + '</p>' : '') +
    (s.categories && s.categories.length ? '<div class="shp-cat">' + s.categories.map(c => '<span>' + esc(c) + '</span>').join('') + '</div>' : '') +
    (s.code || s.remise ? '<div class="shp-deal">' + I('tag') + '<span>' + esc(s.remise || 'Code promo') + '</span>' +
      (s.code ? '<button type="button" class="shp-code" data-code="' + esc(s.code) + '" title="Copier le code">' + esc(s.code) + '</button>' : '') + '</div>' : '') +
    (s.produits && s.produits.length ? '<div class="shp-ps">' + s.produits.slice(0, 4).map(p => product(p, ex, rel)).join('') + '</div>' : '') +
    out(s.site, 'btn primary shp-go', (s.bouton || 'Voir la boutique') + I('arrow'), ex, rel) +
    '</article>';
}

function draw() {
  if ($('#vShop').hidden) return;
  const r = root();
  if (!data) { r.innerHTML = '<p class="stl">Chargement…</p>'; load().then(draw); return; }
  const list = (data.partenaires || []).filter(s => s && s.nom);
  const real = list.filter(s => !s.exemple);
  const contact = String(data.contact || '').trim();
  const mail = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contact) ? contact : '';
  const sujet = 'Partenariat KNB Collection';
  const corps = 'Bonjour,\n\nJe suis vendeur et je souhaiterais devenir partenaire de KNB Collection.\n\nNom de la boutique :\nSite internet :\nCe que je vends :\n\nMerci !';
  // E-mail : appli de messagerie de l'appareil, Gmail dans le navigateur, ou copie de l'adresse
  const contactBox = mail
    ? '<div class="shp-mail"><span class="shp-addr">' + I('mail') + esc(mail) + '</span><div class="acts-h">' +
      '<a class="btn primary" href="mailto:' + esc(mail) + '?subject=' + encodeURIComponent(sujet) + '&amp;body=' + encodeURIComponent(corps) + '">' + I('mail') + 'Envoyer un e-mail</a>' +
      '<a class="btn" href="https://mail.google.com/mail/?view=cm&amp;fs=1&amp;to=' + encodeURIComponent(mail) + '&amp;su=' + encodeURIComponent(sujet) + '&amp;body=' + encodeURIComponent(corps) + '" target="_blank" rel="noopener">Ouvrir dans Gmail</a>' +
      '<button type="button" class="btn shp-copy" data-mail="' + esc(mail) + '">Copier l\'adresse</button></div></div>'
    : okUrl(contact) ? '<a class="btn primary" href="' + esc(contact) + '" target="_blank" rel="noopener">Nous contacter' + I('arrow') + '</a>'
    : '<span class="mute">Contact partenaires bientôt disponible.</span>';
  r.innerHTML =
    '<p class="shp-note">' + I('tag') + '<span><b>Liens partenaires.</b> Les boutiques ci-dessous sont des partenaires de KNB Collection : certains liens et codes peuvent nous rapporter une commission, sans aucun surcoût pour toi.</span></p>' +
    (list.length ? (real.length ? '' : '<p class="mute shp-soon">Les premières boutiques partenaires arrivent bientôt. Voici à quoi ressembleront leurs fiches.</p>') +
      '<div class="shp-grid">' + list.map(partner).join('') + '</div>'
      : '<div class="panel mute">Les premières boutiques partenaires arrivent bientôt.</div>') +
    '<section class="panel shp-join"><div><h3>' + I('box') + 'Tu es vendeur ? Deviens partenaire</h3>' +
    '<p>Présente ta boutique à une communauté de collectionneurs Pokémon qui suivent leur collection et la cote de leurs cartes chaque jour.</p>' +
    '<ul><li>Ta fiche avec ton logo, tes produits phares et un lien direct vers ton site</li>' +
    '<li>Un code promo dédié pour suivre les ventes venues de KNB Collection</li>' +
    '<li>Uniquement des boutiques sérieuses, qui vendent des produits authentiques</li></ul></div>' +
    contactBox + '</section>';
}

document.addEventListener('click', async e => {
  const m = e.target.closest('#shop .shp-copy');
  if (m) {
    try { await navigator.clipboard.writeText(m.dataset.mail); m.textContent = 'Adresse copiée !'; } catch (x) { m.textContent = m.dataset.mail; }
    setTimeout(() => { m.textContent = 'Copier l\'adresse'; }, 1800);
    return;
  }
  const b = e.target.closest('#shop .shp-code'); if (!b) return;
  const c = b.dataset.code;
  try { await navigator.clipboard.writeText(c); b.textContent = 'Copié !'; } catch (x) { b.textContent = c; }
  setTimeout(() => { b.textContent = c; }, 1600);
});

window.SHOP = { route: draw };
window.dispatchEvent(new Event('shop-ready'));
