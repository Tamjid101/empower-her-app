// Empower Her service worker: makes the app installable and shows phone notifications.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});

self.addEventListener('push', (event) => {
  let msg = {};
  try {
    msg = event.data ? event.data.json() : {};
  } catch {
    msg = { body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(msg.title || 'Empower Her Club', {
      body: msg.body || '',
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-96.png',
      tag: msg.tag,
      data: { url: msg.url || '/notifications' },
    }),
  );
});

// tapping a notification opens the app on the right screen
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (open) return open.focus().then((w) => (w || open).navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});

// the browser replaced the subscription: tell the app to save the new one next time it opens
self.addEventListener('pushsubscriptionchange', () => {});
