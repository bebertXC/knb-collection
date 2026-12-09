// Reconnaissance des cartes par l'image, directement sur l'appareil.
// Le modèle (DINOv2-small) calcule l'empreinte de la photo, puis on cherche les cartes
// dont l'empreinte (data/emb, calculée par tools/embeddings.mjs) est la plus proche.
const TF = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2';
const EMB = window.GAME === 'op' ? 'data/op/emb/' : 'data/emb/';   // empreintes du jeu choisi
const S = 224, MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

let ready = null;   // Promise<{ T, model, dim, ids:string[], vecs:Int8Array, norms:Float32Array }>

function load(progress) {
  if (ready) return ready;
  ready = (async () => {
    const idx = await fetch(EMB + 'index.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('index'); return r.json(); });
    const blocs = Object.entries(idx.blocs);
    progress && progress('Préparation de la reconnaissance… (la première fois, environ 40 Mo à télécharger)');
    const [T, bins] = await Promise.all([
      import(TF),
      Promise.all(blocs.map(([id]) => fetch(EMB + id + '.bin', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(id); return r.arrayBuffer(); })))
    ]);
    const model = await T.AutoModel.from_pretrained(idx.model, { dtype: idx.dtype });
    const dim = idx.dim, ids = [];
    let n = 0; blocs.forEach(([, b]) => { n += b.ids.length; });
    const vecs = new Int8Array(n * dim);
    let o = 0;
    blocs.forEach(([, b], k) => { vecs.set(new Int8Array(bins[k]).subarray(0, b.ids.length * dim), o * dim); ids.push(...b.ids); o += b.ids.length; });
    const norms = new Float32Array(n);
    for (let i = 0; i < n; i++) { let s = 0; for (let j = 0, p = i * dim; j < dim; j++, p++) s += vecs[p] * vecs[p]; norms[i] = Math.sqrt(s) || 1; }
    return { T, model, dim, ids, vecs, norms };
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

// empreinte (jeton CLS normalisé) d'une zone de l'image
async function embed(R, src, sx, sy, sw, sh) {
  const c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high';
  g.drawImage(src, sx, sy, sw, sh, 0, 0, S, S);
  const d = g.getImageData(0, 0, S, S).data, f = new Float32Array(3 * S * S);
  for (let i = 0; i < S * S; i++) for (let k = 0; k < 3; k++) f[k * S * S + i] = (d[i * 4 + k] / 255 - MEAN[k]) / STD[k];
  const o = await R.model({ pixel_values: new R.T.Tensor('float32', f, [1, 3, S, S]) });
  const h = o.last_hidden_state.data, q = new Float32Array(R.dim);
  let s = 0; for (let j = 0; j < R.dim; j++) { q[j] = h[j]; s += h[j] * h[j]; }
  s = Math.sqrt(s) || 1; for (let j = 0; j < R.dim; j++) q[j] /= s;
  return q;
}

// Zones essayées : la photo entière (cadrée par le viseur), et pour une photo importée,
// des cadres au format carte de plus en plus serrés au centre.
function zones(W, H, cropped) {
  const out = [[0, 0, W, H]];
  const fit = (k) => { let h = H * k, w = h * 63 / 88; if (w > W * k) { w = W * k; h = w * 88 / 63; } return [(W - w) / 2, (H - h) / 2, w, h]; };
  if (cropped) out.push(fit(0.92));
  else out.push(fit(1), fit(0.75), fit(0.58), fit(0.45));
  return out;
}

// → [[idCarte, similarité 0..1], …] (les meilleures d'abord)
async function match(blob, cropped, progress, top = 30) {
  const R = await load(progress);
  const bm = await createImageBitmap(blob);
  const best = new Float32Array(R.ids.length).fill(-1);
  for (const z of zones(bm.width, bm.height, cropped)) {
    const q = await embed(R, bm, ...z);
    const { dim, vecs, norms } = R;
    for (let i = 0, p = 0; i < R.ids.length; i++) {
      let s = 0; for (let j = 0; j < dim; j++, p++) s += q[j] * vecs[p];
      s /= norms[i]; if (s > best[i]) best[i] = s;
    }
  }
  bm.close && bm.close();
  const order = [...best.keys()].sort((a, b) => best[b] - best[a]).slice(0, top);
  return order.map(i => [R.ids[i], best[i]]);
}

window.RECO = { load, match, available: () => fetch(EMB + 'index.json', { method: 'HEAD', cache: 'no-cache' }).then(r => r.ok).catch(() => false) };
