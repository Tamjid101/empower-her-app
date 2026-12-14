import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice, Stat } from '../../components/admin';
import { ErrorText, Loading, Small } from '../../components/ui';
import { getReport, recentPayments, type Payment, type Report } from '../../lib/admin';
import { friendlyError } from '../../lib/api';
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
  const [err, setErr] = useState('');
  const [from, to] = useMemo(() => range(period), [period]);

  useEffect(() => {
    setR(null);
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
              {Object.entries(r.members_by_tier).length === 0 ? (
                <View style={a.row}>
                  <Small>No active members yet</Small>
                </View>
              ) : (
                Object.entries(r.members_by_tier).map(([name, n]) => (
                  <View key={name} style={a.row}>
                    <Text style={[a.rowTitle, { flex: 1 }]}>{name}</Text>
                    <Text style={a.rowTitle}>{n}</Text>
                  </View>
                ))
              )}
            </View>

            <Text style={a.section}>Most popular classes</Text>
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

            <Text style={a.section}>Busiest times</Text>
            <View style={a.list}>
              {r.busiest_times.length === 0 ? (
                <View style={a.row}>
                  <Small>No classes in this period</Small>
                </View>
              ) : (
                r.busiest_times.map((b) => (
                  <View key={b.day + b.time} style={a.row}>
                    <Text style={[a.rowTitle, { flex: 1 }]}>
                      {b.day} {b.time}
                    </Text>
                    <Small>{b.avg_booked} per class on average</Small>
                  </View>
                ))
              )}
            </View>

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
