// Calendrier des sorties : recherche chaque jour les séries Pokémon JCC annoncées ou en fuite
// (FR / EN / JP) avec Claude + recherche web, puis écrit data/sorties.json pour le site.
// Lancé par .github/workflows/update.yml seulement si le secret ANTHROPIC_API_KEY existe.
// Si quelque chose échoue, l'ancien fichier est gardé tel quel (aucune donnée inventée).
import fs from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { z } from 'zod';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';

const FILE = 'data/sorties.json';
const MODEL = 'claude-opus-5-5';
const today = new Date().toISOString().slice(0, 10);
const old = (() => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return { items: [] }; } })();

const client = new Anthropic(); // lit ANTHROPIC_API_KEY

/* ---------- 1. Recherche web ---------- */
const SYSTEM = `Tu tiens à jour le calendrier des sorties du JCC Pokémon (jeu de cartes) pour des collectionneurs français.
Date du jour : ${today}.
Cherche sur le web toutes les sorties à venir (et celles sorties depuis moins de 30 jours) pour les 12 prochains mois :
- extensions principales, sets spéciaux / high class, sets ex★ ou équivalents, et produits marquants (coffrets premium, ETB spéciales, decks) ;
- pour le Japon (JP), l'anglais (EN) et la France (FR).
Sources à privilégier : sites officiels (pokemon.com/fr, pokemon.com/us, pokemon-card.com, press.pokemon.com), puis PokeBeach, PokeGuardian, Pokékalos, Wargamer et les autres médias spécialisés.
Pour chaque sortie, donne : noms FR / EN / JP quand ils existent, date (ou mois) par région, et le statut de chaque date :
"officiel" = annoncé par The Pokémon Company ; "fuite" = leak ou rumeur relayée par un média ; "estimé" = déduit (ex. la version FR/EN sort en général environ 2 à 3 mois après la version japonaise).
Indique toujours l'URL précise des sources.
Quand une image officielle du produit existe (visuel du booster, du coffret ou du display, par ex. l'image principale de la page pokemon.com, press.pokemon.com ou pokemon-card.com), donne son URL directe (fichier .png, .jpg ou .webp). Jamais un logo de site, une illustration de carte seule ou une image inventée. N'invente rien : si une info n'est pas trouvée, dis-le.
Voici le calendrier actuel, à vérifier et compléter (corrige ce qui a changé) :
${JSON.stringify(old.items || [], null, 1).slice(0, 30000)}`;

async function research() {
  const messages = [{ role: 'user', content: 'Fais la recherche et rédige un rapport complet, sortie par sortie, avec les sources.' }];
  for (let i = 0; i < 6; i++) {
    const r = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      thinking: { type: 'adaptive' },
      output_config: { effort: 'medium' },
      system: SYSTEM,
      tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 10 }],
      messages
    });
    if (r.stop_reason === 'refusal') throw new Error('Recherche refusée par le modèle');
    messages.push({ role: 'assistant', content: r.content });
    if (r.stop_reason === 'pause_turn') continue;   // le serveur reprend là où il s'est arrêté
    if (r.stop_reason === 'max_tokens') throw new Error('Rapport coupé (max_tokens)');
    return messages.flatMap(m => m.role === 'assistant' ? m.content : [])
      .filter(b => b.type === 'text').map(b => b.text).join('\n');
  }
  throw new Error('Recherche trop longue');
}

/* ---------- 2. Mise en forme structurée ---------- */
const Statut = z.enum(['officiel', 'fuite', 'estimé']);
const Date_ = z.object({
  date: z.string().describe('AAAA-MM-JJ si le jour est connu, AAAA-MM si seul le mois est connu, "" si inconnu'),
  statut: Statut
});
const Item = z.object({
  id: z.string().describe('identifiant court stable, minuscules et tirets, ex. "poings-fluides"'),
  nom_fr: z.string().describe('nom français, "" si pas encore annoncé'),
  nom_en: z.string(),
  nom_jp: z.string().describe('nom japonais en lettres latines (ex. "Aura Seeker"), "" si aucun'),
  code: z.string().describe('code de la série, ex. "ME07", "M5", "" si inconnu'),
  type: z.enum(['extension', 'set spécial', 'coffret', 'deck', 'autre']),
  resume: z.string().describe('1 ou 2 phrases en français : cartes phares, nombre de cartes, particularités'),
  fr: Date_, en: Date_, jp: Date_,
  sources: z.array(z.object({ titre: z.string(), url: z.string() })),
  image: z.string().describe('URL directe de l\'image officielle du produit (booster, coffret, display) trouvée dans le rapport, "" si aucune')
});
const Out = z.object({ items: z.array(Item) });

async function structure(report) {
  const r = await client.messages.parse({
    model: MODEL,
    max_tokens: 16000,
    output_config: { effort: 'low', format: zodOutputFormat(Out) },
    messages: [{ role: 'user', content: `Transforme ce rapport en liste structurée. Une entrée par série/produit (les 3 régions dans la même entrée). Pour une région sans info, mets date "" et statut "estimé". Garde uniquement les URLs citées dans le rapport.\n\n${report}` }]
  });
  if (r.stop_reason === 'refusal' || !r.parsed_output) throw new Error('Mise en forme impossible');
  return r.parsed_output.items;
}

/* ---------- 3. Vérifications et écriture ---------- */
const keep = it => {
  const ds = [it.fr, it.en, it.jp].map(d => d.date).filter(Boolean);
  if (!ds.length) return true;                       // annoncé sans date : on garde
  const last = ds.sort().at(-1);
  const end = last.length === 7 ? last + '-28' : last.length === 4 ? last + '-12-31' : last;
  return (Date.parse(today) - Date.parse(end)) / 864e5 <= 45;   // gardé jusqu'à ~45 jours après la dernière sortie
};
const firstDate = it => [it.fr, it.en, it.jp].map(d => d.date).filter(Boolean).sort()[0] || '9999';

try {
  const report = await research();
  let items = (await structure(report))
    .map(it => ({ ...it, sources: it.sources.filter(s => /^https?:\/\//.test(s.url)).slice(0, 6),
      // une image déjà validée est gardée ; sinon celle trouvée par la recherche
      image: ((old.items || []).find(o => o.id === it.id) || {}).image || (/^https:\/\/\S+$/.test(it.image || '') ? it.image : '') }))
    .filter(it => (it.nom_fr || it.nom_en || it.nom_jp) && keep(it))
    .sort((a, b) => firstDate(a).localeCompare(firstDate(b)));
  if (!items.length) throw new Error('Liste vide : on garde l\'ancienne');
  fs.writeFileSync(FILE, JSON.stringify({ updated: today, items }, null, 1) + '\n');
  console.log(`Calendrier mis à jour : ${items.length} sorties.`);
} catch (e) {
  if (e instanceof Anthropic.AuthenticationError) console.log('Clé API refusée : calendrier non mis à jour.');
  else if (e instanceof Anthropic.RateLimitError) console.log('Limite d\'appels atteinte : réessai demain.');
  else if (e instanceof Anthropic.APIError) console.log('Erreur API (' + e.status + ') : calendrier non mis à jour.');
  else console.log('Calendrier non mis à jour : ' + e.message);
}
