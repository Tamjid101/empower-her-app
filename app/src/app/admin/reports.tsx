import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice, Stat } from '../../components/admin';
import { Chevron, ErrorText, Loading, Small } from '../../components/ui';
import { classOccupancy, getReport, recentPayments, type Occupancy, type Payment, type Report } from '../../lib/admin';
import { friendlyError, getTiers, type Tier } from '../../lib/api';
import { dateMedium, pounds, poundsWhole } from '../../lib/format';
import { colors, fonts } from '../../theme';

type Period = 'month' | 'last' | '90';

function range(p: Period): [Date, Date] {
  const now = new Date();
  if (p === 'month') return [new Date(now.getFullYear(), now.getMonth(), 1), now];
  if (p === 'last') return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
  return [new Date(now.getTime() - 90 * 86400000), now];
}

export default function Reports() {
  const [period, setPeriod] = useState<Period>('month');
  const [r, setR] = useState<Report | null>(null);
  const [pay, setPay] = useState<Payment[]>([]);
  const [occ, setOcc] = useState<Occupancy[]>([]);
  const [plans, setPlans] = useState<Tier[]>([]);
  useEffect(() => {
    getTiers().then((t) => setPlans(t.filter((x) => x.active))).catch(() => {});
  }, []);
  const [err, setErr] = useState('');
  const [from, to] = useMemo(() => range(period), [period]);

  useEffect(() => {
    setR(null);
    classOccupancy(from, to).then(setOcc).catch(() => setOcc([]));
    Promise.all([getReport(from, to), recentPayments()])
      .then(([rep, p]) => {
        setR(rep);
        setPay(p);
      })
      .catch((e) => setErr(friendlyError(e)));
  }, [from, to]);

  const maxPop = Math.max(1, ...(r?.popular_classes ?? []).map((x) => x.booked));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Reports" />
      <ScrollView contentContainerStyle={a.page}>
        <Choice
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'month', label: 'This month' },
            { value: 'last', label: 'Last month' },
            { value: '90', label: 'Last 90 days' },
          ]}
        />
        <ErrorText>{err}</ErrorText>
        {!r ? (
          <Loading />
        ) : (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
              <Stat n={poundsWhole(r.revenue_pence)} label="income" tone={colors.hot} />
              <Stat n={r.active_members} label="active members" />
              <Stat n={r.classes_run} label="classes run" />
              <Stat n={r.fill_rate == null ? '–' : `${r.fill_rate}%`} label="spaces filled" />
              <Stat n={r.bookings} label="bookings" />
              <Stat n={r.attended} label="attended" tone={colors.green} />
              <Stat n={r.no_shows} label="no-shows" tone={r.no_shows ? colors.red : undefined} />
              <Stat n={r.late_cancels} label="late cancels" tone={r.late_cancels ? colors.citrus : undefined} />
            </View>

            <Text style={a.section}>Members by plan</Text>
            <View style={a.list}>
              {/* every plan, even at 0; tap one to see who's on it */}
              {plans.map((t) => (
                <Pressable
                  key={t.id}
                  accessibilityRole="button"
                  onPress={() => router.push(`/admin/members?tier=${t.id}&status=active`)}
                  style={({ pressed }) => [a.row, pressed && { backgroundColor: colors.card2 }]}
                >
                  <Text style={[a.rowTitle, { flex: 1 }]}>{t.name}</Text>
                  <Text style={[a.rowTitle, { marginRight: 8 }]}>{r.members_by_tier?.[t.name] ?? 0}</Text>
                  <Chevron color={colors.text2} />
                </Pressable>
              ))}
            </View>
            <Small style={{ marginTop: 6 }}>Active members on each plan. Tap a plan to see who’s on it.</Small>

            <Text style={a.section}>Bookings by class type</Text>
            <View style={[a.list, { padding: 16, gap: 14 }]}>
              {r.popular_classes.length === 0 ? <Small>No bookings in this period</Small> : null}
              {r.popular_classes.map((c) => (
                <View key={c.name} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={a.rowTitle}>{c.name}</Text>
                    <Small>
                      {c.booked} booked · {c.classes} classes
                    </Small>
                  </View>
                  <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.card2 }}>
                    <View style={{ height: 10, borderRadius: 5, width: `${(c.booked / maxPop) * 100}%`, backgroundColor: colors.pink }} />
                  </View>
                </View>
              ))}
            </View>

            {/* every regular class (type, day and time), by how full it was: best and worst three */}
            <Text style={a.section}>Most popular classes</Text>
            <OccupancyList rows={occ.slice(0, 3)} empty="No classes in this period" />
            <Text style={a.section}>Least popular classes</Text>
            <OccupancyList rows={occ.slice(Math.max(3, occ.length - 3)).reverse()} empty={occ.length ? 'Not enough different classes to compare yet' : 'No classes in this period'} />

            <Text style={a.section}>Latest payments</Text>
            <View style={a.list}>
              {pay.length === 0 ? (
                <View style={a.row}>
                  <Small>No payments yet</Small>
                </View>
              ) : (
                pay.map((p) => (
                  <View key={p.id} style={a.row}>
                    <View style={{ flex: 1 }}>
                      <Text style={a.rowTitle}>{p.member?.full_name ?? 'Former member'}</Text>
                      <Small>
                        {dateMedium(new Date(p.paid_at))} · {p.provider === 'stripe' ? 'Card' : 'Direct Debit'}
                      </Small>
                    </View>
                    <Text style={{ fontFamily: fonts.displayBold, color: colors.text, fontSize: 16 }}>{pounds(p.amount_pence)}</Text>
                  </View>
                ))
              )}
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function OccupancyList({ rows, empty }: { rows: Occupancy[]; empty: string }) {
  return (
    <View style={[a.list, { padding: 16, gap: 14 }]}>
      {rows.length === 0 ? <Small>{empty}</Small> : null}
      {rows.map((o) => (
        <View key={o.class_name + o.day + o.at} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10 }}>
            <Text style={[a.rowTitle, { flex: 1 }]}>
              {o.day} {o.at} · {o.class_name}
            </Text>
            <Text style={{ fontFamily: fonts.display, fontSize: 15, color: colors.text }}>{o.fill_pct ?? 0}%</Text>
          </View>
          <View style={{ height: 10, borderRadius: 5, backgroundColor: colors.card2 }}>
            <View style={{ height: 10, borderRadius: 5, width: `${Math.min(100, o.fill_pct ?? 0)}%`, backgroundColor: colors.pink }} />
          </View>
          <Small>
            {o.avg_booked} of {o.avg_capacity} spaces booked on average · {o.classes} class{o.classes === 1 ? '' : 'es'}
          </Small>
        </View>
      ))}
    </View>
  );
}
