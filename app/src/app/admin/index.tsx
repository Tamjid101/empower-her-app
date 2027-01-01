import { router, type Href } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice } from '../../components/admin';
import { Chevron, Empty, ErrorText, Loading, RuleHeading, Small } from '../../components/ui';
import { inactiveMembers, type InactiveMember } from '../../lib/admin';
import { friendlyError, myCalendarToken, type ClassItem } from '../../lib/api';
import { subscribeToMyClasses } from '../../lib/calendar';
import { dateMedium, dayKey, relativeDay, time } from '../../lib/format';
import { dayRange, useClasses } from '../../lib/useClasses';
import { colors, fonts } from '../../theme';

const LINKS: { href: Href; title: string; sub: string }[] = [
  { href: '/admin/members', title: 'Members', sub: 'Plans, credits, notes' },
  { href: '/admin/plan', title: 'Plan a month', sub: 'Lay out next month’s classes' },
  { href: '/admin/starting-credits', title: 'Starting credits', sub: 'Launch: credits until each member’s first app payment' },
  { href: '/admin/timetable', title: 'Timetable', sub: 'Closures, one-off classes' },
  { href: '/admin/reports', title: 'Reports', sub: 'Attendance and income' },
  { href: '/admin/announce', title: 'Send a message', sub: 'Push and email' },
  { href: '/admin/settings', title: 'Settings', sub: 'Plans, rules, class types' },
];

