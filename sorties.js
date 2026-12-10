// Page « Sorties » (Encyclopédie) : calendrier des prochaines séries, lu dans data/sorties.json
// (mis à jour chaque jour par tools/sorties.mjs dans la GitHub Action).
const A = () => window.APP;
const $ = s => document.querySelector(s);
const root = () => $('#sor');
const esc = s => A().esc(s);

const REG = { fr: 'France', en: 'Anglais', jp: 'Japon' };
const ST = { 'officiel': ['ok', 'Officiel'], 'fuite': ['warn', 'Fuite'], 'estimé': ['', 'Estimé'] };
const TYPE = { 'extension': 'Extension', 'set spécial': 'Set spécial', 'coffret': 'Coffret', 'deck': 'Deck', 'autre': 'Produit' };
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const MOISL = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];

// One Piece : dates françaises officielles de Bandai (data/op/sorties.json, faites par tools/onepiece.ps1)
const OP = window.GAME === 'op';
if (OP) { const p = document.getElementById('sorIntro'); if (p) p.textContent = 'Les prochaines sorties du One Piece Card Game en France, avec les dates officielles de Bandai.'; }
let data = null, region = OP ? 'fr' : localStorage.getItem('sorties-region') || 'fr', loading = null;

function load() {
  if (!loading) loading = fetch((OP ? 'data/op/' : 'data/') + 'sorties.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw 0; return r.json(); })
    .then(d => { data = d; }).catch(() => { data = { items: [] }; loading = null; });
  return loading;
}

const today = () => new Date().toISOString().slice(0, 10);
const fmt = d => {
  if (!d) return 'Date à venir';
  const [y, m, j] = d.split('-');
  return j ? (+j) + ' ' + MOIS[m - 1] + ' ' + y : MOISL[m - 1] + ' ' + y;
};
const dayOf = d => {
  if (!d || d.length < 10) return null;
  return Math.round((Date.parse(d) - Date.parse(today())) / 864e5);
};
const until = d => {
  const n = dayOf(d); if (n == null) return '';
  return n > 1 ? 'dans ' + n + ' jours' : n === 1 ? 'demain' : n === 0 ? 'aujourd\'hui' : 'sortie il y a ' + (-n) + ' jour' + (n < -1 ? 's' : '');
};
const name = it => region === 'fr' ? it.nom_fr || it.nom_en || it.nom_jp
  : region === 'en' ? it.nom_en || it.nom_fr || it.nom_jp
  : region === 'jp' ? it.nom_jp || it.nom_en || it.nom_fr
  : it.nom_fr || it.nom_en || it.nom_jp;
// image officielle du produit, copiée sur le site par tools/sortie-images.mjs
export const picOf = (it, op) => it.image ? 'img/sorties/' + (op ? 'op' : 'pk') + '-' + String(it.id).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) + '.webp' : '';
const keyDate = it => region === 'all'
  ? [it.fr, it.en, it.jp].map(x => x && x.date).filter(Boolean).sort()[0] || ''
  : (it[region] && it[region].date) || '';

