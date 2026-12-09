// Reconnaissance par l'image : calcule « l'empreinte visuelle » de chaque carte de l'encyclopédie
// (modèle DINOv2-small, le même que celui qu'utilise le téléphone dans l'onglet Vendre).
// Sortie : data/emb/index.json (liste des cartes par bloc) + data/emb/<bloc>.bin (384 octets par carte).
// Incrémental : seules les cartes nouvelles (ou dont l'image a changé) sont recalculées.
// Lancé par .github/workflows/empreintes.yml.
import fs from 'node:fs';
import sharp from 'sharp';
import { AutoModel, Tensor } from '@huggingface/transformers';

const MODEL = 'Xenova/dinov2-small', DTYPE = 'q8', DIM = 384, S = 224;
const V = 1;   // à changer si le prétraitement change (force un recalcul complet)
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
// « node tools/embeddings.mjs op » : cartes One Piece (images copiées dans img/op/ par op-images.mjs)
const OP = process.argv[2] === 'op', DIR = OP ? 'data/op/' : 'data/';
const OUT = DIR + 'emb';
fs.mkdirSync(OUT, { recursive: true });

const idx = JSON.parse(fs.readFileSync(DIR + 'index.json', 'utf8'));
let old = {};
try { old = JSON.parse(fs.readFileSync(OUT + '/index.json', 'utf8')); } catch { }
const reuse = old.model === MODEL && old.v === V;

// même règle que cardImg() dans vendre.js
function imgUrl(c) {
  if (OP) { const m = String(c.img || '').match(/\/card\/([A-Za-z0-9_-]+)\.(webp|png|jpg)$/); return m ? 'img/op/' + m[1] + '.webp' : ''; }
  if (/^https:\/\/assets\.tcgdex\.net\/[A-Za-z0-9\/._-]+$/.test(c.img || '')) return c.img + '/low.webp';
  const m = String(c.i || '').match(/^(swsh\d+tg)-(TG\d+)$/);
  return m ? 'https://images.pokemontcg.io/' + m[1] + '/' + m[2] + '.png' : '';
}

async function get(url) {
  if (!/^https:/.test(url)) return fs.existsSync(url) ? fs.readFileSync(url) : null;   // image copiée sur le site
  for (let k = 0; k < 4; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.status === 404) return null;
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    } catch { }
    await new Promise(r => setTimeout(r, 1500 * (k + 1)));
  }
  return null;
}

const model = await AutoModel.from_pretrained(MODEL, { dtype: DTYPE });
async function embed(buf) {
  const raw = await sharp(buf).resize(S, S, { fit: 'fill' }).removeAlpha().raw().toBuffer();
  const f = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) f[k * S * S + i] = (raw[i * 3 + k] / 255 - MEAN[k]) / STD[k];
  const o = await model({ pixel_values: new Tensor('float32', f, [1, 3, S, S]) });
  const h = o.last_hidden_state.data;           // jeton [CLS] = 384 premières valeurs
  let m = 0; for (let j = 0; j < DIM; j++) m = Math.max(m, Math.abs(h[j])); m = m || 1;
  const q = new Int8Array(DIM);
  for (let j = 0; j < DIM; j++) q[j] = Math.round(h[j] / m * 127);   // échelle propre à chaque carte : on compare en cosinus
  return q;
}

const index = { model: MODEL, dtype: DTYPE, dim: DIM, v: V, updated: new Date().toISOString().slice(0, 10), blocs: {} };
let done = 0, fresh = 0, missing = 0;
const t0 = Date.now();

for (const b of idx.blocs) {
  let sets; try { sets = JSON.parse(fs.readFileSync(DIR + b.id + '.json', 'utf8')); } catch { continue; }
  const cards = sets.flatMap(s => s.cards || []).filter(c => imgUrl(c));
  // ancien calcul réutilisable : même id + même url d'image
  const prev = new Map();
  if (reuse && old.blocs && old.blocs[b.id] && fs.existsSync(OUT + '/' + b.id + '.bin')) {
    const bin = fs.readFileSync(OUT + '/' + b.id + '.bin');
    old.blocs[b.id].ids.forEach((id, i) => prev.set(id + '|' + (old.blocs[b.id].u || [])[i], bin.subarray(i * DIM, (i + 1) * DIM)));
  }
  const ids = [], us = [], vecs = [];
  const todo = [];
  for (const c of cards) {
    const u = imgUrl(c), p = prev.get(c.i + '|' + u);
    if (p) { ids.push(c.i); us.push(u); vecs.push(p); }
    else todo.push({ c, u });
  }
  // téléchargements par paquets de 8, calcul l'un après l'autre
  for (let i = 0; i < todo.length; i += 8) {
    const part = todo.slice(i, i + 8);
    const bufs = await Promise.all(part.map(x => get(x.u)));
    for (let k = 0; k < part.length; k++) {
      if (!bufs[k]) { missing++; continue; }
      try { vecs.push(Buffer.from((await embed(bufs[k])).buffer)); ids.push(part[k].c.i); us.push(part[k].u); fresh++; }
      catch { missing++; }
    }
    done += part.length;
    if ((i / 8) % 25 === 0) console.log(`${b.id} : ${Math.min(i + 8, todo.length)}/${todo.length} nouvelles cartes (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  index.blocs[b.id] = { ids, u: us };
  fs.writeFileSync(OUT + '/' + b.id + '.bin', Buffer.concat(vecs));
  console.log(`Bloc ${b.id} : ${ids.length} cartes`);
}
// garder le fichier d'index stable si rien n'a changé (évite un commit inutile)
const same = reuse && JSON.stringify({ ...old, updated: 0 }) === JSON.stringify({ ...index, updated: 0 });
if (!same) fs.writeFileSync(OUT + '/index.json', JSON.stringify(index));
console.log(`Terminé : ${fresh} nouvelles empreintes, ${missing} images introuvables, ${Math.round((Date.now() - t0) / 1000)} s.`);
