import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BellIcon } from '../../components/icons';
import { ClassRow, statusPill } from '../../components/ClassRow';
import { Button, Empty, ErrorText, H1, H2, Loading, Small } from '../../components/ui';
import { checkIn, friendlyError, type ClassItem } from '../../lib/api';
import { countdown, greeting, relativeDay, time } from '../../lib/format';
import { useSession } from '../../lib/session';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';

const CHECKIN_OPENS_MIN = 60;

export default function Home() {
  const { profile, changed } = useSession();
  const [from, to] = useMemo(() => dayRange(0, 28), []);
  const { data, error, refresh, refreshing } = useClasses(from, to);
  const now = useNow();

  const mine = (data ?? []).filter(
    (c) => (c.my_status === 'booked' || c.my_status === 'waitlist') && new Date(c.starts_at).getTime() + c.duration_min * 60000 > now,
  );
  const next = mine.find((c) => c.my_status === 'booked' && !c.cancelled);
  const rest = mine.filter((c) => c !== next).slice(0, 5);
  const first = profile?.full_name?.split(' ')[0];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={st.wrap}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.pink} />}
      >
        <View style={st.top}>
          <Image source={require('../../../assets/brand/mark.png')} style={st.mark} resizeMode="contain" />
          <View style={{ flex: 1 }}>
            <Small>{greeting()}</Small>
            <H1 style={{ fontSize: 26 }}>{first ? `Hi, ${first}` : 'Hi there'}</H1>
          </View>
          <Pressable onPress={() => router.push('/notifications')} style={st.bell} accessibilityLabel="Messages">
            <BellIcon color={colors.text} size={22} />
          </Pressable>
        </View>

        {data == null ? <Loading /> : next ? <Hero c={next} now={now} onChange={changed} /> : <NoClass />}
        <ErrorText>{error}</ErrorText>

        <View style={st.stats}>
          <Stat big={String(profile?.credits ?? 0)} label="credits left" onPress={() => router.push('/credits')} />
          <Stat big={String(mine.filter((c) => c.my_status === 'booked').length)} label="booked" />
          <Stat big={String(mine.filter((c) => c.my_status === 'waitlist').length)} label="waitlisted" />
        </View>

        <H2 style={{ marginTop: 24, marginBottom: 12 }}>Upcoming</H2>
        {rest.length ? (
          rest.map((c) => (
            <ClassRow
              key={c.session_id}
              id={c.session_id}
              startsAt={c.starts_at}
              name={c.class_name}
              colour={c.colour}
              trainer={c.trainer_name}
              durationMin={c.duration_min}
              showDate
              status={c.my_status}
              waitlistPosition={c.my_waitlist_position}
              classCancelled={c.cancelled}
            />
          ))
        ) : (
          <Empty title="Nothing else booked">Your week is wide open.</Empty>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Hero({ c, now, onChange }: { c: ClassItem; now: number; onChange: () => void }) {
  const start = new Date(c.starts_at);
  const ms = start.getTime() - now;
  const opens = start.getTime() - CHECKIN_OPENS_MIN * 60000;
  const [justChecked, setChecked] = useState(false);
  const checked = justChecked || c.my_checked_in;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cd = countdown(ms);

  // progress: booked (0) → check-in opens (50%) → class starts (100%)
  const pct = checked ? 100 : now >= opens ? 50 + 50 * Math.min(1, (now - opens) / (CHECKIN_OPENS_MIN * 60000)) : Math.max(6, 50 - (50 * (opens - now)) / (24 * 3600000));

  async function doCheckIn() {
    if (!c.my_booking_id) return;
    setBusy(true);
    setErr('');
    try {
      await checkIn(c.my_booking_id);
      setChecked(true);
      onChange();
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  return (
    <Pressable onPress={() => router.push({ pathname: '/class/[id]', params: { id: c.session_id } })} style={st.hero}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Small>Next class · {relativeDay(start)}</Small>
          <Text style={st.heroName}>{c.class_name}</Text>
          <Small>with {c.trainer_name ?? 'Empower Her'} · {c.location}</Small>
        </View>
        {statusPill('booked', { checkedIn: checked })}
      </View>

      <Text style={st.count} accessibilityLabel={`Starts in ${cd.big}`}>
        {cd.parts.map((p, i) => (
          <Text key={i}>
            {p}
            {i < cd.units.length ? <Text style={{ color: colors.hot }}>{cd.units[i]}</Text> : null}
          </Text>
        ))}
      </Text>
      <Small>{checked ? "You're checked in" : 'until class starts'}</Small>

      <View style={st.facts}>
        <Fact big={time(start)} label="starts" />
        <Fact big={`${c.duration_min} min`} label="duration" />
        <Fact big={`${c.capacity - c.seats_taken} / ${c.capacity}`} label="spots left" />
      </View>

      <View style={st.rail}>
        <View style={[st.fill, { width: `${pct}%` }]} />
      </View>
      <View style={st.stops}>
        <Text style={[st.stop, { color: colors.text }]}>Booked</Text>
        <Text style={[st.stop, now >= opens && { color: colors.text }]}>Check-in</Text>
        <Text style={[st.stop, checked && ms <= 0 && { color: colors.text }]}>Class</Text>
      </View>

      {checked ? (
        <Button kind="ok" title={`Checked in · see you at ${time(start)}`} disabled style={{ marginTop: 16 }} />
      ) : now >= opens ? (
        <Button title="Check in now" onPress={doCheckIn} loading={busy} style={{ marginTop: 16 }} />
      ) : (
        <Button kind="ghost" title={`Check-in opens ${time(new Date(opens))}`} disabled style={{ marginTop: 16 }} />
      )}
      <ErrorText>{err}</ErrorText>
    </Pressable>
  );
}

function NoClass() {
  return (
    <View style={st.hero}>
      <Small>Next class</Small>
      <Text style={st.heroName}>Nothing booked yet</Text>
      <Small>Pick a class and your countdown starts here.</Small>
      <Button title="Browse classes" onPress={() => router.navigate('/classes')} style={{ marginTop: 16 }} />
    </View>
  );
}

const Fact = ({ big, label }: { big: string; label: string }) => (
  <View style={st.fact}>
    <Text style={st.factBig}>{big}</Text>
    <Small>{label}</Small>
  </View>
);
const Stat = ({ big, label, onPress }: { big: string; label: string; onPress?: () => void }) => (
  <Pressable style={st.fact} onPress={onPress} disabled={!onPress}>
    <Text style={st.factBig}>{big}</Text>
    <Small>{label}</Small>
  </Pressable>
);

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const st = StyleSheet.create({
  wrap: { padding: 18, paddingBottom: 40 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 },
  mark: { width: 34, height: 45 },
  bell: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  hero: {
    borderRadius: 28,
    padding: 20,
    backgroundColor: '#1d0f26',
    borderWidth: 1.5,
    borderColor: 'rgba(228,31,144,0.55)',
  },
  heroName: { fontFamily: fonts.display, fontSize: 26, lineHeight: 28, color: colors.text, marginVertical: 4 },
  count: { fontFamily: fonts.display, fontSize: 52, color: colors.text, marginTop: 18, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  facts: { flexDirection: 'row', gap: 8, marginVertical: 16 },
  fact: { flex: 1, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 16, padding: 12 },
  factBig: { fontFamily: fonts.displayBold, fontSize: 17, color: colors.text },
  rail: { height: 6, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.1)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 6, backgroundColor: colors.pink },
  stops: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 },
  stop: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.text3 },
  stats: { flexDirection: 'row', gap: 8, marginTop: 16 },
});
