import { router } from 'expo-router';
import { type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts } from '../theme';
import { H1, Small } from './ui';

export function AdminHeader({ title, right }: { title: string; right?: ReactNode }) {
  return (
    <View style={a.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => (router.canGoBack() ? router.back() : router.replace('/admin'))} style={a.back}>
        <Text style={{ color: colors.text, fontSize: 22, lineHeight: 24 }}>‹</Text>
      </Pressable>
      <H1 style={{ fontSize: 26, flex: 1 }}>{title}</H1>
      {right}
    </View>
  );
}

export function Field({ label, hint, ...props }: TextInputProps & { label: string; hint?: string }) {
  return (
    <View style={{ gap: 6, flex: props.multiline ? undefined : 1 }}>
      <Small>{label}</Small>
      <TextInput placeholderTextColor={colors.text3} {...props} style={[a.input, props.multiline && { height: 96, paddingTop: 12, textAlignVertical: 'top' }, props.style]} />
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
            <Text style={[a.chipText, on && { color: '#fff' }]}>{o.label}</Text>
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
  page: { padding: 18, paddingBottom: 64, width: '100%', maxWidth: 900, alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingTop: 10, paddingBottom: 10, width: '100%', maxWidth: 900, alignSelf: 'center' },
  back: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  input: { height: 48, borderRadius: 14, backgroundColor: colors.ink2, borderWidth: 1, borderColor: colors.line, color: colors.text, paddingHorizontal: 14, fontFamily: fonts.body, fontSize: 16 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 14, height: 36, borderRadius: 18, justifyContent: 'center', backgroundColor: colors.card2, borderWidth: 1, borderColor: colors.line },
  chipOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  chipText: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
  stat: { flexGrow: 1, flexBasis: 140, backgroundColor: colors.card, borderRadius: 20, borderWidth: 1, borderColor: colors.line, padding: 14 },
  statN: { fontFamily: fonts.display, fontSize: 28, color: colors.text },
  section: { fontFamily: fonts.displayBold, fontSize: 18, color: colors.text, marginTop: 26, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.line },
  rowTitle: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.text },
  list: { backgroundColor: colors.card, borderRadius: 22, borderWidth: 1, borderColor: colors.line, overflow: 'hidden' },
});