function card(it) {
  const k = keyDate(it), past = k && k.length >= 7 && k.slice(0, 10) < today().slice(0, k.length);
  const [y, m, j] = (k || '').split('-');
  const alt = [it.nom_fr, it.nom_en, it.nom_jp].filter(x => x && x !== name(it));
  const pic = picOf(it, OP);
  return '<article class="sor-it' + (past ? ' past' : '') + '">' +
    '<div class="sor-d">' + (k ? (j ? '<b>' + (+j) + '</b>' : '') + '<span>' + MOIS[m - 1] + '</span><small>' + y + '</small>' : '<span>?</span>') + '</div>' +
    '<div class="sor-b">' +
    '<div class="sor-h"><h3>' + esc(name(it)) + '</h3>' + (it.code ? '<span class="badge">' + esc(it.code) + '</span>' : '') + '<span class="badge">' + esc(TYPE[it.type] || 'Produit') + '</span></div>' +
    (alt.length ? '<p class="sor-alt">' + esc(alt.join(' · ')) + '</p>' : '') +
    (it.resume ? '<p class="sor-r">' + esc(it.resume) + '</p>' : '') +
    '<ul class="sor-reg">' + (OP ? ['fr'] : ['fr', 'en', 'jp']).map(r => {
      const x = it[r] || {}; const s = ST[x.statut] || ST['estimé'];
      return '<li' + (r === region ? ' class="on"' : '') + '><span class="sor-rn">' + REG[r] + '</span><b>' + esc(fmt(x.date)) + '</b>' +
        (x.date ? '<span class="badge ' + s[0] + '">' + s[1] + '</span>' : '') +
        (x.date && x.date.length === 10 ? '<small>' + esc(until(x.date)) + '</small>' : '') + '</li>';
    }).join('') + '</ul>' +
    (it.sources && it.sources.length ? '<p class="sor-src">Sources : ' + it.sources.map(s =>
      '<a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.titre || new URL(s.url).hostname) + '</a>').join(' · ') + '</p>' : '') +
    '</div>' +
    (pic ? '<a class="sor-pic" href="' + pic + '" target="_blank" rel="noopener" title="Voir l\'image en grand"><img src="' + pic + '" alt="' + esc(name(it)) + '" loading="lazy" onerror="this.parentNode.remove()"></a>' : '') +
    '</article>';
}

function draw() {
  if ($('#vSor').hidden) return;
  const r = root();
  if (!data) { r.innerHTML = '<p class="stl">Chargement…</p>'; load().then(draw); return; }
  const items = (data.items || []).slice();
  const seg = OP ? '<div class="sor-bar"><p class="sor-leg"><span class="badge ok">Officiel</span> date de sortie française annoncée par Bandai · <span class="badge">Estimé</span> date pas encore précisée</p></div>' : '<div class="sor-bar"><nav class="seg" aria-label="Région">' +
    [['fr', 'France'], ['en', 'Anglais'], ['jp', 'Japon'], ['all', 'Toutes']].map(([k, l]) =>
      '<a href="#sorties" data-reg="' + k + '"' + (k === region ? ' aria-current="page"' : '') + '>' + l + '</a>').join('') + '</nav>' +
    '<p class="sor-leg"><span class="badge ok">Officiel</span> annoncé par Pokémon · <span class="badge warn">Fuite</span> rumeur relayée par les médias · <span class="badge">Estimé</span> date probable</p></div>';
  if (!items.length) { r.innerHTML = seg + '<div class="panel mute">Aucune sortie à afficher pour le moment.</div>'; return; }

  // Groupes par mois (date de la région choisie) ; sans date à la fin
  items.sort((a, b) => (keyDate(a) || '9999').localeCompare(keyDate(b) || '9999'));
  const groups = new Map();
  for (const it of items) {
    const k = keyDate(it);
    const g = !k ? 'Date pas encore annoncée' + (region !== 'all' ? ' (' + REG[region] + ')' : '') : MOISL[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4);
    if (!groups.has(g)) groups.set(g, []); groups.get(g).push(it);
  }
  const next = items.find(it => { const n = dayOf(keyDate(it)); return n != null && n >= 0; });
  r.innerHTML = seg +
    (next ? '<div class="panel sor-next"><span>Prochaine sortie' + (region !== 'all' ? ' · ' + REG[region] : '') + '</span><b>' + esc(name(next)) + '</b><small>' + esc(fmt(keyDate(next))) + ' — ' + esc(until(keyDate(next))) + '</small></div>' : '') +
    [...groups].map(([g, list]) => '<h3 class="section-t">' + esc(g) + '</h3><div class="sor-list">' + list.map(card).join('') + '</div>').join('') +
    '<p class="mute sor-foot">Mis à jour le ' + esc(fmt(data.updated)) + '. Les fuites et les dates estimées peuvent changer : vérifie les sources avant de précommander.</p>';
}

document.addEventListener('click', e => {
  const a = e.target.closest('#sor [data-reg]'); if (!a) return;
  e.preventDefault(); region = a.dataset.reg; localStorage.setItem('sorties-region', region); draw();
});

window.SOR = { route: draw, data: () => load().then(() => data), fmt, until, dayOf, picOf };
window.dispatchEvent(new Event('sor-ready'));
