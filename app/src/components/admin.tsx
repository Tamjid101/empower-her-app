import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors, fonts, radius } from '../theme';
import { Small } from './ui';

export function AdminHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={a.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))}
        style={({ pressed }) => [a.back, pressed && { backgroundColor: 'rgba(244,239,234,0.16)' }]}
      >
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path d="m15 5-7 7 7 7" stroke={colors.text} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Pressable>
      <Text accessibilityRole="header" style={[a.title, title.length > 16 && { fontSize: 22, lineHeight: 26 }]} numberOfLines={2}>
        {title}
      </Text>
      {right}
    </View>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6, flex: props.multiline ? undefined : 1 }}>
      <Text style={a.label}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.text3} selectionColor={colors.pink} {...props} style={[a.input, props.multiline && { height: 96, paddingTop: 12, textAlignVertical: 'top' }, props.style]} />
      {hint ? <Small style={{ color: colors.text3 }}>{hint}</Small> : null}
    </View>
  );
}

export function Choice<T extends string | number | null>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={a.choices}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={String(o.value)} onPress={() => onChange(o.value)} style={[a.chip, on && a.chipOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
            <Text style={[a.chipText, on && { color: colors.ink }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Stat({ n, label, tone }: { n: string | number; label: string; tone?: string }) {
  return (
    <View style={a.stat}>
      <Text style={[a.statN, tone ? { color: tone } : null]} numberOfLines={1} adjustsFontSizeToFit>
        {n}
      </Text>
      <Small>{label}</Small>
    </View>
  );
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const a = StyleSheet.create({
  page: { padding: 20, paddingBottom: 64, width: '100%', maxWidth: 900, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, width: '100%', maxWidth: 900, alignSelf: 'center' },
  title: { flex: 1, fontFamily: fonts.displayBold, fontSize: 28, lineHeight: 34, letterSpacing: -0.4, color: colors.text },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(244,239,234,0.08)', alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
  input: { height: 50, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.line, color: colors.text, paddingHorizontal: 14, fontFamily: fonts.body, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, minHeight: 40, borderRadius: 20, justifyContent: 'center', backgroundColor: 'transparent', borderWidth: 1.5, borderColor: 'rgba(244,239,234,0.25)' },
  chipOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text },
  stat: { flexGrow: 1, flexBasis: 140, backgroundColor: colors.card, borderRadius: radius.card, padding: 14 },
  statN: { fontFamily: fonts.display, fontSize: 30, color: colors.text },
  section: { fontFamily: fonts.display, fontSize: 16, lineHeight: 22, color: colors.text, textTransform: 'uppercase', marginTop: 28, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  list: { backgroundColor: colors.card, borderRadius: radius.card, overflow: 'hidden' },
});
