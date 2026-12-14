// Installing the web app on a phone's home screen.
// Android/Chrome offers an install prompt we can trigger; iPhone needs Share → Add to Home Screen.
import { Platform } from 'react-native';

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as PromptEvent;
    listeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((f) => f());
  });
}

export function installState(): 'native' | 'installed' | 'ios' | 'prompt' | 'manual' {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'native';
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  if (standalone) return 'installed';
  const ua = navigator.userAgent;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  return deferred ? 'prompt' : 'manual';
}

export async function promptInstall() {
  if (!deferred) return false;
  await deferred.prompt();
  const { outcome } = await deferred.userChoice;
  deferred = null;
  return outcome === 'accepted';
}

export function onInstallChange(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

const KEY = 'eh-install-hint-hidden';
export const hintHidden = () => Platform.OS === 'web' && typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
export const hideHint = () => {
  if (Platform.OS === 'web' && typeof localStorage !== 'undefined') localStorage.setItem(KEY, '1');
};
