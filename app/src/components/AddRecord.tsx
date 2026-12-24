// Empower Me: add a record without a class ("Deadlift 50 kg today"). It counts towards personal
// bests and graphs like the numbers she logs after class.
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { addOwnRecord, formatMeasure, friendlyError, parseMeasure, type Measure } from '../lib/api';
import { colors, fonts, radius } from '../theme';
import { TrophyIcon } from './icons';
import { Button, ErrorText, Small } from './ui';
import { Segment } from './WorkoutEditor';

const UNIT: Record<Measure, string> = { weight: 'kg', reps: 'reps', time: 'm:ss' };
const ukDate = (offsetDays: number) => new Date(Date.now() - offsetDays * 86400000).toLocaleDateString('en-CA', { timeZone: 'Europe/London' });

export function AddRecord({ known, onSaved, onClose }: { known: { name: string; measure: Measure; lowerIsBetter: boolean }[]; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState('');
  const [measure, setMeasure] = useState<Measure>('weight');
  const [lower, setLower] = useState(false);
  const [value, setValue] = useState('');
  const [sets, setSets] = useState('');
  const [reps, setReps] = useState('');
  const [when, setWhen] = useState<0 | 1 | 'other'>(0);
  const [other, setOther] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [saved, setSaved] = useState<{ text: string; pb: boolean } | null>(null);

  const picks = useMemo(() => {
    const q = name.trim().toLowerCase();
    return known.filter((k) => !q || (k.name.toLowerCase().includes(q) && k.name.toLowerCase() !== q)).slice(0, 6);
  }, [known, name]);
  const v = parseMeasure(value, measure);
  const date = when === 'other' ? other.trim() : ukDate(when);
  const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(date);
  const ready = name.trim() && v != null && !Number.isNaN(v) && dateOk;

  async function save() {
    if (!ready || v == null) return;
    setErr('');
    setBusy(true);
    try {
      const r = await addOwnRecord({ name: name.trim(), measure, lowerIsBetter: measure === 'time' && lower, value: v, sets: sets ? Number(sets) : null, reps: reps ? Number(reps) : null, on: date });
      const prev = r.previous_best != null ? Number(r.previous_best) : null;
      setSaved({
        pb: r.is_pb,
        text: r.is_pb
          ? `New personal best! ${r.exercise_name} ${formatMeasure(v, measure)}, beating ${formatMeasure(prev, measure)}.`
          : prev == null
            ? `${r.exercise_name} ${formatMeasure(v, measure)} saved. That’s your starting point.`
            : `${r.exercise_name} ${formatMeasure(v, measure)} saved. Your best is ${formatMeasure(prev, measure)}.`,
      });
      setValue('');
      setSets('');
      setReps('');
      onSaved();
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  return (
    <View style={st.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[st.title, { flex: 1 }]}>Add a record</Text>
        <Pressable accessibilityRole="button" onPress={onClose} hitSlop={8} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 }}>
          <Text style={st.link}>Close</Text>
        </Pressable>
      </View>
      <Small>For something you did outside class, or a best you already know.</Small>

      {saved ? (
        <View style={[st.saved, saved.pb && { borderColor: colors.pink, backgroundColor: colors.pinkSoft }]} accessibilityLiveRegion="polite">
          {saved.pb ? <TrophyIcon color={colors.hot} size={18} /> : null}
          <Text style={st.savedText}>{saved.text}</Text>
        </View>
      ) : null}

      <Text style={st.label}>Exercise</Text>
      <TextInput
        accessibilityLabel="Exercise"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setSaved(null);
        }}
        placeholder="e.g. Deadlift"
        placeholderTextColor={colors.text3}
        selectionColor={colors.pink}
        maxLength={80}
        style={st.input}
      />
      {picks.length ? (
        <View style={st.chips}>
          {picks.map((k) => (
            <Pressable
              key={k.name + k.measure}
              accessibilityRole="button"
              accessibilityLabel={`Use ${k.name}`}
              onPress={() => {
                setName(k.name);
                setMeasure(k.measure);
                setLower(k.lowerIsBetter);
              }}
              style={st.chip}
            >
              <Text style={st.chipText}>{k.name}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <Text style={st.label}>What you’re recording</Text>
      <Segment
        label="What you’re recording"
        options={[
          { value: 'weight', label: 'Weight' },
          { value: 'reps', label: 'Reps' },
          { value: 'time', label: 'Time' },
        ]}
        value={measure}
        onChange={(m: Measure) => {
          setMeasure(m);
          setValue('');
        }}
      />
      {measure === 'time' ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8 }}>
          <Small style={{ flex: 1 }}>A best time is</Small>
          <Segment label="A best time is" options={[{ value: false, label: 'Longer' }, { value: true, label: 'Faster' }]} value={lower} onChange={setLower} style={{ width: 168 }} />
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 8, marginTop: 14, alignItems: 'flex-end' }}>
        <View style={{ flex: 1.3, gap: 6 }}>
          <Text style={[st.label, { marginTop: 0 }]}>{measure === 'weight' ? 'Weight' : measure === 'reps' ? 'Reps' : 'Time'}</Text>
          <View style={[st.valueBox, Number.isNaN(v) && { borderColor: colors.red }]}>
            <TextInput
              accessibilityLabel={measure === 'weight' ? 'Weight in kilograms' : measure === 'reps' ? 'Reps' : 'Time in minutes and seconds'}
              value={value}
              onChangeText={setValue}
              keyboardType={measure === 'time' ? 'numbers-and-punctuation' : 'decimal-pad'}
              placeholder="–"
              placeholderTextColor={colors.text3}
              selectionColor={colors.pink}
              maxLength={7}
              style={st.valueInput}
            />
            <Text style={st.unit}>{UNIT[measure]}</Text>
          </View>
        </View>
        {measure !== 'time' ? (
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[st.label, { marginTop: 0 }]}>Sets</Text>
            <TextInput accessibilityLabel="Sets (optional)" value={sets} onChangeText={(t) => setSets(t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="opt." placeholderTextColor={colors.text3} maxLength={3} style={[st.input, { textAlign: 'center' }]} />
          </View>
        ) : null}
        {measure === 'weight' ? (
          <View style={{ flex: 1, gap: 6 }}>
            <Text style={[st.label, { marginTop: 0 }]}>Reps</Text>
            <TextInput accessibilityLabel="Reps (optional)" value={reps} onChangeText={(t) => setReps(t.replace(/[^0-9]/g, ''))} keyboardType="number-pad" placeholder="opt." placeholderTextColor={colors.text3} maxLength={3} style={[st.input, { textAlign: 'center' }]} />
          </View>
        ) : null}
      </View>

      <Text style={st.label}>When</Text>
      <Segment
        label="When"
        options={[
          { value: '0', label: 'Today' },
          { value: '1', label: 'Yesterday' },
          { value: 'other', label: 'Earlier' },
        ]}
        value={String(when)}
        onChange={(w: string) => setWhen(w === 'other' ? 'other' : (Number(w) as 0 | 1))}
      />
      {when === 'other' ? (
        <TextInput
          accessibilityLabel="Date, year month day"
          value={other}
          onChangeText={setOther}
          placeholder="YYYY-MM-DD, e.g. 2026-12-01"
          placeholderTextColor={colors.text3}
          selectionColor={colors.pink}
          maxLength={10}
          style={[st.input, { marginTop: 8 }]}
        />
      ) : null}

      <ErrorText>{err}</ErrorText>
      <Button title="Save record" disabled={!ready} loading={busy} onPress={save} style={{ marginTop: 14 }} />
    </View>
  );
}

const st = StyleSheet.create({
  card: { marginTop: 16, padding: 16, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  title: { fontFamily: fonts.display, fontSize: 18, color: colors.text, textTransform: 'uppercase' },
  link: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
  label: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2, marginTop: 14, marginBottom: 6 },
  input: { height: 48, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 12, fontFamily: fonts.bodySemi, fontSize: 16, outlineColor: colors.text2 } as object,
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  chip: { paddingHorizontal: 12, minHeight: 36, borderRadius: 18, justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(244,239,234,0.25)' },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text },
  valueBox: { flexDirection: 'row', alignItems: 'baseline', height: 48, paddingHorizontal: 10, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line },
  valueInput: { flex: 1, minWidth: 0, height: 46, fontFamily: fonts.displayBold, fontSize: 20, color: colors.text, textAlign: 'right', paddingRight: 6, fontVariant: ['tabular-nums'], outlineStyle: 'none' } as object,
  unit: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12, padding: 12, borderRadius: 10, borderWidth: 1.5, borderColor: colors.green, backgroundColor: colors.greenSoft },
  savedText: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 20, color: colors.text },
});
