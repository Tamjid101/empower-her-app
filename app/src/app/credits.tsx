import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import {
  creditReason,
  friendlyError,
  getSettings,
  getStrikes,
  myCreditHistory,
  myCreditLots,
  noShowRule,
  strikeCounts,
  type CreditLot,
  type LedgerRow,
  type Settings,
  type Strike,
} from '../lib/api';
import { dateMedium } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

export default function Credits() {
  const { profile } = useSession();
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [lots, setLots] = useState<CreditLot[]>([]);
  const [strikes, setStrikes] = useState<Strike[]>([]);
  const [rules, setRules] = useState<Settings | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([myCreditHistory(), myCreditLots()])
      .then(([r, l]) => {
        setRows(r);
        setLots(l);
      })
      .catch((e) => setErr(friendlyError(e)));
    if (profile)
      getStrikes(profile.id)
        .then(setStrikes)
        .catch(() => {});
    getSettings()
      .then(setRules)
      .catch(() => {});
  }, [profile?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const live = rules ? strikes.filter((x) => strikeCounts(x, rules.strike_expiry_months)) : [];

  // group by expiry day: "2 expire Sat 14 Feb"
  const expiring = lots.reduce<{ day: string; n: number }[]>((acc, l) => {
    const day = l.expires_at ? dateMedium(new Date(l.expires_at)) : 'paused';
    const last = acc[acc.length - 1];
    if (last?.day === day) last.n += l.remaining;
    else acc.push({ day, n: l.remaining });
    return acc;
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Credits" onClose={() => router.back()} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 18, paddingBottom: 48 }}
        ListHeaderComponent={
          <>
            <View style={st.balance}>
              <Text style={st.big}>{profile?.credits ?? 0}</Text>
              <Text style={st.bigLabel}>credits to use</Text>
              {expiring.map((e) => (
                <Small key={e.day} style={{ color: 'rgba(255,255,255,0.9)', marginTop: 4 }}>
                  {e.day === 'paused' ? `${e.n} on hold while your membership is paused` : `${e.n} expire${e.n === 1 ? 's' : ''} ${e.day}`}
                </Small>
              ))}
              {profile && profile.pending_penalty > 0 ? (
                <Small style={{ color: '#fff', marginTop: 8 }}>{profile.pending_penalty} will come off next month for missed classes</Small>
              ) : null}
            </View>
            {rules && (live.length > 0 || rules.noshow_credit_penalty > 0) ? (
              <View style={st.strikes}>
                <Text style={st.reason}>
                  {live.length === 0 ? 'No strikes' : `${live.length} strike${live.length === 1 ? '' : 's'} for missed classes`}
                </Text>
                {live.map((x) => (
                  <Small key={x.id}>
                    {x.class_name}
                    {x.class_at ? `, ${dateMedium(new Date(x.class_at))}` : ''} ·{' '}
                    {x.penalty === 0
                      ? 'warning'
                      : x.waived
                        ? 'penalty cancelled'
                        : `${x.penalty} credit${x.penalty === 1 ? '' : 's'} ${x.penalty_applied ? 'taken' : 'off next month'}`}
                  </Small>
                ))}
                <Small style={{ color: colors.text3, marginTop: 4 }}>{noShowRule(rules)}</Small>
              </View>
            ) : null}
          </>
        }
        ListEmptyComponent={rows ? <Empty title="No credit history yet" /> : <Loading />}
        renderItem={({ item }) => (
          <View style={st.row}>
            <View style={{ flex: 1 }}>
              <Text style={st.reason}>{creditReason(item.reason)}</Text>
              <Small>{dateMedium(new Date(item.created_at))}</Small>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[st.delta, { color: item.delta > 0 ? colors.green : colors.text }]}>
                {item.delta > 0 ? `+${item.delta}` : item.delta}
              </Text>
              <Small>{item.balance} left</Small>
            </View>
          </View>
        )}
        ListFooterComponent={<ErrorText>{err}</ErrorText>}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  balance: {
    backgroundColor: '#B0186F',
    borderRadius: 26,
    padding: 22,
    marginBottom: 18,
  },
  big: {
    fontFamily: fonts.display,
    fontSize: 56,
    lineHeight: 60,
    color: '#fff',
  },
  bigLabel: {
    fontFamily: fonts.bodySemi,
    fontSize: 15,
    color: 'rgba(255,255,255,0.9)',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  reason: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  delta: { fontFamily: fonts.displayBold, fontSize: 18 },
  strikes: {
    backgroundColor: colors.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    gap: 4,
    marginBottom: 18,
  },
});
