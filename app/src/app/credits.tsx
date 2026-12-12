import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import { creditReason, friendlyError, myCreditHistory, type LedgerRow } from '../lib/api';
import { dateMedium } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts } from '../theme';

export default function Credits() {
  const { profile } = useSession();
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    myCreditHistory()
      .then(setRows)
      .catch((e) => setErr(friendlyError(e)));
  }, []);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Credits" onClose={() => router.back()} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 18, paddingBottom: 48 }}
        ListHeaderComponent={
          <View style={st.balance}>
            <Text style={st.big}>{profile?.credits ?? 0}</Text>
            <Text style={st.bigLabel}>credits left this month</Text>
            {profile && profile.pending_penalty > 0 ? (
              <Small style={{ color: '#fff', marginTop: 8 }}>
                {profile.pending_penalty} will come off next month for missed classes
              </Small>
            ) : null}
          </View>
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
  balance: { backgroundColor: '#B0186F', borderRadius: 26, padding: 22, marginBottom: 18 },
  big: { fontFamily: fonts.display, fontSize: 56, lineHeight: 60, color: '#fff' },
  bigLabel: { fontFamily: fonts.bodySemi, fontSize: 15, color: 'rgba(255,255,255,0.9)' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  reason: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  delta: { fontFamily: fonts.displayBold, fontSize: 18 },
});
