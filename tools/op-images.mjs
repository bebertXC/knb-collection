// Copie les images officielles des cartes One Piece (liste Bandai FR) dans img/op/,
// en petite taille (320 px de large, WebP), pour pouvoir les afficher sur le site.
// Seules les images qui manquent sont telechargees.
import fs from 'node:fs';
import sharp from 'sharp';

const SRC = /^https:\/\/fr\.onepiece-cardgame\.com\/images\/cardlist\/card\/([A-Za-z0-9_-]+)\.(webp|png|jpg)$/;
const OUT = 'img/op';
fs.mkdirSync(OUT, { recursive: true });

const urls = new Map();
for (const f of ['boosters', 'extra', 'premium', 'decks', 'autres']) {
  const p = `data/op/${f}.json`;
  if (!fs.existsSync(p)) continue;
  const walk = o => {
    if (Array.isArray(o)) return o.forEach(walk);
    if (o && typeof o === 'object') {
      const m = typeof o.img === 'string' && o.img.match(SRC);
      if (m) urls.set(m[1], o.img);
      Object.values(o).forEach(v => typeof v === 'object' && walk(v));
    }
  };
  walk(JSON.parse(fs.readFileSync(p, 'utf8')));
}

const todo = [...urls].filter(([id]) => !fs.existsSync(`${OUT}/${id}.webp`));
console.log(`Images connues : ${urls.size}, a copier : ${todo.length}`);
let ok = 0, ko = 0;
const wait = ms => new Promise(r => setTimeout(r, ms));
for (const [id, url] of todo) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'knb-collection-images/1.0' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    await sharp(buf).resize({ width: 320, withoutEnlargement: true }).webp({ quality: 72 }).toFile(`${OUT}/${id}.webp`);
    ok++;
  } catch (e) { ko++; console.log(`${id} : ${e.message}`); }
  if ((ok + ko) % 200 === 0) console.log(`${ok + ko} / ${todo.length}`);
  await wait(150);
}
console.log(`Copiees : ${ok}, echecs : ${ko}`);
