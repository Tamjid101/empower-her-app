// Empower Me: editing a class's exercise list (Fatima's workout screen, and members checking a
// scanned board), and the "Scan the whiteboard" button that turns a photo into that list.
import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { friendlyError, scanWorkout, type ExerciseDraft, type Measure } from '../lib/api';
import { pickPhoto } from '../lib/photo';
import { colors, fonts, radius } from '../theme';
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, PlusIcon } from './icons';
import { ErrorText, Small } from './ui';

export type Row = ExerciseDraft & { key: string };
let seq = 0;
export const blankRow = (name = '', measure: Measure = 'weight', target = '', lowerIsBetter = false): Row => ({
  key: `n${++seq}`,
  name,
  target,
  measure,
  lower_is_better: lowerIsBetter,
});
export const toRows = (xs: ExerciseDraft[], keepIds = true): Row[] =>
  xs.map(({ id, ...x }) => ({ ...x, ...(keepIds && id ? { id } : {}), key: keepIds && id ? id : `n${++seq}` }));
export const fromRows = (rs: Row[]): ExerciseDraft[] =>
  rs.filter((r) => r.name.trim()).map(({ key: _k, ...x }) => ({ ...x, name: x.name.trim(), target: x.target.trim() }));

const MEASURES: { value: Measure; label: string }[] = [
  { value: 'weight', label: 'Weight' },
  { value: 'reps', label: 'Reps' },
  { value: 'time', label: 'Time' },
];

export function ExerciseListEditor({ rows, onChange }: { rows: Row[]; onChange: (rows: Row[]) => void }) {
  const edit = (key: string, patch: Partial<Row>) => onChange(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const n = [...rows];
    const [x] = n.splice(i, 1);
    n.splice(i + by, 0, x);
    onChange(n);
  };
  return (
    <View>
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
              <IconBtn label={`Remove ${r.name || 'exercise'}`} onPress={() => onChange(rows.filter((x) => x.key !== r.key))}>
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
              <Segment
                label="What members record"
                options={MEASURES}
                value={r.measure}
                onChange={(m) => edit(r.key, { measure: m, lower_is_better: m === 'time' ? r.lower_is_better : false })}
                style={{ flex: 1 }}
              />
            </View>
            {r.measure === 'time' ? (
              <View style={st.exBottom}>
                <Small style={{ flex: 1 }}>A best time is</Small>
                <Segment
                  label="A best time is"
                  options={[
                    { value: false, label: 'Longer' },
                    { value: true, label: 'Faster' },
                  ]}
                  value={r.lower_is_better}
                  onChange={(v) => edit(r.key, { lower_is_better: v })}
                  style={{ width: 168 }}
                />
              </View>
            ) : null}
          </View>
        ))}
      </View>
      <Pressable accessibilityRole="button" onPress={() => onChange([...rows, blankRow()])} style={({ pressed }) => [st.add, pressed && { opacity: 0.7 }]}>
        <PlusIcon color={colors.hot} size={20} />
        <Text style={st.addText}>Add exercise</Text>
      </Pressable>
    </View>
  );
}

