// Prix du marché français : médiane des ventes réelles déclarées dans Vendre (90 derniers jours).
// Lit Firestore ventesFr/{uid}_{annonce} { k: 'pk:<carte>' | 'op:<carte>', p: prix €, d: 'AAAA-MM-JJ', m: cote du moment }
// avec un compte de service (secret GitHub FIREBASE_SA), et publie seulement le résumé :
//   data/ventes-fr.json et data/op/ventes-fr.json = { updated, c: { <carte>: [médiane, nombre de ventes] } }
// Une carte n'apparaît qu'à partir de 3 ventes venant d'au moins 2 comptes différents.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

const MIN_VENTES = 3, MIN_COMPTES = 2, JOURS = 90;
const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
if (!sa) { console.log('Pas de secret FIREBASE_SA : prix du marché français non calculé.'); process.exit(0); }
initializeApp({ credential: cert(sa) });
const db = getFirestore();

const today = new Date().toISOString().slice(0, 10);
const since = new Date(Date.now() - JOURS * 864e5).toISOString().slice(0, 10);
const snap = await db.collection('ventesFr').where('d', '>=', since).get();

const groups = new Map();   // 'pk:base1-4' -> [{ p, u }]
let lues = 0, ecartees = 0;
snap.forEach(doc => {
  const v = doc.data(); lues++;
  const p = Number(v.p), m = Number(v.m) || 0, k = String(v.k || '');
  if (!/^(pk|op):[\w.-]+$/.test(k) || !(p > 0) || p > 100000) { ecartees++; return; }
  if (m > 0 && (p > m * 10 || p < m / 10)) { ecartees++; return; }   // prix aberrant par rapport à la cote du moment
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push({ p, u: doc.id.split('_')[0] });
});

const median = a => { const s = [...a].sort((x, y) => x - y), n = s.length; return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const out = { pk: {}, op: {} };
for (const [k, l] of groups) {
  if (l.length < MIN_VENTES || new Set(l.map(x => x.u)).size < MIN_COMPTES) continue;
  const [g, id] = [k.slice(0, 2), k.slice(3)];
  out[g][id] = [Math.round(median(l.map(x => x.p)) * 100) / 100, l.length];
}

for (const [g, file] of [['pk', 'data/ventes-fr.json'], ['op', 'data/op/ventes-fr.json']]) {
  const old = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (old && JSON.stringify(old.c) === JSON.stringify(out[g])) continue;   // rien de neuf : pas de modification du fichier
  writeFileSync(file, JSON.stringify({ updated: today, jours: JOURS, c: out[g] }));
}
console.log(`Prix du marché français : ${lues} vente(s) lue(s), ${ecartees} écartée(s), ${Object.keys(out.pk).length} carte(s) Pokémon et ${Object.keys(out.op).length} One Piece avec un prix.`);
