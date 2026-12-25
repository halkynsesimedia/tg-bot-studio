import { command, read } from '../../services/query';
export const base = '/api/notifications/';
export function write<T = unknown>(url: string, body: unknown = {}, method = 'POST') {
  return command<T>(base + url, {
    method,
    headers: { 'X-Studio-Notifications': '1' },
    ...(method === 'DELETE' ? {} : { body: JSON.stringify(body) }),
  });
}
export const supported = () =>
  window.isSecureContext &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;
export async function subscribe(name: string, persistent: boolean, lang: string) {
  if (!supported() || (await Notification.requestPermission()) !== 'granted')
    throw new Error('permission');
  const { key } = await read<{ key: string }>(base + 'push/config');
  await navigator.serviceWorker.register('/notifications-sw.js', {
    scope: '/',
    updateViaCache: 'none',
  });
  const registration = await navigator.serviceWorker.ready;
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) =>
    c.charCodeAt(0),
  );
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: bytes,
  });
  return write<{ id: string }>('devices', {
    name,
    lang,
    persistent,
    subscription: subscription.toJSON(),
  });
}
export async function resume() {
  if (!supported() || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  if (!reg?.active?.scriptURL.endsWith('/notifications-sw.js')) return;
  const sub = await reg.pushManager.getSubscription();
  if (sub)
    await write('devices', {
      name: 'Browser',
      lang: 'en',
      persistent: false,
      subscription: sub.toJSON(),
      resume: true,
    });
}
