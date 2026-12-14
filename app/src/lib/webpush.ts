// Phone notifications for the web app (Web Push).
// Android: works in Chrome, installed or not. iPhone: iOS 16.4+, and only once the app is on the Home Screen.
import { Platform } from 'react-native';
import { installState } from './install';
import { supabase } from './supabase';

// public half of the server's key pair (the private half is a Supabase function secret)
const VAPID_PUBLIC_KEY = 'BJCQjLMkYGE09bts-XyxBf3oSqK-yROeL23kW-VH7ZXIEEyHzhR150vs23T9NuPddbHp_JaXOhKI4PoMef5siU0';

export type WebPushState =
  | 'native' // the phone app, which uses its own push
  | 'unsupported' // this browser can't do it
  | 'needs-install' // iPhone in Safari: add to Home Screen first
  | 'blocked' // she said no; only the phone's settings can undo it
  | 'off'
  | 'on';

const hasApis = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration() {
  const existing = await navigator.serviceWorker.getRegistration();
  return existing ?? navigator.serviceWorker.register('/sw.js');
}

async function currentSubscription() {
  const reg = await registration();
  return reg.pushManager.getSubscription();
}

export async function webPushState(): Promise<WebPushState> {
  if (Platform.OS !== 'web') return 'native';
  const ios = installState() === 'ios';
  if (!hasApis()) return ios ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  if (Notification.permission !== 'granted') return 'off';
  try {
    return (await currentSubscription()) ? 'on' : 'off';
  } catch {
    return 'off';
  }
}

function keyBytes(base64url: string) {
  const b64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function save(sub: PushSubscription) {
  const j = sub.toJSON();
  const { error } = await supabase.rpc('save_web_push', {
    p_endpoint: sub.endpoint,
    p_p256dh: j.keys?.p256dh ?? '',
    p_auth: j.keys?.auth ?? '',
    p_user_agent: navigator.userAgent,
  });
  if (error) throw error;
}

// Must be called from a tap: browsers only show the permission question after a user action.
export async function enableWebPush(): Promise<WebPushState> {
  if (!hasApis()) return webPushState();
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
  await save(sub);
  return 'on';
}

export async function disableWebPush(): Promise<WebPushState> {
  const sub = hasApis() ? await currentSubscription() : null;
  if (sub) {
    await supabase.rpc('remove_web_push', { p_endpoint: sub.endpoint });
    await sub.unsubscribe();
  }
  return webPushState();
}

// On sign-in: if this phone already allowed notifications, make sure the server has its
// current subscription and that it belongs to whoever is signed in now.
export async function syncWebPush() {
  if (Platform.OS !== 'web' || !hasApis() || Notification.permission !== 'granted') return;
  const sub = await currentSubscription();
  if (sub) await save(sub);
}

// Before signing out: stop this phone getting the previous member's notifications.
export async function forgetWebPush() {
  if (Platform.OS !== 'web' || !hasApis()) return;
  const sub = await currentSubscription().catch(() => null);
  if (sub) await supabase.rpc('remove_web_push', { p_endpoint: sub.endpoint });
}
