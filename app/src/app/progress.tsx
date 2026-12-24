// Empower Me: her personal bests, a graph per exercise, recent workouts, and whether her coach can see them.
import { Redirect, router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AddRecord } from '../components/AddRecord';
import { CloseIcon, LockIcon, PlusIcon, TrophyIcon } from '../components/icons';
import { ExerciseBests, summarise } from '../components/Progress';
import { Chevron, Empty, ErrorText, Loading, ModalHeader, RuleHeading, Small } from '../components/ui';
import { deleteOwnRecord, formatMeasure, friendlyError, progressHistory, setShareProgress, type HistoryRow } from '../lib/api';
import { dateMedium, dayKey, dayMonth } from '../lib/format';
import { useSession } from '../lib/session';
import { colors, fonts, radius } from '../theme';
import { empowerMe } from '../lib/features';

const close = () => (router.canGoBack() ? router.back() : router.replace('/profile'));

export default function Progress() {
  if (!empowerMe()) return <Redirect href={'/'} />;
  return <ProgressScreen />;
}

function ProgressScreen() {
  const { profile, changed } = useSession();
  const [rows, setRows] = useState<HistoryRow[] | null>(null);
  const [err, setErr] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [share, setShare] = useState(!!profile?.share_progress);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setRows(await progressHistory());
    } catch (e) {
      setErr(friendlyError(e));
      setRows([]);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => setShare(!!profile?.share_progress), [profile?.share_progress]);

  const list = useMemo(() => summarise(rows ?? []), [rows]);
  const sessions = useMemo(() => {
    // a class's numbers together; records she added herself grouped by day
    const m = new Map<string, { key: string; id: string | null; name: string; at: string; items: HistoryRow[] }>();
    for (const r of rows ?? []) {
      const key = r.session_id ?? `own-${dayKey(new Date(r.starts_at))}`;
      const s = m.get(key) ?? { key, id: r.session_id, name: r.class_name, at: r.starts_at, items: [] };
      s.items.push(r);
      m.set(key, s);
    }
    return [...m.values()].sort((x, y) => Date.parse(y.at) - Date.parse(x.at));
  }, [rows]);
  const pbCount = (rows ?? []).filter((r) => r.is_pb).length;
  const known = useMemo(() => list.map((e) => ({ name: e.name, measure: e.measure, lowerIsBetter: e.lowerIsBetter })), [list]);
  async function removeOwn(id: string) {
    setErr('');
    try {
      await deleteOwnRecord(id);
      await load();
    } catch (e) {
      setErr(friendlyError(e));
    }
  }
  const latestPb = [...(rows ?? [])].reverse().find((r) => r.is_pb);

  async function toggleShare(v: boolean) {
    setShare(v);
    setSaving(true);
    setErr('');
    try {
      await setShareProgress(v);
      changed();
    } catch (e) {
      setShare(!v);
      setErr(friendlyError(e));
    }
    setSaving(false);
  }

  if (rows == null) return <Loading />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top', 'bottom']}>
      <ModalHeader title="Empower Me" onClose={close} />
      <ScrollView
        contentContainerStyle={st.page}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={colors.pink}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        <Text style={st.tagline}>Your progress. Your pace. Your personal best.</Text>

        {adding ? (
          <AddRecord known={known} onSaved={load} onClose={() => setAdding(false)} />
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setAdding(true)} style={({ pressed }) => [st.addBtn, pressed && { opacity: 0.7 }]}>
            <PlusIcon color={colors.hot} size={20} />
            <Text style={st.addText}>Add a record</Text>
          </Pressable>
        )}

        {list.length === 0 ? (
          <View style={{ marginTop: 18 }}>
            <Empty title="Your progress starts here">
              After a class, open it from Bookings and tap “Log your workout”, or add a record yourself above. Your personal bests and graphs build up here.
            </Empty>
          </View>
        ) : (
          <>
            {latestPb ? (
              <View style={st.hero} accessible accessibilityLabel={`Latest personal best: ${latestPb.exercise_name}, ${formatMeasure(latestPb.value, latestPb.measure)}, ${dateMedium(new Date(latestPb.starts_at))}`}>
                <TrophyIcon color={colors.ink} size={28} />
                <Text style={st.heroValue} numberOfLines={1} adjustsFontSizeToFit>
                  {formatMeasure(latestPb.value, latestPb.measure)}
                </Text>
                <Text style={st.heroName} numberOfLines={2}>
                  {latestPb.exercise_name}
                </Text>
                <Text style={st.heroSub}>Your latest personal best · {dayMonth(new Date(latestPb.starts_at))}</Text>
              </View>
            ) : null}
            <Small style={{ marginTop: 14 }}>
              {sessions.length} workout{sessions.length === 1 ? '' : 's'} logged · {pbCount} personal best{pbCount === 1 ? '' : 's'}
            </Small>

            <RuleHeading style={{ marginTop: 24 }}>Your bests</RuleHeading>
            <Small style={{ marginTop: 6 }}>Tap an exercise to see your graph.</Small>
            <ExerciseBests list={list} open={list[0]?.points.length > 1 ? list[0].key : undefined} />

            <RuleHeading style={{ marginTop: 24 }}>Recent workouts</RuleHeading>
            <View>
              {sessions.slice(0, 12).map((g, i) => {
                const last = i === Math.min(sessions.length, 12) - 1;
                const title = `${dateMedium(new Date(g.at))} · ${g.name}`;
                if (!g.id)
                  return (
                    <View key={g.key} style={[st.session, { alignItems: 'flex-start' }, last && { borderBottomWidth: 0 }]}>
                      <View style={{ flex: 1, gap: 6 }}>
                        <Text style={st.sessionTitle}>{title}</Text>
                        {g.items.map((it) => (
                          <View key={it.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                            <Small style={{ flex: 1 }}>
                              {it.exercise_name} {formatMeasure(it.value, it.measure)}
                              {it.is_pb ? ' (PB)' : ''}
                            </Small>
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Remove ${it.exercise_name} ${formatMeasure(it.value, it.measure)}`}
                              onPress={() => removeOwn(it.id)}
                              hitSlop={10}
                              style={{ width: 32, height: 32, alignItems: 'center', justifyContent: 'center' }}
                            >
                              <CloseIcon color={colors.text3} size={16} />
                            </Pressable>
                          </View>
                        ))}
                      </View>
                    </View>
                  );
                return (
                  <Pressable
                    key={g.key}
                    accessibilityRole="button"
                    accessibilityLabel={`${g.name}, ${dateMedium(new Date(g.at))}. Edit your numbers`}
                    onPress={() => router.push({ pathname: '/workout/[id]', params: { id: g.id! } })}
                    style={({ pressed }) => [st.session, last && { borderBottomWidth: 0 }, pressed && { opacity: 0.7 }]}
                  >
                    <View style={{ flex: 1, gap: 3 }}>
                      <Text style={st.sessionTitle}>{title}</Text>
                      <Small numberOfLines={3}>{g.items.map((it) => `${it.exercise_name} ${formatMeasure(it.value, it.measure)}${it.is_pb ? ' (PB)' : ''}`).join(' · ')}</Small>
                    </View>
                    <Chevron />
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        <View style={st.share}>
          <LockIcon color={share ? colors.hot : colors.text2} size={22} />
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={st.shareTitle}>Share my progress with my coach</Text>
            <Small>{share ? 'Fatima can see your numbers to help you progress. Switch off any time.' : 'Off: only you can see your numbers.'}</Small>
          </View>
          <Switch
            accessibilityLabel="Share my progress with my coach"
            value={share}
            disabled={saving}
            onValueChange={toggleShare}
            trackColor={{ false: colors.dim, true: colors.pink }}
            thumbColor={colors.text}
            {...({ activeThumbColor: colors.text } as object)}
          />
        </View>
        <ErrorText>{err}</ErrorText>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  page: { padding: 20, paddingTop: 4, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, marginTop: 16, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line },
  addText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
  tagline: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text2 },
  hero: { marginTop: 18, padding: 22, borderRadius: radius.sheet, backgroundColor: colors.pink, gap: 4 },
  heroValue: { fontFamily: fonts.display, fontSize: 56, lineHeight: 62, color: colors.ink, marginTop: 8, fontVariant: ['tabular-nums'] },
  heroName: { fontFamily: fonts.display, fontSize: 22, lineHeight: 26, color: colors.ink, textTransform: 'uppercase' },
  heroSub: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.ink, marginTop: 6 },
  session: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  sessionTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  share: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 28, padding: 16, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  shareTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
});
