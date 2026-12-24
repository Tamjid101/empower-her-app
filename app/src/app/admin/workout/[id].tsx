// Empower Me: Fatima writes the workout for a class. Everyone booked into it can then record
// their numbers against each exercise (kg, reps or a time) and the app spots their personal bests.
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Field } from '../../../components/admin';
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from '../../../components/icons';
import { Button, ErrorText, Loading, Note, Small } from '../../../components/ui';
import { getWorkout, knownExercises, lastWorkoutFor, saveWorkout, type WorkoutExercise } from '../../../lib/admin';
import { friendlyError, getClass, getSettings, type ClassItem, type Measure } from '../../../lib/api';
import { dateLong, time } from '../../../lib/format';
import { colors, fonts, radius } from '../../../theme';

type Row = WorkoutExercise & { key: string };
const MEASURES: { value: Measure; label: string }[] = [
  { value: 'weight', label: 'Weight' },
  { value: 'reps', label: 'Reps' },
  { value: 'time', label: 'Time' },
];
let seq = 0;
const blank = (name = '', measure: Measure = 'weight'): Row => ({ key: `n${++seq}`, name, target: '', measure, lower_is_better: false });

export default function WorkoutEditor() {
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

  const snapshot = (n: string, r: Row[]) => JSON.stringify([n.trim(), r.map(({ key: _k, ...x }) => ({ ...x, name: x.name.trim(), target: x.target.trim() }))]);

  const load = useCallback(async () => {
    try {
      const [cls, w, k, last, st] = await Promise.all([getClass(id), getWorkout(id), knownExercises().catch(() => []), lastWorkoutFor(id).catch(() => null), getSettings().catch(() => null)]);
      setC(cls);
      const r = w.exercises.map((x) => ({ ...x, key: x.id ?? `n${++seq}` }));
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

  const dirty = snapshot(notes, rows) !== saved;
  const used = useMemo(() => new Set(rows.map((r) => r.name.trim().toLowerCase())), [rows]);
  const picks = known.filter((k) => !used.has(k.name.toLowerCase())).slice(0, 12);
  const named = rows.filter((r) => r.name.trim());

  const edit = (key: string, patch: Partial<Row>) => {
    setDone(false);
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };
  const move = (i: number, by: number) => {
    setDone(false);
    setRows((rs) => {
      const n = [...rs];
      const [x] = n.splice(i, 1);
      n.splice(i + by, 0, x);
      return n;
    });
  };

  async function copy() {
    if (!copyFrom) return;
    try {
      const w = await getWorkout(copyFrom.id);
      setRows(w.exercises.map(({ id: _id, ...x }) => ({ ...x, key: `n${++seq}` })));
      if (!notes.trim()) setNotes(w.notes);
      setCopyFrom(null);
      setDone(false);
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  async function save() {
    setErr('');
    setBusy(true);
    try {
      await saveWorkout(id, notes.trim(), named.map(({ key: _k, ...x }) => ({ ...x, name: x.name.trim(), target: x.target.trim() })));
      await load();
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

        {copyFrom ? (
          <Pressable accessibilityRole="button" onPress={copy} style={({ pressed }) => [st.copy, pressed && { opacity: 0.7 }]}>
            <View style={{ flex: 1 }}>
              <Text style={st.copyTitle}>Copy the last {c?.class_name ?? 'class'} workout</Text>
              <Small>From {copyFrom.when}</Small>
            </View>
            <Text style={st.copyAction}>Copy</Text>
          </Pressable>
        ) : null}

        <Text style={a.section}>Exercises</Text>
        {rows.length === 0 ? <Small style={{ marginBottom: 12 }}>Add each exercise from the board. Members record against the ones you add.</Small> : null}
        <View style={{ gap: 10 }}>
          {rows.map((r, i) => (
            <View key={r.key} style={st.ex}>
              <View style={st.exTop}>
                <Text style={st.num}>{i + 1}</Text>
                <TextInput
                  accessibilityLabel={`Exercise ${i + 1} name`}
                  value={r.name}
                  onChangeText={(t) => edit(r.key, { name: t })}
                  placeholder="e.g. Deadlift"
                  placeholderTextColor={colors.text3}
                  selectionColor={colors.pink}
                  maxLength={80}
                  style={st.name}
                />
                <IconBtn label={`Move ${r.name || 'exercise'} up`} disabled={i === 0} onPress={() => move(i, -1)}>
                  <ArrowUpIcon color={colors.text2} size={18} />
                </IconBtn>
                <IconBtn label={`Move ${r.name || 'exercise'} down`} disabled={i === rows.length - 1} onPress={() => move(i, 1)}>
                  <ArrowDownIcon color={colors.text2} size={18} />
                </IconBtn>
                <IconBtn label={`Remove ${r.name || 'exercise'}`} onPress={() => { setDone(false); setRows((rs) => rs.filter((x) => x.key !== r.key)); }}>
                  <CloseIcon color={colors.text2} size={18} />
                </IconBtn>
              </View>
              <View style={st.exBottom}>
                <TextInput
                  accessibilityLabel={`Exercise ${i + 1} target, for example 3 by 10`}
                  value={r.target}
                  onChangeText={(t) => edit(r.key, { target: t })}
                  placeholder="3 x 10"
                  placeholderTextColor={colors.text3}
                  selectionColor={colors.pink}
                  maxLength={60}
                  style={st.target}
                />
                <View style={st.seg} accessibilityRole="radiogroup" accessibilityLabel="What members record">
                  {MEASURES.map((m) => {
                    const on = r.measure === m.value;
                    return (
                      <Pressable
                        key={m.value}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: on }}
                        onPress={() => edit(r.key, { measure: m.value, lower_is_better: m.value === 'time' ? r.lower_is_better : false })}
                        style={[st.segBtn, on && st.segOn]}
                      >
                        <Text style={[st.segText, on && { color: colors.text }]}>{m.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              </View>
              {r.measure === 'time' ? (
                <View style={[st.exBottom, { paddingLeft: 34 }]}>
                  <Small style={{ flex: 1 }}>A best time is</Small>
                  <View style={st.seg2} accessibilityRole="radiogroup" accessibilityLabel="A best time is">
                    {[
                      { v: false, label: 'Longer' },
                      { v: true, label: 'Faster' },
                    ].map((o) => {
                      const on = r.lower_is_better === o.v;
                      return (
                        <Pressable key={o.label} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => edit(r.key, { lower_is_better: o.v })} style={[st.segBtn, on && st.segOn]}>
                          <Text style={[st.segText, on && { color: colors.text }]}>{o.label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              ) : null}
            </View>
          ))}
        </View>

        <Pressable accessibilityRole="button" onPress={() => { setDone(false); setRows((rs) => [...rs, blank()]); }} style={({ pressed }) => [st.add, pressed && { opacity: 0.7 }]}>
          <PlusIcon color={colors.hot} size={20} />
          <Text style={st.addText}>Add exercise</Text>
        </Pressable>

        {picks.length ? (
          <>
            <Small style={{ marginTop: 18, marginBottom: 8 }}>Used before: tap to add</Small>
            <View style={a.choices}>
              {picks.map((k) => (
                <Pressable key={k.name} accessibilityRole="button" accessibilityLabel={`Add ${k.name}`} onPress={() => { setDone(false); setRows((rs) => [...rs, blank(k.name, k.measure)]); }} style={a.chip}>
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

function IconBtn({ label, onPress, disabled, children }: { label: string; onPress: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [st.iconBtn, disabled && { opacity: 0.25 }, pressed && { backgroundColor: 'rgba(244,239,234,0.12)' }]}
    >
      {children}
    </Pressable>
  );
}

const st = StyleSheet.create({
  copy: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, padding: 16, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  copyTitle: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.text, marginBottom: 2 },
  copyAction: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
  ex: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: 10, gap: 8 },
  exTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  num: { width: 30, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, color: colors.hot },
  name: { flex: 1, minWidth: 0, height: 44, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 12, fontFamily: fonts.bodySemi, fontSize: 16 },
  exBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 34 },
  target: { width: 92, height: 40, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 10, fontFamily: fonts.body, fontSize: 15 },
  seg: { flex: 1, flexDirection: 'row', height: 40, padding: 2, borderRadius: 10, backgroundColor: colors.ink2 },
  seg2: { flexDirection: 'row', width: 168, height: 40, padding: 2, borderRadius: 10, backgroundColor: colors.ink2 },
  segBtn: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.dim },
  segText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  iconBtn: { width: 36, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, marginTop: 10, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line },
  addText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
});
