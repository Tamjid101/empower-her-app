import type { Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { claimReferral, myProfile, myUnreadCount, type Profile } from './api';
import { takeReferral } from './referral';
import { registerForPush } from './push';
import { supabase } from './supabase';
import { syncWebPush } from './webpush';

type Ctx = {
  session: Session | null;
  profile: Profile | null;
  loading: boolean;
  refreshProfile: () => Promise<void>;
  // bumped after any booking change so every screen reloads
  version: number;
  changed: () => void;
  // messages she hasn't opened yet (pink badge on the bell, Profile tab and Messages row)
  unread: number;
  refreshUnread: () => void;
};

const SessionContext = createContext<Ctx>({
  session: null,
  profile: null,
  loading: true,
  refreshProfile: async () => {},
  version: 0,
  changed: () => {},
  unread: 0,
  refreshUnread: () => {},
});

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  const refreshProfile = useCallback(async () => {
    try {
      setProfile(await myProfile());
    } catch {
      setProfile(null);
    }
  }, []);

  // Stay on the splash screen until we know who is signed in *and* have their profile,
  // so admin-only screens aren't refused while the profile is still loading.
  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      if (data.session) await refreshProfile();
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [refreshProfile]);

  const userId = session?.user.id;
  useEffect(() => {
    if (!userId) {
      setProfile(null);
      return;
    }
    refreshProfile();
    // joined through a friend's invite link: claim it once (only works for brand-new members)
    const ref = takeReferral();
    if (ref) claimReferral(ref).then(() => refreshProfile(), () => {});
    registerForPush(userId).catch(() => {});
    syncWebPush().catch(() => {});
  }, [userId, refreshProfile]);

  const changed = useCallback(() => {
    setVersion((v) => v + 1);
    refreshProfile();
  }, [refreshProfile]);

  // unread messages: checked when signed in, when the app comes back to the front, and every minute
  const [unread, setUnread] = useState(0);
  const refreshUnread = useCallback(() => {
    if (!userId) return setUnread(0);
    myUnreadCount().then(setUnread, () => {});
  }, [userId]);
  useEffect(() => {
    refreshUnread();
    const t = setInterval(refreshUnread, 60000);
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refreshUnread());
    return () => {
      clearInterval(t);
      sub.remove();
    };
  }, [refreshUnread, version]);

  return (
    <SessionContext.Provider value={{ session, profile, loading, refreshProfile, version, changed, unread, refreshUnread }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useSession = () => useContext(SessionContext);
