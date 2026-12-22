import { goBack } from '../lib/nav';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Empty, ErrorText, Loading, ModalHeader, Small } from '../components/ui';
import { friendlyError, markMessagesSeen, myMessages, type Message } from '../lib/api';
import { useSession } from '../lib/session';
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

const KIND_LABEL: Record<string, string> = {
  confirmation: 'Booking',
  reminder: 'Reminder',
  waitlist: 'Waiting list',
  cancelled: 'Cancelled',
  announcement: 'Studio news',
  no_show: 'Missed class',
};

export default function Notifications() {
  const [rows, setRows] = useState<Message[] | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState('');
  // messages newer than her last visit get a "New" label; opening this screen marks them all seen
  const { profile, refreshProfile, refreshUnread } = useSession();
  const [seenBefore] = useState(() => profile?.messages_seen_at ?? null);
  useEffect(() => {
    markMessagesSeen().then(() => {
      refreshUnread();
      refreshProfile();
    }, () => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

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
      <ModalHeader title="Messages" onClose={() => goBack()} />
      <FlatList
        data={rows ?? []}
        keyExtractor={(r) => String(r.id)}
        contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 8, paddingBottom: 48 }}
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
          <View style={[st.item, !item.member_id && st.studio]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 }}>
              <View style={[st.dot, { backgroundColor: item.member_id ? (KIND_COLOUR[item.kind] ?? colors.text3) : colors.hot }]} />
              <Text style={[st.kind, !item.member_id && { color: colors.hot }]}>{item.member_id ? (KIND_LABEL[item.kind] ?? 'Message') : 'From the studio'}</Text>
              {seenBefore && item.created_at > seenBefore ? <Text style={st.newTag}>NEW</Text> : null}
              <Small style={{ marginLeft: 'auto' }}>
                {relativeDay(new Date(item.created_at))} {time(new Date(item.created_at))}
              </Small>
            </View>
            <Text style={st.title}>{item.title}</Text>
            <Text style={st.body}>{item.body}</Text>
          </View>
        )}
        ListFooterComponent={<ErrorText>{err}</ErrorText>}
      />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  newTag: { fontFamily: fonts.bodyBold, fontSize: 10, letterSpacing: 0.8, color: colors.ink, backgroundColor: colors.pink, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  item: { paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  studio: { marginHorizontal: -20, paddingHorizontal: 20, backgroundColor: colors.pinkSoft, borderBottomColor: 'rgba(228,31,144,0.35)' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  kind: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.text2 },
  title: { fontFamily: fonts.bodyBold, fontSize: 16, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: colors.text2, marginTop: 2 },
});
