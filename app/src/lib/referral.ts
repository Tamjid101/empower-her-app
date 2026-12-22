import { Platform } from 'react-native';

// Bring a friend: the invite link is the app's sign-in page with ?ref=CODE. The code is kept on
// the phone until she has signed up, then claimed once (see session.tsx).
const KEY = 'eh-ref';
export const APP_URL = 'https://empower-her.clubapp.workers.dev';

export function inviteLink(code: string) {
  const base = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.origin : APP_URL;
  return `${base}/sign-in?ref=${encodeURIComponent(code)}`;
}

export function rememberReferral(code: string | undefined) {
  if (!code || Platform.OS !== 'web') return;
  try {
    localStorage.setItem(KEY, code.trim().toUpperCase());
  } catch {}
}

export function takeReferral(): string | null {
  if (Platform.OS !== 'web') return null;
  try {
    const c = localStorage.getItem(KEY);
    localStorage.removeItem(KEY);
    return c;
  } catch {
    return null;
  }
}

export function hasReferral() {
  if (Platform.OS !== 'web') return false;
  try {
    return Boolean(localStorage.getItem(KEY));
  } catch {
    return false;
  }
}

// share sheet where the phone has one; otherwise copy the message
export async function shareInvite(code: string): Promise<'shared' | 'copied' | 'failed'> {
  const url = inviteLink(code);
  const text = 'Come and train with me at Empower Her Club! Women-only classes in Woodford. Your first class is free with my link:';
  try {
    if (typeof navigator !== 'undefined' && 'share' in navigator) {
      await (navigator as Navigator).share({ title: 'Empower Her Club', text, url });
      return 'shared';
    }
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') return 'shared';
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return 'copied';
  } catch {
    return 'failed';
  }
}
