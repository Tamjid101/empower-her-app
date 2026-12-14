import { useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClassRow } from '../../components/ClassRow';
import { Empty, ErrorText, H1, Loading, RuleHeading } from '../../components/ui';
import { dateLong, dayKey, dayNum, weekdayShort } from '../../lib/format';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';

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
        <H1 style={{ paddingHorizontal: 20, marginTop: 8, marginBottom: 14, fontSize: 34, lineHeight: 40 }}>Classes</H1>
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
                  <Text style={[st.dayName, on && { color: colors.ink }]}>{i === 0 ? 'Today' : weekdayShort(d)}</Text>
                  <Text style={[st.dayNum, on && { color: colors.ink }]}>{dayNum(d)}</Text>
                  {mine ? <View style={[st.dot, on && { backgroundColor: colors.ink }]} /> : <View style={{ height: 5 }} />}
                </Pressable>
              );
            })}
          </ScrollView>
          <View style={st.seg} accessibilityRole="tablist">
            {[['all', 'All'] as [string, string], ...types].map(([id, name]) => {
              const on = type === id;
              return (
                <Pressable key={id} onPress={() => setType(id)} style={[st.segBtn, on && st.segOn]} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                  <Text style={[st.segText, on && { color: colors.text }]} numberOfLines={1}>{name.split(' ')[0]}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        <RuleHeading style={{ marginHorizontal: 20, marginTop: 14 }}>
          {day === dayKey(new Date()) ? 'Today · ' : ''}
          {dateLong(days.find((d) => dayKey(d) === day) ?? new Date())}
        </RuleHeading>
        <View style={{ paddingHorizontal: 20, paddingTop: 2 }}>
          <ErrorText>{error}</ErrorText>
          {data == null ? (
            <Loading />
          ) : list.length ? (
            list.map((c, i) => {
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
                  last={i === list.length - 1}
                />
              );
            })
          ) : (
            <View style={{ marginTop: 12 }}>
              <Empty title="Rest day">No classes on this day. Recovery counts too.</Empty>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  strip: { paddingHorizontal: 20, gap: 6, paddingVertical: 2 },
  day: {
    width: 46,
    height: 62,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(244,239,234,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dayOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  dayName: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.text },
  dayNum: { fontFamily: fonts.displayBold, fontSize: 18, lineHeight: 22, color: colors.text },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.hot },
  seg: { flexDirection: 'row', marginTop: 14, marginHorizontal: 20, height: 36, padding: 2, borderRadius: 10, backgroundColor: '#1F1C22' },
  segBtn: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.dim },
  segText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
});
