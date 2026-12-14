// Tableau de bord du créateur : statistiques calculées chaque nuit avec le compte de service Firebase
// (secret GitHub FIREBASE_SA) et rangées dans Firestore admin/stats, lisible seulement par le créateur.
// Rien n'est publié dans les fichiers publics du site.
import { initializeApp, cert } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
if (!sa) { console.log('Pas de secret FIREBASE_SA : tableau de bord non mis à jour.'); process.exit(0); }
initializeApp({ credential: cert(sa) });
const auth = getAuth(), db = getFirestore();

const DAY = 864e5, now = Date.now(), day = t => new Date(t).toISOString().slice(0, 10);
const today = day(now);

// ---- Comptes ----
const users = [];
let page;
do { page = await auth.listUsers(1000, page && page.pageToken); users.push(...page.users); } while (page.pageToken);
const ts = s => (s ? Date.parse(s) : 0) || 0;
const seen = u => Math.max(ts(u.metadata.lastRefreshTime), ts(u.metadata.lastSignInTime), ts(u.metadata.creationTime));
const created = u => ts(u.metadata.creationTime);
const comptes = users.length;
const nouveaux = { j1: 0, j7: 0, j30: 0 }, actifs = { j1: 0, j7: 0, j30: 0 };
const parJour = {};   // nouveaux comptes des 30 derniers jours, par date
for (const u of users) {
  const c = created(u), s = seen(u);
  for (const [k, n] of [['j1', 1], ['j7', 7], ['j30', 30]]) { if (now - c < n * DAY) nouveaux[k]++; if (now - s < n * DAY) actifs[k]++; }
  if (now - c < 30 * DAY) { const d = day(c); parJour[d] = (parJour[d] || 0) + 1; }
}
const verifies = users.filter(u => u.emailVerified).length;
const google = users.filter(u => u.providerData.some(p => p.providerId === 'google.com')).length;

// ---- Contenu ----
const count = async q => { try { return (await q.count().get()).data().count; } catch (e) { return null; } };
const profils = await count(db.collection('profils'));
const ventes = await count(db.collection('ventesFr'));
const ventes30 = await count(db.collection('ventesFr').where('d', '>=', day(now - 30 * DAY)));
const sauvegardes = await count(db.collectionGroup('sauvegarde').where('n', '>=', 0));

// ---- Abonnés VIP (extension Stripe : customers/{uid}/subscriptions) ----
const vip = { abonnes: 0, mensuels: 0, annuels: 0, mrr: 0, resilies: 0 };
try {
  const subs = await db.collectionGroup('subscriptions').where('status', 'in', ['active', 'trialing']).get();
  subs.forEach(d => {
    const s = d.data(), it = (s.items || [])[0], pr = it && it.price, an = pr && pr.recurring && pr.recurring.interval === 'year';
    const eur = pr && pr.unit_amount ? pr.unit_amount / 100 : (an ? 48 : 4.99);
    vip.abonnes++; if (an) vip.annuels++; else vip.mensuels++;
    vip.mrr += an ? eur / 12 : eur; if (s.cancel_at_period_end) vip.resilies++;
  });
  vip.mrr = Math.round(vip.mrr * 100) / 100;
} catch (e) { }

// ---- Historique (un point par jour, 400 jours au plus) ----
const ref = db.doc('admin/stats');
const old = (await ref.get()).data() || {};
const hist = (Array.isArray(old.hist) ? old.hist : []).filter(h => h.d !== today);
hist.push({ d: today, comptes, actifs1: actifs.j1, actifs7: actifs.j7, nouveaux: nouveaux.j1, ventes: ventes ?? 0, vip: vip.abonnes });

await ref.set({
  maj: new Date().toISOString(), comptes, verifies, google, nouveaux, actifs, parJour,
  profils, ventes, ventes30, sauvegardes, vip,
  hist: hist.slice(-400)
});
console.log(`Tableau de bord : ${comptes} compte(s), ${actifs.j7} actif(s) sur 7 jours, ${nouveaux.j7} nouveau(x) sur 7 jours.`);