export default function AdminHome() {
  const [range, setRange] = useState<'week' | 'past'>('week');
  const [from, to] = useMemo(() => (range === 'week' ? dayRange(0, 7) : dayRange(14, 0)), [range]);
  const { data, error, refresh, refreshing } = useClasses(from, to);
  // members who haven't been in for a while, so Fatima can check in personally
  const [awayDays, setAwayDays] = useState<14 | 21>(14);
  const [away, setAway] = useState<InactiveMember[] | null>(null);
  const [awayErr, setAwayErr] = useState('');
  const [showAllAway, setShowAllAway] = useState(false);
  const [calErr, setCalErr] = useState('');
  useEffect(() => {
    setAway(null);
    inactiveMembers(awayDays)
      .then(setAway)
      .catch((e) => setAwayErr(friendlyError(e)));
  }, [awayDays, refreshing]);

  const groups = useMemo(() => {
    const rows = [...(data ?? [])].sort((x, y) => (range === 'week' ? 1 : -1) * (Date.parse(x.starts_at) - Date.parse(y.starts_at)));
    const map = new Map<string, ClassItem[]>();
    rows.forEach((c) => {
      const k = dayKey(new Date(c.starts_at));
      map.set(k, [...(map.get(k) ?? []), c]);
    });
    return [...map.values()];
  }, [data, range]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Studio" />
      <ScrollView contentContainerStyle={a.page} refreshControl={<RefreshControl tintColor={colors.pink} refreshing={refreshing} onRefresh={refresh} />}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          {LINKS.map((l) => (
            <Pressable key={l.title} accessibilityRole="button" onPress={() => router.push(l.href)} style={({ pressed }) => [a.stat, { minHeight: 76 }, pressed && { backgroundColor: colors.card2 }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text, textTransform: 'uppercase' }}>{l.title}</Text>
                <Chevron color={colors.pink} />
              </View>
              <Small style={{ marginTop: 2 }}>{l.sub}</Small>
            </Pressable>
          ))}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              myCalendarToken()
                .then((t) => subscribeToMyClasses(t, true))
                .catch((e) => setCalErr(friendlyError(e)))
            }
            style={({ pressed }) => [a.stat, { minHeight: 76 }, pressed && { backgroundColor: colors.card2 }]}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text, textTransform: 'uppercase' }}>Phone calendar</Text>
              <Chevron color={colors.pink} />
            </View>
            <Small style={{ marginTop: 2 }}>Every class, with who’s booked</Small>
          </Pressable>
        </View>
        <ErrorText>{calErr}</ErrorText>

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12 }}>
          <Text style={[a.section, { marginTop: 0, marginBottom: 0 }]}>Not been in</Text>
          <Choice
            value={awayDays}
            onChange={setAwayDays}
            options={[
              { value: 14, label: '14+ days' },
              { value: 21, label: '21+ days' },
            ]}
          />
        </View>
        <ErrorText>{awayErr}</ErrorText>
        {!away ? (
          <Loading />
        ) : away.length === 0 ? (
          <Small style={{ marginBottom: 6 }}>Everyone has been in within {awayDays} days, or has a class booked. 🎉</Small>
        ) : (
          <View style={a.list}>
            {(showAllAway ? away : away.slice(0, 6)).map((m) => {
              const days = Math.floor((Date.now() - new Date(m.last_seen).getTime()) / 86400000);
              return (
                <Pressable key={m.id} accessibilityRole="button" onPress={() => router.push(`/admin/member/${m.id}`)} style={({ pressed }) => [a.row, pressed && { backgroundColor: colors.card2 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={a.rowTitle}>{m.full_name || m.email}</Text>
                    <Small>
                      Last class {dateMedium(new Date(m.last_seen))} · {m.tier ?? (m.credits ? `${m.credits} credits` : 'no plan')}
                      {m.phone ? ` · ${m.phone}` : ''}
                    </Small>
                  </View>
                  <Text style={{ fontFamily: fonts.display, fontSize: 15, color: days >= 21 ? colors.hot : colors.text2 }}>{days}d</Text>
                </Pressable>
              );
            })}
            {away.length > 6 && !showAllAway ? (
              <Pressable accessibilityRole="button" onPress={() => setShowAllAway(true)} style={a.row}>
                <Text style={[a.rowTitle, { color: colors.hot }]}>Show all {away.length}</Text>
              </Pressable>
            ) : null}
          </View>
        )}

        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 26, marginBottom: 12 }}>
          <Text style={[a.section, { marginTop: 0, marginBottom: 0 }]}>Classes</Text>
          <Choice
            value={range}
            onChange={setRange}
            options={[
              { value: 'week', label: 'Next 7 days' },
              { value: 'past', label: 'Last 2 weeks' },
            ]}
          />
        </View>
        <ErrorText>{error}</ErrorText>
        {!data ? (
          <Loading />
        ) : groups.length === 0 ? (
          <Empty title="No classes">Add weekly classes in the timetable.</Empty>
        ) : (
          groups.map((g) => (
            <View key={g[0].session_id} style={{ marginBottom: 16 }}>
              <RuleHeading style={{ marginTop: 0, marginBottom: 10 }}>{relativeDay(new Date(g[0].starts_at))}</RuleHeading>
              <View style={a.list}>
                {g.map((c) => (
                  <Pressable key={c.session_id} accessibilityRole="button" onPress={() => router.push(`/admin/class/${c.session_id}`)} style={({ pressed }) => [a.row, pressed && { backgroundColor: colors.card2 }]}>
                    <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: c.cancelled ? colors.text3 : c.colour }} />
                    <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text, width: 58 }}>{time(new Date(c.starts_at))}</Text>
                    <View style={{ flex: 1 }}>
                      <Text style={[a.rowTitle, c.cancelled && { textDecorationLine: 'line-through', color: colors.text3 }]}>{c.class_name}</Text>
                      <Small>{c.trainer_name ?? 'No coach set'}</Small>
                    </View>
                    <Text style={{ fontFamily: fonts.display, fontSize: 15, color: c.seats_taken >= c.capacity ? colors.hot : colors.text2 }}>
                      {c.cancelled ? 'Cancelled' : `${c.seats_taken}/${c.capacity}${c.waitlist_count ? ` +${c.waitlist_count}` : ''}`}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ))
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
