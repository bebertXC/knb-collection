// Page d'accueil : un aperçu de chaque partie du site et les prochaines sorties.
const A = () => window.APP;
const $ = s => document.querySelector(s);
const esc = s => A().esc(s);
const eur = n => A().eur(n);
const I = n => A().ico(n);
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const REG = { fr: 'France', en: 'Anglais', jp: 'Japon' };

let cal = null;   // prochaines sorties (3)

function plural(n, one, many) { return n + ' ' + (n > 1 ? many : one); }
function annonces() {
  const u = window.AUTH && window.AUTH.user; if (!u) return null;
  try { return (JSON.parse(localStorage.getItem('ventes-v1:' + u.uid)) || []).filter(d => d.statut !== 'vendu').length; } catch (e) { return 0; }
}

// lock = section VIP (style holographique) ; sinon col = couleur de la vignette
function tile(href, ic, title, text, foot, lock, col, cls) {
  return '<a class="home-tile' + (lock ? ' vip' : '') + (cls ? ' ' + cls : '') + '" href="' + href + '"' + (!lock && col ? ' style="--c:' + col + '"' : '') + '><span class="home-ic">' + I(ic) + '</span>' +
    '<h3>' + esc(title) + (lock ? '<span class="badge vip">VIP</span>' : '') + '</h3><p>' + esc(text) + '</p>' +
    '<small><span>' + foot + '</span>' + I('arrow') + '</small></a>';
}

function calendar() {
  if (cal === null) return '<div class="panel home-cal"><p class="stl">Chargement…</p></div>';
  if (!cal.length) return '<div class="panel home-cal"><p class="mute" style="padding:12px 0">Aucune sortie annoncée pour le moment.</p></div>';
  const S = window.SOR;
  return '<div class="panel home-cal">' + cal.map(({ it, r, d }) => {
    const [y, m, j] = d.split('-');
    const nm = it.nom_fr || it.nom_en || it.nom_jp;
    const pic = S.picOf ? S.picOf(it, window.GAME === 'op') : '';
    return '<a class="row" href="#calendrier"><span class="sor-d">' + (j ? '<b>' + (+j) + '</b>' : '') + '<span>' + MOIS[m - 1] + '</span><small>' + y + '</small></span>' +
      (pic ? '<span class="hc-pic"><img src="' + pic + '" alt="" loading="lazy" onerror="this.parentNode.remove()"></span>' : '') +
      '<span class="hc-t"><b>' + esc(nm) + '</b><small>' + REG[r] + ' · ' + esc(S.fmt(d)) + (d.length === 10 ? ' · ' + esc(S.until(d)) : '') + '</small></span>' +
      '<span class="badge ' + (it[r].statut === 'officiel' ? 'ok' : it[r].statut === 'fuite' ? 'warn' : '') + '">' + esc(it[r].statut === 'officiel' ? 'Officiel' : it[r].statut === 'fuite' ? 'Fuite' : 'Estimé') + '</span></a>';
  }).join('') + '<a class="hc-more" href="#calendrier">Voir tout le calendrier' + I('arrow') + '</a></div>';
}

function draw() {
  if (document.getElementById('vHome').hidden) return;
  const OP = window.GAME === 'op';
  const s = A().summary, u = window.AUTH && window.AUTH.user, nA = annonces();
  const hi = u ? 'Salut ' + (u.displayName || u.email.split('@')[0]) + ' !' : 'Bienvenue sur KNB TCG';
  $('#home').innerHTML =
    '<section class="home-hero"><h1>' + esc(hi) + '</h1>' +
    '<p>Ta collection ' + (OP ? 'One Piece' : 'Pokémon') + ', les cotes Cardmarket du jour, tes ventes et les prochaines sorties, au même endroit.</p>' +
    (s && (s.nc || s.ns) ? '<div class="home-kpi"><div><span>Valeur de ta collection</span><b>' + esc(eur(s.v)) + '</b></div>' +
      '<div><span>Plus-value</span><b style="color:var(' + (s.g >= 0 ? '--pos' : '--neg') + ')">' + (s.g >= 0 ? '+' : '') + esc(eur(s.g)) + '</b></div></div>' : '') +
    '<div class="acts-h"><a class="btn primary" href="#collection">' + I('cards') + 'Mes cartes</a>' + '<a class="btn" href="#vendre">' + I('camera') + 'Scanner une carte</a>' + '</div></section>' +

    '<h2 class="section-t">Explorer</h2><div class="home-grid">' +
    tile('#collection', 'cards', 'Mes cartes', 'Tes cartes, leur cote du jour et ta plus-value.',
      s ? '<b>' + esc(plural(s.nc, 'carte', 'cartes')) + '</b> · ' + esc(eur(s.vc)) : 'Commence ta collection', false, '#34d399') +
    tile('#scelle', 'box', 'Mon scellé', 'Displays, coffrets et boosters, avec leur cote.',
      s ? '<b>' + esc(plural(s.ns, 'produit', 'produits')) + '</b> · ' + esc(eur(s.vs)) : 'Ajoute ton scellé', false, '#34d399') +
    tile('#encyclopedie', 'book', 'Encyclopédie', 'Toutes les cartes et le scellé français, cotés chaque jour.', OP ? 'Plus de 3 000 cartes One Piece' : 'Plus de 20 000 cartes', false, '#34d399') +
    tile('#vendre', 'tag', 'Vendre', 'Scanne une carte : prix conseillé et annonce Vinted prête à copier.',
      nA == null ? 'Compte requis' : '<b>' + esc(plural(nA, 'annonce', 'annonces')) + '</b> en cours', true) +
    tile('#classeurs', 'folder', 'Mes classeurs', 'Tes master sets : progression et ce qu\'il te reste à payer.', u ? 'Ouvrir mes classeurs' : 'Compte requis', false, '#34d399') +
    tile('#calendrier', 'cal', 'Calendrier des sorties', OP ? 'Les prochaines sorties One Piece en France, dates officielles.' : 'Les prochaines séries en France, en anglais et au Japon.', OP ? 'Dates Bandai' : 'Annonces et fuites', false, '#34d399') +
    tile('#boutique', 'shop', 'Boutique', 'Des boutiques partenaires de confiance pour compléter ta collection : cartes à l\x27unité, scellé et accessoires.', 'Voir les partenaires', false, '#34d399', 'wide') +
    '</div>' +

    '<h2 class="section-t">' + I('cal') + 'Prochaines sorties</h2>' + calendar();

  if (cal === null && window.SOR) window.SOR.data().then(d => {
    const now = new Date().toISOString().slice(0, 10), out = [];
    for (const it of (d && d.items) || []) {
      // région la plus proche à venir (France d'abord en cas d'égalité)
      const c = ['fr', 'en', 'jp'].map(r => ({ it, r, d: (it[r] && it[r].date) || '' }))
        .filter(x => x.d && x.d.padEnd(10, '-31') >= now).sort((a, b) => a.d.localeCompare(b.d))[0];
      if (c) out.push(c);
    }
    cal = out.sort((a, b) => a.d.localeCompare(b.d)).slice(0, 3);
    draw();
  });
}

window.addEventListener('stats-change', draw);
window.addEventListener('auth-change', draw);
window.HOME = { route: draw };
window.dispatchEvent(new Event('home-ready'));
