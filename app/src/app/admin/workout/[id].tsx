// Empower Me: Fatima writes the workout for a class, by typing it or scanning the whiteboard.
// Everyone booked into it can then record their numbers against each exercise (kg, reps or a
// time) and the app spots their personal bests.
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Field } from '../../../components/admin';
import { Button, ErrorText, Loading, Note, Small } from '../../../components/ui';
import { blankRow, ExerciseListEditor, fromRows, ScanBoard, toRows, type Row } from '../../../components/WorkoutEditor';
import { getWorkout, knownExercises, lastWorkoutFor, saveWorkout } from '../../../lib/admin';
import { friendlyError, getClass, getSettings, type ClassItem, type Measure } from '../../../lib/api';
import { dateLong, time } from '../../../lib/format';
import { colors, fonts, radius } from '../../../theme';
import { empowerMe } from '../../../lib/features';

const snapshot = (n: string, r: Row[]) => JSON.stringify([n.trim(), fromRows(r)]);

export default function WorkoutEditor() {
  if (!empowerMe()) return <Redirect href={'/admin'} />;
  return <WorkoutEditorScreen />;
}

function WorkoutEditorScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [c, setC] = useState<ClassItem | null | undefined>(undefined);
  const [rows, setRows] = useState<Row[]>([]);
  const [notes, setNotes] = useState('');
  const [saved, setSaved] = useState(''); // what was last saved, to tell if there are changes
  const [known, setKnown] = useState<{ name: string; measure: Measure }[]>([]);
  const [copyFrom, setCopyFrom] = useState<{ id: string; when: string } | null>(null);
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(false);
  const [scanned, setScanned] = useState<{ before: Row[]; notes: string } | null>(null); // to undo a scan

  const load = useCallback(async () => {
    try {
      const [cls, w, k, last, st] = await Promise.all([getClass(id), getWorkout(id), knownExercises().catch(() => []), lastWorkoutFor(id).catch(() => null), getSettings().catch(() => null)]);
      setC(cls);
      const r = toRows(w.exercises);
      setRows(r);
      setNotes(w.notes);
      setSaved(snapshot(w.notes, r));
      setKnown(k);
      setEnabled(!!st?.progress_enabled);
      if (last && !w.exercises.length) {
        const prev = await getClass(last).catch(() => null);
        if (prev) setCopyFrom({ id: last, when: `${dateLong(new Date(prev.starts_at))}, ${time(new Date(prev.starts_at))}` });
      }
    } catch (e) {
      setErr(friendlyError(e));
      setC(null);
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const change = (r: Row[]) => {
    setDone(false);
    setRows(r);
  };
  const dirty = snapshot(notes, rows) !== saved;
  const used = useMemo(() => new Set(rows.map((r) => r.name.trim().toLowerCase())), [rows]);
  const picks = known.filter((k) => !used.has(k.name.toLowerCase())).slice(0, 12);

  async function copy() {
    if (!copyFrom) return;
    try {
      const w = await getWorkout(copyFrom.id);
      change(toRows(w.exercises, false));
      if (!notes.trim()) setNotes(w.notes);
      setCopyFrom(null);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  async function save() {
    setErr('');
    setBusy(true);
    try {
      await saveWorkout(id, notes.trim(), fromRows(rows));
      await load();
      setScanned(null);
      setDone(true);
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  if (c === undefined) return <Loading />;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Workout" />
      <ScrollView contentContainerStyle={a.page} keyboardShouldPersistTaps="handled">
        {c ? (
          <Small>
            {c.class_name} · {dateLong(new Date(c.starts_at))} · {time(new Date(c.starts_at))}
          </Small>
        ) : null}
        <Small style={{ marginTop: 6 }}>Everyone booked into this class sees this workout and can record their own weights, reps or times against it. Their numbers are private to them.</Small>

        {!enabled ? (
          <View style={{ marginTop: 14 }}>
            <Note title="Members can’t see this yet" calm>
              Empower Me is switched off. Switch it on in Admin → Settings when you’re ready.
            </Note>
          </View>
        ) : null}

        <View style={{ marginTop: 16 }}>
          {scanned ? (
            <View style={st.scanned} accessibilityLiveRegion="polite">
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={st.scannedTitle}>Filled in from your photo</Text>
                <Small>Check it matches the board, change anything that’s off, then save.</Small>
              </View>
              {scanned.before.length ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    change(scanned.before);
                    setNotes(scanned.notes);
                    setScanned(null);
                  }}
                  hitSlop={8}
                  style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 }}
                >
                  <Text style={st.link}>Undo</Text>
                </Pressable>
              ) : null}
            </View>
          ) : (
            <ScanBoard
              sessionId={id}
              sub={rows.length ? 'Replaces the list below with what’s on the board. You can undo.' : 'Take a photo of the board and we’ll fill in the exercises for you to check.'}
              onResult={(r) => {
                setScanned({ before: rows, notes });
                change(toRows(r.exercises, false));
                if (r.notes) setNotes(r.notes);
              }}
            />
          )}
        </View>

        {copyFrom && !rows.length ? (
          <Pressable accessibilityRole="button" onPress={copy} style={({ pressed }) => [st.copy, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1 }}>
              <Text style={st.copyTitle}>Or copy the last {c?.class_name ?? 'class'} workout</Text>
              <Small>From {copyFrom.when}</Small>
            </View>
            <Text style={st.link}>Copy</Text>
          </Pressable>
        ) : null}

        <Text style={a.section}>Exercises</Text>
        {rows.length === 0 ? <Small style={{ marginBottom: 12 }}>Scan the board, or add each exercise yourself. Members record against the ones you add.</Small> : null}
        <ExerciseListEditor rows={rows} onChange={change} />

        {picks.length ? (
          <>
            <Small style={{ marginTop: 18, marginBottom: 8 }}>Used before: tap to add</Small>
            <View style={a.choices}>
              {picks.map((k) => (
                <Pressable key={k.name} accessibilityRole="button" accessibilityLabel={`Add ${k.name}`} onPress={() => change([...rows, blankRow(k.name, k.measure)])} style={a.chip}>
                  <Text style={a.chipText}>{k.name}</Text>
                </Pressable>
              ))}
            </View>
          </>
        ) : null}

        <View style={{ marginTop: 28 }}>
          <Field label="Notes for members (optional)" value={notes} onChangeText={(t) => { setDone(false); setNotes(t); }} multiline maxLength={1000} placeholder="e.g. 40 seconds on, 20 off. Go steady on the last round." />
        </View>

        <ErrorText>{err}</ErrorText>
        <Button title={done && !dirty ? 'Saved' : 'Save workout'} style={{ marginTop: 18 }} loading={busy} disabled={!dirty} onPress={save} />
        {done && !dirty ? <Small style={{ marginTop: 10, textAlign: 'center', color: colors.green }}>Saved. Members who came can now record their numbers.</Small> : null}
        {rows.some((r) => !r.name.trim()) ? <Small style={{ marginTop: 10, textAlign: 'center' }}>Exercises without a name aren’t saved.</Small> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  copy: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, padding: 16, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  copyTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text, marginBottom: 2 },
  link: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
  scanned: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.green, backgroundColor: colors.greenSoft },
  scannedTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text },
});
