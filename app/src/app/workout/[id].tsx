// Empower Me: a member records her numbers for a class's workout. Saving shows what beat her
// previous best (a personal best, or PB) the way Fatima sketched it: Exercise · Previous PB · Today.
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TrophyIcon } from '../../components/icons';
import { Button, Empty, ErrorText, Loading, ModalHeader, Small } from '../../components/ui';
import { ExerciseListEditor, fromRows, ScanBoard, toRows, type Row } from '../../components/WorkoutEditor';
import {
  formatMeasure,
  friendlyError,
  getClass,
  saveClassWorkout,
  logWorkout,
  measureInput,
  myWorkout,
  parseMeasure,
  type ClassItem,
  type LogResult,
  type Measure,
  type WorkoutLine,
} from '../../lib/api';
import { dateLong, time } from '../../lib/format';
import { colors, fonts, radius } from '../../theme';
import { empowerMe } from '../../lib/features';

type Entry = { value: string; sets: string; reps: string };
const UNIT: Record<Measure, string> = { weight: 'kg', reps: 'reps', time: 'm:ss' };
const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
const beats = (v: number, best: number | null, lower: boolean) => best != null && (lower ? v < best : v > best);
const int = (t: string) => (t.trim() ? Math.round(Number(t)) : null);

export default function LogWorkout() {
  if (!empowerMe()) return <Redirect href={'/'} />;
  return <LogWorkoutScreen />;
}

function LogWorkoutScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [c, setC] = useState<ClassItem | null>(null);
  const [lines, setLines] = useState<WorkoutLine[] | null>(null);
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [result, setResult] = useState<LogResult[] | null>(null);
  const [draft, setDraft] = useState<{ rows: Row[]; notes: string } | null>(null); // a scanned board, being checked
  const [focus, setFocus] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [cls, w] = await Promise.all([getClass(id), myWorkout(id)]);
      setC(cls);
      setLines(w);
      setEntries(Object.fromEntries(w.map((l) => [l.exercise_id, { value: measureInput(l.value, l.measure), sets: l.sets?.toString() ?? '', reps: l.reps?.toString() ?? '' }])));
    } catch (e) {
      setErr(friendlyError(e));
      setLines([]);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const set = (exId: string, patch: Partial<Entry>) => setEntries((x) => ({ ...x, [exId]: { ...x[exId], ...patch } }));
  const bad = (lines ?? []).filter((l) => Number.isNaN(parseMeasure(entries[l.exercise_id]?.value ?? '', l.measure)));
  const filled = (lines ?? []).filter((l) => (entries[l.exercise_id]?.value ?? '').trim()).length;

  async function save() {
    if (!lines) return;
    setErr('');
    if (bad.length) return setErr(`Check the number for ${bad.map((b) => b.name).join(', ')}.`);
    setBusy(true);
    try {
      const res = await logWorkout(
        id,
        lines.map((l) => {
          const e = entries[l.exercise_id];
          return { exercise_id: l.exercise_id, value: parseMeasure(e.value, l.measure), sets: int(e.sets), reps: int(e.reps) };
        }),
      );
      setResult(res);
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  if (lines == null) return <Loading />;

  if (result) return <Celebration result={result} className={c?.class_name ?? 'Workout'} />;

  const start = c ? new Date(c.starts_at) : null;
  const notes = lines[0]?.notes?.trim();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top', 'bottom']}>
      <ModalHeader title="Log your workout" onClose={close} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={st.page} keyboardShouldPersistTaps="handled">
          {c && start ? (
            <Small>
              {c.class_name} · {dateLong(start)} · {time(start)}
            </Small>
          ) : null}
          {lines.length === 0 && draft ? (
            <>
              <View style={st.checkNote} accessibilityLiveRegion="polite">
                <Text style={st.checkTitle}>Check it matches the board</Text>
                <Small>Fix anything that’s off. Once you add it, everyone who came to this class can log against it.</Small>
              </View>
              <View style={{ marginTop: 14 }}>
                <ExerciseListEditor rows={draft.rows} onChange={(rows) => setDraft({ ...draft, rows })} />
              </View>
              {draft.notes ? (
                <View style={st.notes}>
                  <Text style={st.notesBy}>Notes from the board</Text>
                  <Text style={st.notesText}>{draft.notes}</Text>
                </View>
              ) : null}
              <ErrorText>{err}</ErrorText>
              <Button
                title="Add this workout"
                style={{ marginTop: 16 }}
                loading={busy}
                disabled={!fromRows(draft.rows).length}
                onPress={async () => {
                  setErr('');
                  setBusy(true);
                  try {
                    await saveClassWorkout(id, draft.notes, fromRows(draft.rows));
                    setDraft(null);
                    await load();
                  } catch (e) {
                    setErr(friendlyError(e));
                  }
                  setBusy(false);
                }}
              />
              <Button title="Start again" kind="ghost" style={{ marginTop: 10, borderColor: 'transparent' }} onPress={() => setDraft(null)} />
            </>
          ) : lines.length === 0 ? (
            <View style={{ marginTop: 20, gap: 16 }}>
              <Empty title="No workout yet">{err || 'Fatima hasn’t added the workout for this class yet.'}</Empty>
              {!err ? (
                <ScanBoard
                  sessionId={id}
                  title="Snap the whiteboard"
                  sub="Take a photo of the board and we’ll add the workout for everyone who came."
                  onResult={(r) => setDraft({ rows: toRows(r.exercises, false), notes: r.notes })}
                />
              ) : null}
            </View>
          ) : (
            <>
              <Small style={{ marginTop: 6 }}>Only you can see your numbers. Fill in what you did; leave anything blank you didn’t do.</Small>
              {notes ? (
                <View style={st.notes}>
                  <Text style={st.notesBy}>From Fatima</Text>
                  <Text style={st.notesText}>{notes}</Text>
                </View>
              ) : null}

              <View style={{ marginTop: 14 }}>
                {lines.map((l, i) => {
                  const e = entries[l.exercise_id] ?? { value: '', sets: '', reps: '' };
                  const v = parseMeasure(e.value, l.measure);
                  const pb = v != null && !Number.isNaN(v) && beats(v, l.previous_best, l.lower_is_better);
                  const wrong = Number.isNaN(v);
                  return (
                    <View key={l.exercise_id} style={[st.row, i === lines.length - 1 && { borderBottomWidth: 0 }]}>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={st.name}>{l.name}</Text>
                        <Small>
                          {l.target ? `${l.target} · ` : ''}
                          {l.previous_best != null ? `${l.lower_is_better ? 'Fastest' : 'Best'} ${formatMeasure(l.previous_best, l.measure)}` : 'First time: this sets your starting point'}
                        </Small>
                        {l.measure !== 'time' ? (
                          <View style={st.extra}>
                            {l.measure === 'weight' ? (
                              <SmallInput label={`${l.name} sets`} value={e.sets} onChange={(t) => set(l.exercise_id, { sets: t })} suffix="sets" />
                            ) : null}
                            {l.measure === 'weight' ? (
                              <SmallInput label={`${l.name} reps`} value={e.reps} onChange={(t) => set(l.exercise_id, { reps: t })} suffix="reps" />
                            ) : (
                              <SmallInput label={`${l.name} sets`} value={e.sets} onChange={(t) => set(l.exercise_id, { sets: t })} suffix="sets" />
                            )}
                          </View>
                        ) : null}
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 4 }}>
                        <View style={[st.box, focus === l.exercise_id && st.boxFocus, pb && st.boxPb, wrong && { borderColor: colors.red }]}>
                          <TextInput
                            accessibilityLabel={`${l.name}, ${l.measure === 'weight' ? 'kilograms' : l.measure === 'reps' ? 'reps' : 'time in minutes and seconds'}`}
                            value={e.value}
                            onChangeText={(t) => set(l.exercise_id, { value: t })}
                            keyboardType={l.measure === 'time' ? 'numbers-and-punctuation' : 'decimal-pad'}
                            placeholder="–"
                            placeholderTextColor={colors.text3}
                            selectionColor={colors.pink}
                            maxLength={7}
                            onFocus={() => setFocus(l.exercise_id)}
                            onBlur={() => setFocus(null)}
                            style={[st.input, l.measure === 'time' && { fontSize: 21 }]}
                          />
                          <Text style={st.unit}>{UNIT[l.measure]}</Text>
                        </View>
                        {pb ? (
                          <View style={st.pbTag} accessibilityLabel="New personal best">
                            <TrophyIcon color={colors.hot} size={14} />
                            <Text style={st.pbText}>New PB</Text>
                          </View>
                        ) : wrong ? (
                          <Text style={[st.pbText, { color: colors.red }]}>{l.measure === 'time' ? 'e.g. 1:30' : 'Numbers only'}</Text>
                        ) : null}
                      </View>
                    </View>
                  );
                })}
              </View>

              <ErrorText>{err}</ErrorText>
              <Button title={filled ? 'Save my numbers' : 'Fill in at least one'} disabled={!filled} loading={busy} onPress={save} style={{ marginTop: 16 }} />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function SmallInput({ label, value, onChange, suffix }: { label: string; value: string; onChange: (t: string) => void; suffix: string }) {
  return (
    <View style={st.small}>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={(t) => onChange(t.replace(/[^0-9]/g, ''))}
        keyboardType="number-pad"
        placeholder="–"
        placeholderTextColor={colors.text3}
        selectionColor={colors.pink}
        maxLength={3}
        style={st.smallInput}
      />
      <Text style={st.smallUnit}>{suffix}</Text>
    </View>
  );
}

// after saving: the one pink block on this screen celebrates any new PBs
function Celebration({ result, className }: { result: LogResult[]; className: string }) {
  const pbs = result.filter((r) => r.is_pb);
  const [grow] = useState(() => new Animated.Value(0));
  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((still) => {
        if (still) grow.setValue(1);
        else Animated.timing(grow, { toValue: 1, duration: 420, easing: Easing.out(Easing.exp), useNativeDriver: Platform.OS !== 'web' }).start();
      });
  }, [grow]);
  const [scale] = useState(() => grow.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1] }));

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }} edges={['top', 'bottom']}>
      <ModalHeader title={className} onClose={close} />
      <ScrollView contentContainerStyle={st.page}>
        {pbs.length ? (
          <Animated.View style={[st.hero, { opacity: grow, transform: [{ scale }] }]} accessibilityRole="header">
            <TrophyIcon color={colors.ink} size={34} />
            <Text style={st.heroTitle}>{pbs.length === 1 ? 'New personal best!' : `${pbs.length} new personal bests!`}</Text>
            <Text style={st.heroSub}>You’re getting stronger, one session at a time.</Text>
          </Animated.View>
        ) : (
          <View style={{ paddingVertical: 8 }}>
            <Text style={st.savedTitle}>Workout saved</Text>
            <Small style={{ marginTop: 4 }}>Every session counts. Keep showing up and the PBs will come.</Small>
          </View>
        )}

        <View style={st.table} accessibilityRole="summary">
          <View style={[st.tr, st.th]}>
            <Text style={[st.thText, { flex: 1.4 }]}>Exercise</Text>
            <Text style={[st.thText, st.num]}>Previous PB</Text>
            <Text style={[st.thText, st.num]}>Today</Text>
          </View>
          {result.map((r, i) => (
            <View key={r.exercise_id} style={[st.tr, i === result.length - 1 && { borderBottomWidth: 0 }]}>
              <Text style={[st.td, { flex: 1.4 }]} numberOfLines={2}>
                {r.exercise_name}
              </Text>
              <Text style={[st.td, st.num, { color: colors.text2 }]}>{r.previous_best == null ? 'First time' : formatMeasure(r.previous_best, r.measure)}</Text>
              <View style={[st.num, { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 5 }]}>
                <Text style={[st.td, { textAlign: 'right' }, r.is_pb && { color: colors.hot, fontFamily: fonts.bodyBold }]}>{formatMeasure(r.value, r.measure)}</Text>
                {r.is_pb ? <TrophyIcon color={colors.hot} size={14} /> : null}
              </View>
            </View>
          ))}
        </View>

        <Button title="See my progress" kind="ghost" style={{ marginTop: 22 }} onPress={() => router.replace('/progress')} />
        <Button title="Done" kind="ghost" style={{ marginTop: 10, borderColor: 'transparent' }} onPress={close} />
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  page: { padding: 20, paddingTop: 4, paddingBottom: 48, width: '100%', maxWidth: 640, alignSelf: 'center' },
  checkNote: { marginTop: 14, padding: 14, gap: 2, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.green, backgroundColor: colors.greenSoft },
  checkTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
  notes: { marginTop: 14, padding: 14, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line, gap: 4 },
  notesBy: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  notesText: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.line },
  name: { fontFamily: fonts.displayBold, fontSize: 17, lineHeight: 22, color: colors.text, textTransform: 'uppercase' },
  extra: { flexDirection: 'row', gap: 8, marginTop: 6 },
  box: { flexDirection: 'row', alignItems: 'baseline', width: 128, height: 56, paddingHorizontal: 12, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.line },
  boxFocus: { borderColor: colors.text2 },
  boxPb: { borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  input: { flex: 1, minWidth: 0, height: 54, fontFamily: fonts.displayBold, fontSize: 24, color: colors.text, textAlign: 'right', paddingRight: 6, fontVariant: ['tabular-nums'], outlineStyle: 'none' } as object,
  unit: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  pbTag: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pbText: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.hot },
  small: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 40, paddingHorizontal: 10, borderRadius: 10, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  smallInput: { width: 30, height: 38, fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text, textAlign: 'center', fontVariant: ['tabular-nums'], outlineStyle: 'none' } as object,
  smallUnit: { fontFamily: fonts.bodyMedium, fontSize: 13, color: colors.text2 },
  hero: { marginTop: 8, padding: 22, borderRadius: radius.sheet, backgroundColor: colors.pink, gap: 10 },
  heroTitle: { fontFamily: fonts.display, fontSize: 32, lineHeight: 36, color: colors.ink, textTransform: 'uppercase' },
  heroSub: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 22, color: colors.ink },
  savedTitle: { fontFamily: fonts.display, fontSize: 30, lineHeight: 36, color: colors.text, textTransform: 'uppercase' },
  table: { marginTop: 22, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card, overflow: 'hidden' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.line },
  th: { paddingVertical: 10, backgroundColor: colors.card2 },
  thText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  td: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text, fontVariant: ['tabular-nums'] },
  num: { flex: 1, textAlign: 'right' },
});
