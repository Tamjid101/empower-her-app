// Service worker for the installable web app. It caches nothing, so members always get
// the latest version; it's here so phones treat the site as an app (and for notifications later).
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
