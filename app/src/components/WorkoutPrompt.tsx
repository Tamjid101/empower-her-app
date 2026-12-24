// Empower Me on Home: after a class that has a workout, invite her to log her numbers.
// Shows for up to 3 days, until she logs it or taps "Not this time".
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { myWorkoutToLog } from '../lib/api';
import { relativeDay } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts, radius } from '../theme';
import { DumbbellIcon } from './icons';
import { Button, Small } from './ui';

const SKIP_KEY = 'eh-skip-workout';
const skipped = () => {
  try {
    return globalThis.localStorage?.getItem(SKIP_KEY) ?? '';
  } catch {
    return '';
  }
};

export function WorkoutPrompt() {
  const { version } = useSession();
  const [w, setW] = useState<{ session_id: string; class_name: string; starts_at: string; exercises: number } | null>(null);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    myWorkoutToLog()
      .then((x) => setW(x && x.session_id !== skipped() ? x : null))
      .catch(() => {});
  }, [version]);

  if (!w || hidden) return null;
  const when = relativeDay(new Date(w.starts_at));

  return (
    <View style={{ backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: 16, gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <DumbbellIcon color={colors.hot} size={26} />
        <Text style={{ flex: 1, fontFamily: fonts.display, fontSize: 19, lineHeight: 23, color: colors.text, textTransform: 'uppercase' }}>How did it go?</Text>
      </View>
      <Small>
        {when === 'Today' ? 'Today’s' : `${when}’s`} {w.class_name} workout is ready ({w.exercises} exercise{w.exercises === 1 ? '' : 's'}). Log your numbers and see if you’ve hit a new personal best.
      </Small>
      <Button title="Log my workout" onPress={() => router.push({ pathname: '/workout/[id]', params: { id: w.session_id } })} />
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          try {
            globalThis.localStorage?.setItem(SKIP_KEY, w.session_id);
          } catch {}
          setHidden(true);
        }}
        style={{ alignSelf: 'center', paddingVertical: 10, paddingHorizontal: 16 }}
      >
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 }}>Not this time</Text>
      </Pressable>
    </View>
  );
}
