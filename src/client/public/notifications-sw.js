// No fetch handler. The panel, API and Mini App retain their own caching policies.
self.addEventListener('push', (event) => {
  if (!event.data) return;
  const p = event.data.json();
  const actions = [{ action: 'open', title: p.label }];
  if (p.read) actions.push({ action: 'read', title: p.read });
  event.waitUntil(
    self.registration.showNotification(p.title, {
      body: p.body,
      tag: p.id,
      icon: '/studio-icon.svg',
      data: { path: p.open, read: !!p.read },
      actions: actions.slice(0, Notification.maxActions ?? 0),
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  const { path, read } = event.notification.data;
  event.notification.close();
  if (!/^\/notifications(?:\/open\/[a-z0-9-]+|\?tab=(?:push|telegram))$/i.test(path)) return;
  const url = new URL(path, self.location.origin);
  if (read && event.action === 'read') url.searchParams.set('action', 'read');
  event.waitUntil(self.clients.openWindow(url.href));
});
