// En développement : le service worker complet est généré après `npm run build`.
// Ne pas garder un cache de production pendant les essais Vite.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.registration.unregister()));
