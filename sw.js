// Toujours la dernière version en ligne (sans le cache de 10 min du navigateur),
// copie locale seulement si l'ordinateur est hors connexion.
// Déménagement : si l'adresse renvoie ailleurs (knbcollection.com), on suit le navigateur
// vers la nouvelle adresse et ce service worker se retire.
const CACHE = 'ma-collection-v3';
self.addEventListener('install', () => { self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
let moved = false;
async function leave() {
  if (moved) return; moved = true;
  try { for (const k of await caches.keys()) await caches.delete(k); await self.registration.unregister(); } catch (e) { }
}
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(r => {
      if (r.redirected && new URL(r.url).origin !== location.origin) {
        e.waitUntil(leave());
        // page : le navigateur part sur la nouvelle adresse ; fichiers : servis tels quels
        return e.request.mode === 'navigate' ? Response.redirect(r.url, 302) : r;
      }
      if (r.ok) { const c = r.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); }
      return r;
    }).catch(() => caches.match(e.request).then(r => r || Response.error()))
  );
});
