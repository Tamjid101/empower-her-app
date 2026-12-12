import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { friendlyError, listClasses, type ClassItem } from './api';
import { useSession } from './session';

// Loads classes between two dates; reloads when the screen is shown again or a booking changes.
export function useClasses(fromMs: number, toMs: number) {
  const { version } = useSession();
  const [data, setData] = useState<ClassItem[] | null>(null);
  const [error, setError] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await listClasses(new Date(fromMs), new Date(toMs)));
      setError('');
    } catch (e) {
      setError(friendlyError(e));
    }
  }, [fromMs, toMs]);

  useEffect(() => {
    load();
  }, [load, version]);
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  return { data, error, refresh, refreshing };
}

// start of today and N days ahead, stable for the whole day so hooks don't reload every render
export function dayRange(daysBack: number, daysAhead: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return [d.getTime() - daysBack * 86400000, d.getTime() + daysAhead * 86400000] as const;
}
