import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice } from '../../components/admin';
import { Empty, ErrorText, Loading, Small } from '../../components/ui';
import { listMembers } from '../../lib/admin';
import { friendlyError, getTiers, type Profile, type Tier } from '../../lib/api';
import { colors, fonts } from '../../theme';

type Filter = 'all' | 'active' | 'past_due' | 'none';

export default function Members() {
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [err, setErr] = useState('');

  useFocusEffect(
    useCallback(() => {
      Promise.all([listMembers(), getTiers()])
        .then(([m, t]) => {
          setRows(m);
          setTiers(t);
        })
        .catch((e) => setErr(friendlyError(e)));
    }, []),
  );

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (m) =>
        (filter === 'all' || m.membership_status === filter || (filter === 'none' && m.membership_status === 'cancelled')) &&
        (!s || m.full_name.toLowerCase().includes(s) || (m.email ?? '').toLowerCase().includes(s) || (m.phone ?? '').includes(s)),
    );
  }, [rows, q, filter]);

  const tierName = (id: string | null) => tiers.find((t) => t.id === id)?.name ?? 'No plan';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Members" right={<Small>{rows ? `${rows.length} total` : ''}</Small>} />
      <FlatList
        data={shown}
        keyExtractor={(m) => m.id}
        contentContainerStyle={a.page}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 14 }}>
            <TextInput value={q} onChangeText={setQ} placeholder="Search name, email or phone" placeholderTextColor={colors.text3} style={a.input} autoCapitalize="none" />
            <Choice
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: 'All' },
                { value: 'active', label: 'Active' },
                { value: 'past_due', label: 'Payment due' },
                { value: 'none', label: 'No plan' },
              ]}
            />
            <ErrorText>{err}</ErrorText>
          </View>
        }
        ListEmptyComponent={rows ? <Empty title="No members found" /> : <Loading />}
        renderItem={({ item: m }) => (
          <Pressable onPress={() => router.push(`/admin/member/${m.id}`)} style={[a.row, { backgroundColor: colors.card, borderRadius: 18, marginBottom: 8, borderBottomWidth: 0 }]}>
            <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: colors.plum, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontFamily: fonts.displayBold, color: colors.hot }}>{(m.full_name || m.email || '?').slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={a.rowTitle}>
                {m.full_name || m.email}
                {m.role === 'admin' ? <Text style={{ color: colors.hot }}>  · admin</Text> : null}
              </Text>
              <Small>
                {tierName(m.tier_id)}
                {m.membership_status === 'past_due' ? ' · payment due' : m.membership_status === 'cancelled' ? ' · cancelled' : ''}
                {m.pending_penalty ? ` · ${m.pending_penalty} missed` : ''}
              </Small>
            </View>
            <Text style={{ fontFamily: fonts.displayBold, fontSize: 18, color: m.membership_status === 'past_due' ? colors.red : colors.text }}>{m.credits}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}
