import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import { friendlyError, myMessages, type Message } from '../lib/api';
import { relativeDay, time } from '../lib/format';
import { colors, fonts } from '../theme';

const KIND_COLOUR: Record<string, string> = {
  confirmation: colors.pink,
  reminder: colors.citrus,
  waitlist: colors.lilac,
  cancelled: colors.red,
  announcement: colors.hot,
  no_show: colors.red,
};

export default function Notifications() {
  const [rows, setRows] = useState<Message[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    try {
      setRows(await myMessages());
      setErr('');
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <ModalHeader title="Messages" onClose={() => router.back()} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ padding: 18, paddingBottom: 48, gap: 10 }}
        refreshControl={
          <RefreshControl
            tintColor={colors.pink}
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
        ListEmptyComponent={
          rows ? <Empty title="No messages yet">Booking confirmations, reminders and studio news show up here.</Empty> : <Loading />
        }
        renderItem={({ item }) => (
          <View style={st.card}>
            <View style={[st.bar, { backgroundColor: item.member_id ? (KIND_COLOUR[item.kind] ?? colors.text3) : colors.hot }]} />
            <View style={{ flex: 1 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
                <Text style={st.title}>{item.title}</Text>
                <Small>
                  {relativeDay(new Date(item.created_at))} {time(new Date(item.created_at))}
                </Small>
              </View>
              <Text style={st.body}>{item.body}</Text>
              {!item.member_id ? <Small style={{ color: colors.hot, marginTop: 6 }}>From the studio</Small> : null}
            </View>
          </View>
        )}
        ListFooterComponent={<ErrorText>{err}</ErrorText>}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  card: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  bar: { width: 4, borderRadius: 2 },
  title: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text, flex: 1 },
  body: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text2, marginTop: 4 },
});
