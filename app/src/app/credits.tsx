import { goBack } from '../lib/nav';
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
  myLatestMembershipGrant,
  creditBreakdown,
  strikeOutcome,
  type CreditLot,
  type LedgerRow,
  type Settings,
  type Strike,
} from '../lib/api';
import { dateMedium, londonMonth } from '../lib/format';
import { studioTerms } from '../lib/terms';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

export default function Credits() {
  const { profile } = useSession();
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [lots, setLots] = useState<CreditLot[]>([]);
  const [strikes, setStrikes] = useState<Strike[]>([]);
  const [rules, setRules] = useState<Settings | null>(null);
  const [latestGrant, setLatestGrant] = useState<{ granted_at: string; usable_from: string | null } | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    Promise.all([myCreditHistory(), myCreditLots(), myLatestMembershipGrant()])
      .then(([r, l, g]) => {
        setRows(r);
        setLots(l);
        setLatestGrant(g);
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

  // her whole record, newest first; and whether she has used her strike this calendar month
  const month = londonMonth();
  const strikeUsed = strikes.some((x) => x.kind === 'late_cancel' && !x.removed_at && londonMonth(x.created_at) === month);
  const groups = creditBreakdown(lots, latestGrant);

  const now = Date.now();
  const plates = lots.flatMap((l) =>
    Array.from({ length: l.remaining }, () => ({ soon: l.expires_at != null && new Date(l.expires_at).getTime() - now < SOON_DAYS * 86400000 })),
  );
  const total = profile?.credits ?? 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Credits" onClose={() => goBack()} />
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
              {groups.length ? (
                <View style={st.breakdown}>
                  {groups.map((g) => (
                    <View key={g.label + g.expires} style={st.groupRow}>
                      <Text style={st.groupN}>{g.n}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={st.groupLabel}>{g.label}</Text>
                        <Text style={st.expLine}>{g.expires ? `Use by ${dateMedium(new Date(g.expires))}` : 'On hold while your membership is paused'}</Text>
                      </View>
                    </View>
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
                <Note title={`${profile.pending_penalty} credit${profile.pending_penalty === 1 ? '' : 's'} will come off next month`}>For late cancellations this month, after your strike.</Note>
              </View>
            ) : null}

            {rules ? (
              <>
                <RuleHeading>Late cancellations and missed classes</RuleHeading>
                <View style={{ marginTop: 10, gap: 6 }}>
                  <Small style={{ color: colors.text, marginBottom: 4 }}>
                    {strikeUsed ? 'You’ve used your strike for this month.' : 'No strike used this month.'}
                  </Small>
                  {strikes.length === 0 ? <Small>None so far.</Small> : null}
                  {strikes.map((x) => (
                    <View key={x.id} style={st.strike}>
                      <Text style={st.reason}>
                        {x.kind === 'late_cancel' ? 'Late cancellation: ' : 'Missed: '}
                        {x.class_name}
                        {x.class_at ? `, ${dateMedium(new Date(x.class_at))}` : ''}
                      </Text>
                      <Small style={!x.removed_at && !x.credit_returned ? { color: colors.red } : undefined}>{strikeOutcome(x)}</Small>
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
  breakdown: { marginTop: 14, paddingTop: 12, borderTopWidth: 1.5, borderTopColor: 'rgba(14,13,15,0.35)', gap: 10 },
  groupRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  groupN: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.ink, minWidth: 36, textAlign: 'center' },
  groupLabel: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink },
  expLine: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.ink, opacity: 0.8 },
  strike: { paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.line },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  reason: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  delta: { fontFamily: fonts.display, fontSize: 20, color: colors.text },
});
