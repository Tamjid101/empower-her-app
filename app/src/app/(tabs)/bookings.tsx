import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClassRow } from '../../components/ClassRow';
import { Empty, ErrorText, H1, Loading } from '../../components/ui';
import { friendlyError, heldFor, myBookings, type MyBooking } from '../../lib/api';
import { useSession } from '../../lib/session';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';

export default function Bookings() {
  const [tab, setTab] = useState<'up' | 'past'>('up');
  const [from, to] = useMemo(() => dayRange(0, 60), []);
  const up = useClasses(from, to);
  const { version } = useSession();
  const [past, setPast] = useState<MyBooking[] | null>(null);
  const [err, setErr] = useState('');

  const loadPast = useCallback(async () => {
    try {
      const now = Date.now();
      const all = await myBookings();
      setPast(
        all
          .filter((b) => b.status !== 'booked' && b.status !== 'waitlist' || new Date(b.session.starts_at).getTime() < now)
          .sort((a, b) => +new Date(b.session.starts_at) - +new Date(a.session.starts_at)),
      );
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    loadPast();
  }, [loadPast, version]);
  useFocusEffect(useCallback(() => void loadPast(), [loadPast]));

  const now = Date.now();
  const upcoming = (up.data ?? []).filter(
    (c) => (c.my_status === 'booked' || c.my_status === 'waitlist' || heldFor(c, now)) && new Date(c.starts_at).getTime() > now,
  );

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={st.wrap}
        refreshControl={
          <RefreshControl
            refreshing={up.refreshing}
            onRefresh={() => {
              up.refresh();
              loadPast();
            }}
            tintColor={colors.pink}
          />
        }
      >
        <H1 style={{ marginTop: 8, marginBottom: 14, fontSize: 34, lineHeight: 40 }}>Bookings</H1>
        <View style={st.seg}>
          {(['up', 'past'] as const).map((k) => (
            <Pressable key={k} onPress={() => setTab(k)} style={[st.segBtn, tab === k && st.segOn]} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
              <Text style={[st.segText, tab === k && { color: colors.text }]}>{k === 'up' ? `Upcoming (${upcoming.length})` : 'Past & cancelled'}</Text>
            </Pressable>
          ))}
        </View>
        <ErrorText>{up.error || err}</ErrorText>

        {tab === 'up' ? (
          up.data == null ? (
            <Loading />
          ) : upcoming.length ? (
            upcoming.map((c, i) => (
              <ClassRow
                key={c.session_id}
                id={c.session_id}
                startsAt={c.starts_at}
                name={c.class_name}
                colour={c.colour}
                trainer={c.trainer_name}
                durationMin={c.duration_min}
                showDate
                capacity={c.capacity}
                seatsTaken={c.seats_taken}
                status={heldFor(c, now) ? null : c.my_status}
                heldUntil={c.my_hold_until}
                waitlistPosition={c.my_waitlist_position}
                classCancelled={c.cancelled}
                last={i === upcoming.length - 1}
              />
            ))
          ) : (
            <Empty title="No bookings">Book a class and it will show up here.</Empty>
          )
        ) : past == null ? (
          <Loading />
        ) : past.length ? (
          past.map((b, i) => (
            <ClassRow
              key={b.id}
              id={b.session.id}
              startsAt={b.session.starts_at}
              name={b.session.class_type.name}
              colour={b.session.class_type.colour}
              trainer={b.session.trainer?.name ?? null}
              durationMin={b.session.class_type.duration_min}
              showDate
              status={b.status === 'booked' ? 'attended' : b.status}
              last={i === past.length - 1}
            />
          ))
        ) : (
          <Empty title="Nothing yet">Your class history will appear here.</Empty>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingTop: 0, paddingBottom: 40 },
  seg: { flexDirection: 'row', height: 36, padding: 2, borderRadius: 10, backgroundColor: '#1F1C22', marginBottom: 6 },
  segBtn: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.dim },
  segText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
});
