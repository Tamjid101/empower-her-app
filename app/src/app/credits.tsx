import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Barbell, Empty, ErrorText, Loading, ModalHeader, Note, RuleHeading, Small } from '../components/ui';
import {
  creditReason,
  friendlyError,
  getSettings,
  getStrikes,
  myCreditHistory,
  myCreditLots,
  strikeCounts,
  type CreditLot,
  type LedgerRow,
  type Settings,
  type Strike,
} from '../lib/api';
import { dateMedium } from '../lib/format';
import { studioTerms } from '../lib/terms';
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

  const now = Date.now();
  const plates = lots.flatMap((l) =>
    Array.from({ length: l.remaining }, () => ({ soon: l.expires_at != null && new Date(l.expires_at).getTime() - now < SOON_DAYS * 86400000 })),
  );
  const total = profile?.credits ?? 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Credits" onClose={() => router.back()} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }}
        ListHeaderComponent={
          <>
            <View style={st.balance}>
              <Text style={st.big} accessibilityLabel={`${total} credits to use`}>
                {total}
              </Text>
              <Text style={st.bigLabel}>{total === 1 ? 'credit' : 'credits'} to use</Text>
              {expiring.length ? (
                <View style={st.expiry}>
                  {expiring.map((e) => (
                    <Text key={e.day} style={st.expLine}>
                      {e.day === 'paused' ? `${e.n} on hold while your membership is paused` : `${e.n} expire${e.n === 1 ? 's' : ''} ${e.day}`}
                    </Text>
                  ))}
                </View>
              ) : null}
            </View>
            {plates.length ? (
              <View style={{ marginTop: 14 }}>
                <Barbell plates={plates} />
                <Small style={{ marginTop: 4 }}>Pink plates expire within {SOON_DAYS} days. The oldest are used first.</Small>
              </View>
            ) : null}

            {profile && profile.pending_penalty > 0 ? (
              <View style={{ marginTop: 16 }}>
                <Note title={`${profile.pending_penalty} credit${profile.pending_penalty === 1 ? '' : 's'} will come off next month`}>For late cancellations this month, after your warning.</Note>
              </View>
            ) : null}

            {rules ? (
              <>
                <RuleHeading>{live.length === 0 ? 'No late cancellations' : `${live.length} late cancellation${live.length === 1 ? '' : 's'} or missed class${live.length === 1 ? '' : 'es'}`}</RuleHeading>
                <View style={{ marginTop: 10, gap: 6 }}>
                  {live.map((x) => (
                    <View key={x.id} style={st.strike}>
                      <Text style={st.reason}>
                        {x.kind === 'late_cancel' ? 'Late cancellation: ' : 'Missed: '}
                        {x.class_name}
                        {x.class_at ? `, ${dateMedium(new Date(x.class_at))}` : ''}
                      </Text>
                      <Small>
                        {x.penalty === 0
                          ? x.kind === 'late_cancel'
                            ? 'Warning, nothing extra taken'
                            : 'Class credit used, nothing extra taken'
                          : x.waived
                            ? 'Excused by the studio'
                            : `${x.penalty} credit${x.penalty === 1 ? '' : 's'} ${x.penalty_applied ? 'taken' : 'off next month'}`}
                      </Small>
                    </View>
                  ))}
                  <Small>{studioTerms(rules).late(true)}</Small>
                  <Small>{studioTerms(rules).noShow(true)}</Small>
                </View>
              </>
            ) : null}

            <RuleHeading style={{ marginBottom: 4 }}>History</RuleHeading>
          </>
        }
        ListEmptyComponent={rows ? <View style={{ marginTop: 12 }}><Empty title="Nothing yet">Credits you get and use will be listed here.</Empty></View> : <Loading />}
        renderItem={({ item, index }) => (
          <View style={[st.row, index === (rows?.length ?? 0) - 1 && { borderBottomWidth: 0 }]}>
            <View style={{ flex: 1 }}>
              <Text style={st.reason}>{creditReason(item.reason)}</Text>
              <Small>{dateMedium(new Date(item.created_at))}</Small>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={[st.delta, item.delta > 0 && { color: colors.hot }]}>{item.delta > 0 ? `+${item.delta}` : `−${Math.abs(item.delta)}`}</Text>
              <Small>{item.balance} left</Small>
            </View>
          </View>
        )}
        ListFooterComponent={<ErrorText>{err}</ErrorText>}
      />
    </SafeAreaView>
  );
}

const SOON_DAYS = 14; // matches Home: credits expiring within two weeks show as pink plates

const st = StyleSheet.create({
  balance: { marginHorizontal: -20, marginTop: 8, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 18, backgroundColor: colors.pink },
  big: { fontFamily: fonts.display, fontSize: 84, lineHeight: 88, color: colors.ink },
  bigLabel: { fontFamily: fonts.bodyBold, fontSize: 17, color: colors.ink, marginTop: -4 },
  expiry: { marginTop: 14, paddingTop: 10, borderTopWidth: 1.5, borderTopColor: 'rgba(14,13,15,0.35)', gap: 2 },
  expLine: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.ink },
  strike: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  reason: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  delta: { fontFamily: fonts.display, fontSize: 20, color: colors.text },
});
