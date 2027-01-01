import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Image, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ClassRow } from '../../components/ClassRow';
import { ClassFigure } from '../../components/Figures';
import { BellIcon } from '../../components/icons';
import { tourTarget } from '../../lib/tour';
import { InstallHint } from '../../components/InstallHint';
import { NotifyHint } from '../../components/NotifyHint';
import { ReviewCard } from '../../components/ReviewCard';
import { WorkoutPrompt } from '../../components/WorkoutPrompt';
import { LaunchCountdown } from '../../components/LaunchCountdown';
import { Barbell, CountBadge, Empty, ErrorText, Label, Loading } from '../../components/ui';
import { addToCalendar, isInCalendar } from '../../lib/calendar';
import { checkIn, friendlyError, heldFor, myCreditLots, nextMonthCredits, type ClassItem, type CreditLot } from '../../lib/api';
import { dateMedium, greeting, relativeDay, time } from '../../lib/format';
import { useSession } from '../../lib/session';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';
import { empowerMe } from '../../lib/features';

const CHECKIN_OPENS_MIN = 60;
const SOON_DAYS = 14; // credits expiring within this many days show as pink plates

export default function Home() {
  const { profile, changed, version, unread } = useSession();
  const [from, to] = useMemo(() => dayRange(0, 28), []);
  const { data, error, refresh, refreshing } = useClasses(from, to);
  const now = useNow();
  const [lots, setLots] = useState<CreditLot[] | null>(null);

  useEffect(() => {
    myCreditLots().then(setLots).catch(() => setLots([]));
  }, [version]);

  const mine = (data ?? []).filter(
    (c) =>
      (c.my_status === 'booked' || c.my_status === 'waitlist' || heldFor(c, now)) &&
      new Date(c.starts_at).getTime() + c.duration_min * 60000 > now,
  );
  const next = mine.find((c) => c.my_status === 'booked' && !c.cancelled);
  const rest = mine.filter((c) => c !== next).slice(0, 5);
  const first = profile?.full_name?.split(' ')[0];
  const hello = greeting().replace('Good ', '');

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 40 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              refresh();
              myCreditLots().then(setLots).catch(() => {});
            }}
            tintColor={colors.pink}
          />
        }
      >
        <View style={st.top}>
          <Image source={require('../../../assets/brand/mark.png')} style={st.mark} resizeMode="contain" accessibilityLabel="Empower Her Club" />
          <Text style={st.hello} numberOfLines={1}>
            {hello[0].toUpperCase() + hello.slice(1)}
            {first ? `, ${first}` : ''}
          </Text>
          <Pressable ref={tourTarget('bell')} onPress={() => router.push('/notifications')} style={st.bell} accessibilityRole="button" accessibilityLabel={unread ? `Messages, ${unread} unread` : "Messages"}>
            <BellIcon color={colors.text} size={20} />
            <CountBadge n={unread} style={{ position: 'absolute', top: -4, right: -4 }} />
          </Pressable>
        </View>

        <View style={{ marginTop: 18 }}>
          <LaunchCountdown note={profile?.role === 'admin' ? 'As an admin, you can already book.' : undefined} />
        </View>
        <Label style={{ marginTop: 22, marginBottom: 10, marginHorizontal: 20 }}>Your next class</Label>
        {data == null ? <Loading /> : next ? <Hero key={next.session_id} c={next} now={now} onChange={changed} /> : <NoClass />}
        <ErrorText>{error}</ErrorText>

        <Credits total={profile?.credits ?? 0} lots={lots} now={now} />
        <View style={{ marginHorizontal: 20, marginTop: 16, gap: 12 }}>
          <ReviewCard />
          {empowerMe() ? <WorkoutPrompt /> : null}
          <NotifyHint otherwise={<InstallHint />} />
        </View>

        <Label style={{ marginTop: 20, marginHorizontal: 20 }}>Coming up</Label>
        <View style={{ paddingHorizontal: 20 }}>
          {rest.length ? (
            rest.map((c, i) => (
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
                last={i === rest.length - 1}
              />
            ))
          ) : (
            <View style={{ marginTop: 10 }}>
              <Empty title="Nothing else booked">Your week is wide open.</Empty>
            </View>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// "Strength & Conditioning" → big "Strength", smaller "& Conditioning"
function splitName(name: string): [string, string] {
  const i = name.indexOf(' & ');
  return i < 0 ? [name, ''] : [name.slice(0, i), name.slice(i + 1)];
}

function Hero({ c, now, onChange }: { c: ClassItem; now: number; onChange: () => void }) {
  const start = new Date(c.starts_at);
  const ms = start.getTime() - now;
  const opens = start.getTime() - CHECKIN_OPENS_MIN * 60000;
  const [justChecked, setChecked] = useState(false);
  const checked = justChecked || c.my_checked_in;
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [inCal, setInCal] = useState(false);
  const [a, b] = splitName(c.class_name);

  useEffect(() => {
    if (c.my_booking_id && Platform.OS !== 'web') isInCalendar(c.my_booking_id).then(setInCal).catch(() => {});
  }, [c.my_booking_id]);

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

  async function calendar() {
    if (!c.my_booking_id || inCal) return;
    const r = await addToCalendar({
      bookingId: c.my_booking_id,
      title: `${c.class_name} · Empower Her`,
      start,
      minutes: c.duration_min,
      location: c.venue_address || c.location,
    }).catch(() => 'unavailable' as const);
    if (r === 'added') setInCal(true);
    else if (r === 'denied') setErr('Allow calendar access in your phone settings to add classes.');
  }

  const open = () => router.push({ pathname: '/class/[id]', params: { id: c.session_id } });
  let action: { title: string; onPress: () => void; solid?: boolean } | null;
  if (checked) action = null;
  else if (now >= opens) action = { title: 'Check in', onPress: doCheckIn, solid: true };
  else if (Platform.OS !== 'web') action = { title: inCal ? 'In your calendar' : 'Add to calendar', onPress: calendar };
  else action = { title: 'Details', onPress: open };

  return (
    <Pressable onPress={open} style={st.hero} accessibilityRole="button" accessibilityLabel={`Your next class: ${c.class_name}, ${relativeDay(start)} at ${time(start)}`}>
      <View style={st.fig} pointerEvents="none">
        <ClassFigure name={c.class_name} onPink />
      </View>
      <Text style={[st.big, { fontSize: a.length > 6 ? 38 : 50, lineHeight: a.length > 6 ? 42 : 52 }]} numberOfLines={1} adjustsFontSizeToFit>
        {a}
      </Text>
      {b ? <Text style={st.rest} numberOfLines={1} adjustsFontSizeToFit>{b}</Text> : null}
      <Text style={st.when}>
        {relativeDay(start)} · {time(start)} · {c.duration_min} min
      </Text>
      <Text style={st.with}>
        With {c.trainer_name ?? 'Empower Her'} · {c.location}
      </Text>
      <Text style={st.cdLine}>
        {ms > 0 ? 'Starts in ' : ''}
        <Text style={st.cd}>{ms > 0 ? countdownText(ms) : 'On now'}</Text>
      </Text>
      <View style={st.foot}>
        <Text style={st.footText}>
          {checked ? 'Checked in' : 'Booked'}
          {'\n'}
          <Text style={{ fontFamily: fonts.bodyMedium }}>
            {checked ? `See you at ${time(start)}` : now >= opens ? 'Check-in is open' : `Check-in opens ${time(new Date(opens))}`}
          </Text>
        </Text>
        {action ? (
          <Pressable
            onPress={action.onPress}
            disabled={busy}
            style={({ pressed }) => [st.obtn, action!.solid && { backgroundColor: colors.ink }, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
          >
            <Text style={[st.obtnText, action.solid && { color: colors.hot }]}>{busy ? '…' : action.title}</Text>
          </Pressable>
        ) : null}
      </View>
      {err ? <Text style={st.err}>{err}</Text> : null}
    </Pressable>
  );
}

function NoClass() {
  return (
    <View style={st.hero}>
      <View style={st.fig} pointerEvents="none">
        <ClassFigure name="Strength" onPink />
      </View>
      <Text style={[st.big, { fontSize: 40, lineHeight: 44 }]}>Nothing</Text>
      <Text style={st.rest}>booked yet</Text>
      <Text style={[st.with, { marginTop: 10 }]}>Your next session is just a tap away</Text>
      <View style={[st.foot, { justifyContent: 'flex-end' }]}>
        <Pressable onPress={() => router.navigate('/classes')} style={[st.obtn, { backgroundColor: colors.ink }]} accessibilityRole="button">
          <Text style={[st.obtnText, { color: colors.hot }]}>Browse classes</Text>
        </Pressable>
      </View>
    </View>
  );
}

// credits as plates on a bar: pink ones expire soon
function Credits({ total, lots, now }: { total: number; lots: CreditLot[] | null; now: number }) {
  const plates: { soon: boolean }[] = [];
  const ahead = nextMonthCredits(lots, now);
  (lots ?? []).filter((l) => !(l.usable_from && new Date(l.usable_from).getTime() > now)).forEach((l) => {
    const soon = l.expires_at != null && new Date(l.expires_at).getTime() - now < SOON_DAYS * 86400000;
    for (let i = 0; i < l.remaining; i++) plates.push({ soon });
  });
  while (plates.length < total) plates.push({ soon: false });
  const soonLots = (lots ?? []).filter((l) => l.expires_at && new Date(l.expires_at).getTime() - now < SOON_DAYS * 86400000);
  const soonCount = soonLots.reduce((n, l) => n + l.remaining, 0);
  return (
    <Pressable onPress={() => router.push('/credits')} style={st.credits} accessibilityRole="button" accessibilityLabel={`${total} credits. Credit history`}>
      <View style={st.crRow}>
        <Text>
          <Text style={st.crN}>{total}</Text>
          <Text style={st.crL}> {total === 1 ? 'credit' : 'credits'} loaded</Text>
        </Text>
        {soonCount ? (
          <Text style={st.crExp}>
            {soonCount} expire {dateMedium(new Date(soonLots[0].expires_at!))}
          </Text>
        ) : ahead ? (
          <Text style={st.crExp}>
            +{ahead.n} from {dateMedium(new Date(ahead.from))}
          </Text>
        ) : total === 0 ? (
          <Text style={st.crExp}>Get credits</Text>
        ) : null}
      </View>
      {plates.length ? <Barbell plates={plates} /> : null}
    </Pressable>
  );
}

function countdownText(ms: number) {
  const t = Math.floor(ms / 1000);
  const d = Math.floor(t / 86400), h = Math.floor((t % 86400) / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${p(m)}m ${p(s)}s`;
  return `${m}m ${p(s)}s`;
}

function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return now;
}

const st = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 8 },
  mark: { width: 34, height: 45 },
  hello: { flex: 1, fontFamily: fonts.displayBold, fontSize: 27, lineHeight: 34, color: colors.text, letterSpacing: -0.4 },
  bell: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(244,239,234,0.18)', alignItems: 'center', justifyContent: 'center' },
  hero: { backgroundColor: colors.pink, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 16 },
  fig: { position: 'absolute', right: 10, top: 14 },
  big: { fontFamily: fonts.display, color: colors.ink, textTransform: 'uppercase', letterSpacing: -1, marginRight: 100 },
  rest: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30, color: colors.ink, textTransform: 'uppercase', marginRight: 100 },
  when: { marginTop: 12, fontFamily: fonts.displayBold, fontSize: 17, lineHeight: 22, color: colors.ink, textTransform: 'uppercase' },
  with: { marginTop: 4, fontFamily: fonts.bodyMedium, fontSize: 15, lineHeight: 20, color: colors.ink },
  cdLine: { marginTop: 10, fontFamily: fonts.bodySemi, fontSize: 15, color: colors.ink },
  cd: { fontFamily: fonts.display, fontSize: 24, color: colors.ink, fontVariant: ['tabular-nums'] },
  foot: { marginTop: 12, paddingTop: 12, borderTopWidth: 1.5, borderTopColor: 'rgba(14,13,15,0.35)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  footText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.ink },
  obtn: { height: 44, paddingHorizontal: 16, borderRadius: 22, borderWidth: 1.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  obtnText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink },
  err: { marginTop: 8, fontFamily: fonts.bodySemi, fontSize: 13, color: colors.ink },
  credits: { marginTop: 18, marginHorizontal: 20, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  crRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  crN: { fontFamily: fonts.display, fontSize: 38, color: colors.text },
  crL: { fontFamily: fonts.bodySemi, fontSize: 17, color: colors.text },
  crExp: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.hot },
});
