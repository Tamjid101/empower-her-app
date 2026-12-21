import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { FlatList, Pressable, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice } from '../../components/admin';
import { Button, Card, Empty, ErrorText, Loading, Small } from '../../components/ui';
import { linkDirectDebits, listMembers } from '../../lib/admin';
import { pounds } from '../../lib/format';
import { friendlyError, getTiers, type Profile, type Tier } from '../../lib/api';
import { colors, fonts, radius } from '../../theme';

type Filter = 'all' | 'active' | 'past_due' | 'paused' | 'none';

export default function Members() {
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [q, setQ] = useState('');
  // opened from Reports → a plan: just the active members on that plan
  const params = useLocalSearchParams<{ tier?: string; status?: Filter }>();
  const [filter, setFilter] = useState<Filter>(params.status ?? 'all');
  const [tierOnly, setTierOnly] = useState<string | null>(params.tier ?? null);
  const [err, setErr] = useState('');
  const [linking, setLinking] = useState(false);
  const [linkResult, setLinkResult] = useState<Awaited<ReturnType<typeof linkDirectDebits>> | null>(null);

  async function link() {
    setErr('');
    setLinking(true);
    try {
      setLinkResult(await linkDirectDebits());
      setRows(await listMembers());
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setLinking(false);
    }
  }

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
        (!tierOnly || m.tier_id === tierOnly) &&
        (!s || m.full_name.toLowerCase().includes(s) || (m.email ?? '').toLowerCase().includes(s) || (m.phone ?? '').includes(s)),
    );
  }, [rows, q, filter, tierOnly]);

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
                { value: 'paused', label: 'Paused' },
                { value: 'none', label: 'No plan' },
              ]}
            />
            {/* see who's on each plan */}
            <Choice
              value={tierOnly}
              onChange={setTierOnly}
              options={[{ value: null, label: 'All plans' }, ...tiers.filter((t) => t.active).map((t) => ({ value: t.id, label: t.name }))]}
            />
            <Button kind="ghost" title="Link Direct Debits" loading={linking} onPress={link} />
            {linkResult ? (
              <Card style={{ gap: 6 }}>
                <Text style={a.rowTitle}>
                  {linkResult.linked.length} Direct Debit{linkResult.linked.length === 1 ? '' : 's'} linked
                </Text>
                {linkResult.linked.length ? <Small>{linkResult.linked.join(', ')}</Small> : null}
                {linkResult.unmatched.length ? (
                  <>
                    <Small style={{ color: colors.red, marginTop: 6 }}>
                      Not matched ({linkResult.unmatched.length}): ask these members to sign up in the app with the email they use for GoCardless, then link again.
                    </Small>
                    <Small>{linkResult.unmatched.map((u) => `${u.name} (${pounds(u.amount_pence)})`).join(', ')}</Small>
                  </>
                ) : null}
              </Card>
            ) : (
              <Small>Matches the Direct Debits members already pay in GoCardless to their app accounts by email, so nobody signs up twice.</Small>
            )}
            <ErrorText>{err}</ErrorText>
          </View>
        }
        ListEmptyComponent={rows ? <Empty title="No members found" /> : <Loading />}
        renderItem={({ item: m }) => (
          <Pressable onPress={() => router.push(`/admin/member/${m.id}`)} style={({ pressed }) => [a.row, { backgroundColor: pressed ? colors.card2 : colors.card, borderRadius: radius.card, marginBottom: 8, borderBottomWidth: 0 }]}>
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
                {({ past_due: ' · payment due', cancelled: ' · cancelled', paused: ' · paused' } as Record<string, string>)[m.membership_status] ?? ''}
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
