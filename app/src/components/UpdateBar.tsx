// Web app only: an installed app that's been left open keeps running the version it started with,
// because phones resume it without reloading. When she comes back to it (and every 10 minutes) this
// checks whether a newer version is live. On screens with nothing to lose it refreshes by itself;
// anywhere else it shows a bar to tap, so nothing half-typed, half-picked or half-logged is lost.
import { usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, Pressable, Text } from 'react-native';
import { colors, fonts } from '../theme';

const KEY = 'eh-updated-to';
const SAFE = ['/', '/bookings', '/profile', '/admin', '/admin/members'];
const scripts = (html: string) => [...new Set(html.match(/\/_expo\/static\/js\/web\/[^"'\s]+\.js/g) ?? [])].sort().join();

export function UpdateBar() {
  const path = usePathname();
  const pathRef = useRef(path);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    pathRef.current = path;
  }, [path]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined' || __DEV__) return;
    // what this page started with (later pages load more files, so look once, at the start)
    const mine = scripts([...document.querySelectorAll('script[src]')].map((s) => `"${s.getAttribute('src')}"`).join(' '));
    const started = mine.split(',');
    let busy = false;
    const check = async () => {
      if (busy || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const res = await fetch('/', { cache: 'no-store' });
        const live = res.ok ? scripts(await res.text()) : '';
        if (!live || live.split(',').every((s) => started.includes(s))) return;
        const typed = [...document.querySelectorAll('input:not([type=checkbox]), textarea')].some((e) => (e as HTMLInputElement).value);
        let tried = true;
        try {
          tried = sessionStorage.getItem(KEY) === live; // never refresh twice for the same version
          sessionStorage.setItem(KEY, live);
        } catch {}
        if (!tried && !typed && SAFE.includes(pathRef.current)) window.location.reload();
        else setReady(true);
      } catch {
        // offline: try again next time
      } finally {
        busy = false;
      }
    };
    check();
    document.addEventListener('visibilitychange', check);
    const t = setInterval(check, 600000);
    return () => {
      document.removeEventListener('visibilitychange', check);
      clearInterval(t);
    };
  }, []);

  if (!ready) return null;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => window.location.reload()}
      style={({ pressed }) => ({ backgroundColor: pressed ? colors.hot : colors.pink, minHeight: 48, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' })}
    >
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink }}>New version ready. Tap to update</Text>
    </Pressable>
  );
}
