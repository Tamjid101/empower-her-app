import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BookingTerms } from '../../components/BookingTerms';
import { ClassRow } from '../../components/ClassRow';
import { useLaunch } from '../../components/LaunchCountdown';
import { Button, Empty, ErrorText, H1, Loading, RuleHeading, Small } from '../../components/ui';
import { bookClasses, friendlyError, getSettings, type Settings } from '../../lib/api';
import { useSession } from '../../lib/session';
import { dateLong, dayKey, dayNum, relativeDay, time, weekdayShort } from '../../lib/format';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';

// five weeks ahead, so a whole month's timetable can be seen (and booked) at once
const DAYS = 35;

export default function Classes() {
  const [from, to] = useMemo(() => dayRange(0, DAYS), []);
  const { data, error, refresh, refreshing } = useClasses(from, to);
  const days = useMemo(() => Array.from({ length: DAYS }, (_, i) => new Date(from + i * 86400000 + 12 * 3600000)), [from]);
  const [day, setDay] = useState(dayKey(new Date()));
  const [type, setType] = useState<string>('all');

  // tick, tick, book: pick several classes (across days) and book them together
  const { profile, changed } = useSession();
  const launch = useLaunch();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState<Settings | null>(null);
  const [terms, setTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    title: string;
    lines: { text: string; ok: boolean }[];
  } | null>(null);
  const [pickErr, setPickErr] = useState('');
  useEffect(() => {
    getSettings()
      .then(setRules)
      .catch(() => {});
  }, []);
  const canPick = (c: { starts_at: string; cancelled: boolean; my_status: string | null }) =>
    !c.cancelled && new Date(c.starts_at).getTime() > Date.now() && c.my_status !== 'booked' && c.my_status !== 'waitlist';
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setPicked(next);
  };
  const pickedClasses = (data ?? []).filter((c) => picked.has(c.session_id)).sort((x, y) => Date.parse(x.starts_at) - Date.parse(y.starts_at));
  const needCredits = pickedClasses.filter((c) => c.seats_taken < c.capacity).reduce((n, c) => n + c.credits_cost, 0);
  const credits = profile?.credits ?? 0;
  const bookPicked = async () => {
    setTerms(false);
    setBusy(true);
    setPickErr('');
    try {
      const res = await bookClasses(pickedClasses.map((c) => c.session_id));
      const by = new Map(res.map((r) => [r.session_id, r.result]));
      const lines = pickedClasses.map((c) => {
        const r = by.get(c.session_id) ?? '';
        const when = `${relativeDay(new Date(c.starts_at))} ${time(new Date(c.starts_at))} · ${c.class_name}`;
        if (r === 'booked') return { text: `✓ ${when}`, ok: true };
        if (r === 'waitlist') return { text: `⏳ ${when}: on the waiting list`, ok: true };
        return { text: `✗ ${when}: ${friendlyError(new Error(r))}`, ok: false };
      });
      const n = lines.filter((l) => l.text.startsWith('✓')).length;
      setResult({
        title: n ? `You’re booked into ${n} class${n === 1 ? '' : 'es'} 💪` : 'Nothing booked',
        lines,
      });
      setPicked(new Set());
      setSelecting(false);
      changed();
      refresh();
    } catch (e) {
      setPickErr(friendlyError(e));
    }
    setBusy(false);
  };

  const types = useMemo(() => {
    const m = new Map<string, string>();
    (data ?? []).forEach((c) => m.set(c.class_type_id, c.class_name));
    return [...m.entries()];
  }, [data]);

  const now = Date.now();
  const list = (data ?? []).filter((c) => dayKey(new Date(c.starts_at)) === day && (type === 'all' || c.class_type_id === type));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top']}>
      {/* title, days and class filter stay put; only the classes scroll */}
      <View style={{ backgroundColor: colors.ink }}>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 20,
            marginTop: 8,
            marginBottom: 14,
          }}
        >
          <H1 style={{ fontSize: 34, lineHeight: 40 }}>Classes</H1>
          {!launch.before || profile?.role === 'admin' ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setSelecting(!selecting);
                setPicked(new Set());
                setResult(null);
              }}
              style={[
                st.selectBtn,
                selecting && {
                  backgroundColor: colors.pink,
                  borderColor: colors.pink,
                },
              ]}
            >
              <Text style={[st.selectText, selecting && { color: colors.ink }]}>{selecting ? 'Cancel' : 'Book several'}</Text>
            </Pressable>
          ) : null}
        </View>
        <View style={{ backgroundColor: colors.ink, paddingBottom: 6 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.strip}>
            {days.map((d, i) => {
              const k = dayKey(d);
              const on = k === day;
              const mine = (data ?? []).some((c) => dayKey(new Date(c.starts_at)) === k && (c.my_status === 'booked' || c.my_status === 'waitlist'));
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
                  <Text style={[st.segText, on && { color: colors.text }]} numberOfLines={1}>
                    {name.split(' ')[0]}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>
      <ScrollView
        contentContainerStyle={{
          paddingBottom: selecting || result ? 240 : 40,
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.pink} />}
      >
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
                  onSelect={selecting ? () => toggle(c.session_id) : undefined}
                  selectable={canPick(c)}
                  selected={picked.has(c.session_id)}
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

      {result ? (
        <View style={st.sheet}>
          <Text style={st.sheetTitle}>{result.title}</Text>
          {result.lines.map((l) => (
            <Small key={l.text} style={{ color: l.ok ? colors.text : colors.red }}>
              {l.text}
            </Small>
          ))}
          <Button title="Done" onPress={() => setResult(null)} style={{ marginTop: 6 }} />
        </View>
      ) : selecting ? (
        <View style={st.sheet}>
          {selecting && !picked.size ? <Small>Tick the classes you want (you can pick from different days), then book them all at once.</Small> : null}
          {picked.size ? (
            <>
              <Text style={st.sheetTitle}>
                {picked.size} class{picked.size === 1 ? '' : 'es'} picked · {needCredits} credit{needCredits === 1 ? '' : 's'}
              </Text>
              <Small>
                {needCredits > credits
                  ? `You have ${credits} credit${credits === 1 ? '' : 's'}, so only the first ${credits} will be booked. Pay for others on each class’s page.`
                  : `You have ${credits} credit${credits === 1 ? '' : 's'}.`}
                {pickedClasses.some((c) => c.seats_taken >= c.capacity) ? ' Full classes put you on the waiting list (free).' : ''}
              </Small>
              <ErrorText>{pickErr}</ErrorText>
              <Button title={`Book ${picked.size} class${picked.size === 1 ? '' : 'es'}`} loading={busy} onPress={() => setTerms(true)} />
            </>
          ) : null}
        </View>
      ) : null}
      <BookingTerms kind={terms ? 'credit' : null} rules={rules} onAgree={bookPicked} onClose={() => setTerms(false)} />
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
  dayNum: {
    fontFamily: fonts.displayBold,
    fontSize: 18,
    lineHeight: 22,
    color: colors.text,
  },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: colors.hot },
  seg: {
    flexDirection: 'row',
    marginTop: 14,
    marginHorizontal: 20,
    height: 36,
    padding: 2,
    borderRadius: 10,
    backgroundColor: '#1F1C22',
  },
  segBtn: {
    flex: 1,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segOn: { backgroundColor: colors.dim },
  segText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
  selectBtn: {
    paddingHorizontal: 14,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.pink,
    justifyContent: 'center',
  },
  selectText: { fontFamily: fonts.bodyBold, fontSize: 14, color: colors.hot },
  sheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 12,
    backgroundColor: colors.card2,
    borderRadius: 16,
    padding: 16,
    gap: 8,
    borderWidth: 1,
    borderColor: colors.line,
  },
  sheetTitle: {
    fontFamily: fonts.display,
    fontSize: 18,
    color: colors.text,
    textTransform: 'uppercase',
  },
});