export function Segment<T extends string | boolean>({ label, options, value, onChange, style }: { label: string; options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; style?: object }) {
  return (
    <View style={[st.seg, style]} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => onChange(o.value)} style={[st.segBtn, on && st.segOn]}>
            <Text style={[st.segText, on && { color: colors.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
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

// a camera outline, drawn like the other icons
function CameraIcon({ color, size = 24 }: { color: string; size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={7} width={18} height={13} rx={3} stroke={color} strokeWidth={2} strokeLinejoin="round" />
      <Path d="M8 7l1.5-3h5L16 7" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <Circle cx={12} cy={13.5} r={3.5} stroke={color} strokeWidth={2} />
    </Svg>
  );
}

// "Scan the whiteboard": take or choose a photo, AI reads it, the result comes back as a draft
export function ScanBoard({
  sessionId,
  onResult,
  title = 'Scan the whiteboard',
  sub = 'Take a photo of the board and we’ll fill in the exercises for you to check.',
}: {
  sessionId: string;
  onResult: (r: { exercises: ExerciseDraft[]; notes: string }) => void;
  title?: string;
  sub?: string;
}) {
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function scan() {
    setErr('');
    try {
      const photo = await pickPhoto();
      if (!photo) return;
      setPreview(photo.previewUri);
      setBusy(true);
      const r = await scanWorkout(sessionId, photo);
      setBusy(false);
      setPreview(null);
      onResult(r);
    } catch (e) {
      setBusy(false);
      setErr(friendlyError(e));
    }
  }

  if (busy && preview) {
    return (
      <View style={st.scanCard} accessibilityLiveRegion="polite" accessibilityLabel="Reading the board">
        <Image source={{ uri: preview }} style={st.thumb} resizeMode="cover" accessibilityIgnoresInvertColors />
        <View style={{ flex: 1, gap: 8 }}>
          <Text style={st.scanTitle}>Reading the board…</Text>
          <Small>This takes a few seconds.</Small>
          <ProgressSweep />
        </View>
      </View>
    );
  }

  return (
    <View style={{ gap: 6 }}>
      <Pressable accessibilityRole="button" accessibilityHint={sub} onPress={scan} style={({ pressed }) => [st.scanCard, st.scanIdle, pressed && { opacity: 0.75 }]}>
        <View style={st.camera}>
          <CameraIcon color={colors.ink} size={24} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={st.scanTitle}>{title}</Text>
          <Small>{sub}</Small>
        </View>
      </Pressable>
      <ErrorText>{err}</ErrorText>
    </View>
  );
}

// a short pink bar sliding along a track while the photo is read (still when Reduce Motion is on)
function ProgressSweep() {
  const [x] = useState(() => new Animated.Value(0));
  const [w, setW] = useState(0);
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((still) => {
        if (still) return;
        loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: Platform.OS !== 'web' }));
        loop.start();
      });
    return () => loop?.stop();
  }, [x]);
  const tx = useMemo(() => x.interpolate({ inputRange: [0, 1], outputRange: [-0.35 * w, w] }), [x, w]);
  return (
    <View style={st.track} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w ? <Animated.View style={[st.bar, { width: w * 0.35, transform: [{ translateX: tx }] }]} /> : null}
    </View>
  );
}

const st = StyleSheet.create({
  ex: { backgroundColor: colors.card, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, padding: 10, gap: 8 },
  exTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  num: { width: 30, textAlign: 'center', fontFamily: fonts.display, fontSize: 18, color: colors.hot },
  name: { flex: 1, minWidth: 0, height: 44, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 12, fontFamily: fonts.bodySemi, fontSize: 16 },
  exBottom: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 34 },
  target: { width: 92, height: 40, borderRadius: 10, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 10, fontFamily: fonts.body, fontSize: 15 },
  seg: { flexDirection: 'row', height: 40, padding: 2, borderRadius: 10, backgroundColor: colors.ink2 },
  segBtn: { flex: 1, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.dim },
  segText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text2 },
  iconBtn: { width: 36, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, height: 52, marginTop: 10, borderRadius: radius.card, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.line },
  addText: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.hot },
  scanCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: radius.card, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.card },
  scanIdle: { borderWidth: 1.5, borderColor: colors.pink, backgroundColor: colors.pinkSoft },
  camera: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' },
  scanTitle: { fontFamily: fonts.bodyBold, fontSize: 16, color: colors.text },
  thumb: { width: 64, height: 64, borderRadius: 10, backgroundColor: colors.ink2 },
  track: { height: 4, borderRadius: 2, backgroundColor: colors.dim, overflow: 'hidden' },
  bar: { height: 4, borderRadius: 2, backgroundColor: colors.hot },
});
