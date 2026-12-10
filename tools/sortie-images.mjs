// Images des prochaines sorties (calendrier) : copie sur le site l'image officielle de chaque produit
// (champ « image » de data/sorties.json et data/op/sorties.json) dans img/sorties/<jeu>-<id>.webp.
// Le site affiche ce fichier s'il existe. On ne retélécharge que si l'adresse de l'image a changé.
// Lancé chaque jour par .github/workflows/images-op.yml (Node + sharp).
import fs from 'node:fs';
import sharp from 'sharp';

const DIR = 'img/sorties/', LIST = DIR + 'sources.json';
fs.mkdirSync(DIR, { recursive: true });
const known = (() => { try { return JSON.parse(fs.readFileSync(LIST, 'utf8')); } catch { return {}; } })();
const read = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')).items || []; } catch { return []; } };
const safe = s => String(s).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

const want = {};   // fichier → adresse de l'image
for (const [game, file] of [['pk', 'data/sorties.json'], ['op', 'data/op/sorties.json']])
  for (const it of read(file))
    if (it.id && /^https:\/\//.test(it.image || '')) want[game + '-' + safe(it.id) + '.webp'] = it.image;

let added = 0, failed = 0;
for (const [f, url] of Object.entries(want)) {
  if (known[f] === url && fs.existsSync(DIR + f)) continue;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (KNB Collection; calendrier)' }, signal: AbortSignal.timeout(30000) });
    if (!r.ok || !/^image\//.test(r.headers.get('content-type') || '')) throw new Error('réponse ' + r.status + ' ' + r.headers.get('content-type'));
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 20e6) throw new Error('image trop lourde');
    await sharp(buf).resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(DIR + f);
    known[f] = url; added++;
  } catch (e) { failed++; console.log('Image non copiée pour ' + f + ' : ' + e.message); }
}
// on retire les images des sorties qui ne sont plus au calendrier
let removed = 0;
for (const f of fs.readdirSync(DIR)) if (f.endsWith('.webp') && !want[f]) { fs.unlinkSync(DIR + f); delete known[f]; removed++; }
for (const f of Object.keys(known)) if (!want[f]) delete known[f];
fs.writeFileSync(LIST, JSON.stringify(known, null, 1) + '\n');
console.log(`Images des sorties : ${added} ajoutée(s), ${removed} retirée(s), ${failed} échec(s), ${Object.keys(want).length} au total.`);
