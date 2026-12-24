// The first-open walkthrough: whether it has been seen on this phone, a way to replay it, and
// where on screen the things it points at are (screens register them with tourTarget).
import { useSyncExternalStore } from 'react';
type Measurable = { measureInWindow: (cb: (x: number, y: number, w: number, h: number) => void) => void };

const KEY = 'eh-tour-v1';
const store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

let open = false;
let seenThisSession = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const tourSeen = () => seenThisSession || store()?.getItem(KEY) === 'done';
export function finishTour() {
  seenThisSession = true;
  store()?.setItem(KEY, 'done');
  open = false;
  emit();
}
export function startTour() {
  open = true;
  emit();
}
export const useTourOpen = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => open,
  );

// things on screen the tour can point at (e.g. the Messages bell on Home)
const targets: Record<string, Measurable | null> = {};
export const tourTarget = (name: string) => (v: unknown) => {
  targets[name] = (v as Measurable | null) ?? null;
};
export function measureTarget(name: string): Promise<{ x: number; y: number; w: number; h: number } | null> {
  const v = targets[name];
  if (!v) return Promise.resolve(null);
  return new Promise((resolve) => v.measureInWindow((x, y, w, h) => resolve(w && h ? { x, y, w, h } : null)));
}
