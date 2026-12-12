import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClassRow } from '../../components/ClassRow';
import { Empty, ErrorText, H1, Loading } from '../../components/ui';
import { dayKey, dayNum, weekdayShort } from '../../lib/format';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts, radius } from '../../theme';

const DAYS = 14;

export default function Classes() {
  const [from, to] = useMemo(() => dayRange(0, DAYS), []);
  const { data, error, refresh, refreshing } = useClasses(from, to);
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => new Date(from + i * 86400000 + 12 * 3600000)), [from]);
  const [day, setDay] = useState(dayKey(new Date()));
  const [type, setType] = useState<string>('all');

  const types = useMemo(() => {
    const m = new Map<string, string>();
    (data ?? []).forEach((c) => m.set(c.class_type_id, c.class_name));
    return [...m.entries()];
  }, [data]);

  const now = Date.now();
  const list = (data ?? []).filter(
    (c) => dayKey(new Date(c.starts_at)) === day && (type === 'all' || c.class_type_id === type),
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.pink} />}
        stickyHeaderIndices={[1]}
      >
        <H1 style={{ paddingHorizontal: 18, marginTop: 6, marginBottom: 14 }}>Classes</H1>
        <View style={{ backgroundColor: colors.ink, paddingBottom: 6 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.strip}>
            {days.map((d, i) => {
              const k = dayKey(d);
              const on = k === day;
              const mine = (data ?? []).some(
                (c) => dayKey(new Date(c.starts_at)) === k && (c.my_status === 'booked' || c.my_status === 'waitlist'),
              );
              const none = data != null && !(data ?? []).some((c) => dayKey(new Date(c.starts_at)) === k);
              return (
                <Pressable
                  key={k}
                  onPress={() => setDay(k)}
                  style={[st.day, on && st.dayOn, none && { opacity: 0.45 }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                >
                  <Text style={[st.dayName, on && { color: '#fff' }]}>{i === 0 ? 'Today' : weekdayShort(d)}</Text>
                  <Text style={st.dayNum}>{dayNum(d)}</Text>
                  {mine ? <View style={[st.dot, on && { backgroundColor: '#fff' }]} /> : <View style={{ height: 5 }} />}
                </Pressable>
              );
            })}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.chips}>
            {[['all', 'All'] as [string, string], ...types].map(([id, name]) => (
              <Pressable key={id} onPress={() => setType(id)} style={[st.chip, type === id && st.chipOn]}>
                <Text style={[st.chipText, type === id && { color: colors.text }]}>{name.split(' ')[0]}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <View style={{ paddingHorizontal: 18, paddingTop: 8 }}>
          <ErrorText>{error}</ErrorText>
          {data == null ? (
            <Loading />
          ) : list.length ? (
            list.map((c) => {
              const ended = new Date(c.starts_at).getTime() < now;
              return (
                <ClassRow
                  key={c.session_id}
                  id={c.session_id}
                  startsAt={c.starts_at}
                  name={c.class_name}
                  colour={c.colour}
                  trainer={c.trainer_name}
                  durationMin={c.duration_min}
                  capacity={c.capacity}
                  seatsTaken={c.seats_taken}
                  status={c.my_status === 'cancelled' ? null : c.my_status}
                  waitlistPosition={c.my_waitlist_position}
                  classCancelled={c.cancelled}
                  heldUntil={c.my_hold_until}
                  faded={ended || c.cancelled}
                />
              );
            })
          ) : (
            <Empty title="No classes">Nothing on this day. Recovery counts too.</Empty>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  strip: { paddingHorizontal: 18, gap: 8, paddingVertical: 2 },
  day: {
    width: 56,
    height: 74,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  dayOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  dayName: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.text2 },
  dayNum: { fontFamily: fonts.display, fontSize: 20, color: colors.text },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.hot },
  chips: { paddingHorizontal: 18, gap: 8, paddingTop: 12 },
  chip: { height: 36, paddingHorizontal: 14, borderRadius: radius.button, borderWidth: 1, borderColor: colors.line, justifyContent: 'center' },
  chipOn: { borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
});
