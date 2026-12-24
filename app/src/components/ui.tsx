import React, { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { BookingStatus } from '../lib/api';
import Svg, { Path } from 'react-native-svg';
import { colors, fonts, radius } from '../theme';

export function H1({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.h1, style]}>{children}</Text>;
}
export function H2({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.h2, style]}>{children}</Text>;
}
export function Body({ children, style, muted }: { children: ReactNode; style?: StyleProp<TextStyle>; muted?: boolean }) {
  return <Text style={[s.body, muted && { color: colors.text2 }, style]}>{children}</Text>;
}
export function Small({ children, style, numberOfLines }: { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number }) {
  return <Text style={[s.small, style]} numberOfLines={numberOfLines}>{children}</Text>;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

type BtnProps = Omit<PressableProps, 'style' | 'children'> & {
  title: string;
  kind?: 'primary' | 'ghost' | 'ok' | 'danger';
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
};
export function Button({ title, kind = 'primary', loading, disabled, style, ...rest }: BtnProps) {
  // primary: solid pink; ghost: outlined; ok: outlined green; danger: outlined pink
  const bg = { primary: colors.pink, ghost: 'transparent', ok: 'transparent', danger: 'transparent' }[kind];
  const border = { primary: colors.pink, ghost: 'rgba(244,239,234,0.35)', ok: 'rgba(142,240,184,0.5)', danger: colors.pink }[kind];
  const fg = { primary: colors.ink, ghost: colors.text, ok: colors.green, danger: colors.hot }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, borderColor: border, opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
      {...rest}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

const PILL: Record<string, { bg: string; fg: string; label: string }> = {
  booked: { bg: colors.hot, fg: colors.ink, label: 'Booked' },
  checked: { bg: colors.greenSoft, fg: colors.green, label: 'Checked in' },
  waitlist: { bg: colors.dim, fg: colors.text, label: 'Waitlist' },
  cancelled: { bg: colors.redSoft, fg: colors.red, label: 'Cancelled' },
  attended: { bg: colors.greenSoft, fg: colors.green, label: 'Attended' },
  no_show: { bg: colors.redSoft, fg: colors.red, label: 'Missed' },
  almost: { bg: colors.pinkSoft, fg: colors.hot, label: '' },
  full: { bg: colors.dim, fg: colors.text2, label: 'Full' },
  open: { bg: 'rgba(244,239,234,0.08)', fg: colors.text2, label: '' },
  classCancelled: { bg: colors.redSoft, fg: colors.red, label: 'Class cancelled' },
};

export function Pill({ kind, label }: { kind: keyof typeof PILL | BookingStatus; label?: string }) {
  const p = PILL[kind] ?? PILL.open;
  return (
    <View style={[s.pill, { backgroundColor: p.bg }]}>
      <View style={[s.dot, { backgroundColor: p.fg }]} />
      <Text style={[s.pillText, { color: p.fg }]}>{label ?? p.label}</Text>
    </View>
  );
}

// spaces as upright bars, like plates on a rack: light = free, dark = taken.
// Big classes are scaled to 10 bars so the row stays narrow.
export function Seats({ taken, capacity, height = 20, width = 5, gap = 2 }: { taken: number; capacity: number; height?: number; width?: number; gap?: number }) {
  const left = Math.max(0, capacity - taken);
  const n = Math.min(capacity, 10);
  const lit = capacity <= 10 ? left : Math.round((left / Math.max(1, capacity)) * n);
  return (
    <View style={{ flexDirection: 'row', gap }} accessible accessibilityLabel={`${left} of ${capacity} spaces left`}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ width, height, borderRadius: width > 8 ? 3 : 1.5, backgroundColor: i < lit ? colors.text : colors.dim }} />
      ))}
    </View>
  );
}

// credits as plates on a barbell. Pink plates expire soon; a dashed plate is the one just used.
export function Barbell({ plates, usedIndex }: { plates: { soon: boolean }[]; usedIndex?: number }) {
  const shown = plates.slice(0, 14);
  return (
    <View style={{ height: 48, flexDirection: 'row', alignItems: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={{ width: 10, height: 18, borderRadius: 2, backgroundColor: colors.bar }} />
      <View style={{ width: 6, height: 4, backgroundColor: colors.bar }} />
      <View style={{ flexDirection: 'row', gap: 3, alignItems: 'center' }}>
        {shown.map((p, i) =>
          i === usedIndex ? (
            <View key={i} style={{ width: 11, height: 44, borderRadius: 3, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.pink }} />
          ) : (
            <View key={i} style={{ width: 11, height: 44, borderRadius: 3, backgroundColor: p.soon ? colors.pink : colors.text }} />
          ),
        )}
      </View>
      <View style={{ flex: 1, height: 4, backgroundColor: colors.bar }} />
    </View>
  );
}

// a small grey heading above a section
export function Label({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.label, style]}>{children}</Text>;
}

// an uppercase heading with a pink rule running to the edge
export function RuleHeading({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 20 }, style]}>
      <Text style={s.rule}>{children}</Text>
      <View style={{ flex: 1, height: 2, backgroundColor: colors.pink }} />
    </View>
  );
}

// a warning or info box; "calm" is grey instead of pink
export function Note({ title, children, calm }: { title: string; children?: ReactNode; calm?: boolean }) {
  return (
    <View accessibilityRole="text" style={[s.note, calm && { borderColor: colors.dim, backgroundColor: colors.card }]}>
      <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" style={{ marginTop: 1 }}>
        <Path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" stroke={colors.hot} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
        <Path d="M12 9v4M12 17h.01" stroke={colors.hot} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </Svg>
      <View style={{ flex: 1 }}>
        <Text style={s.noteTitle}>{title}</Text>
        {children ? <Text style={s.noteText}>{children}</Text> : null}
      </View>
    </View>
  );
}

// label/value rows on a dark panel, like the class details
export function InfoTable({ rows }: { rows: { label: string; value: string; sub?: string }[] }) {
  return (
    <View style={{ borderRadius: radius.card, backgroundColor: colors.card }}>
      {rows.map((r, i) => (
        <View key={r.label} style={[s.infoRow, i < rows.length - 1 && { borderBottomWidth: 1, borderBottomColor: 'rgba(244,239,234,0.12)' }]}>
          <Text style={s.infoLabel}>{r.label}</Text>
          <View style={{ alignItems: 'flex-end', flexShrink: 1 }}>
            <Text style={s.infoValue}>{r.value}</Text>
            {r.sub ? <Text style={[s.small, { textAlign: 'right', marginTop: 2 }]}>{r.sub}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={[s.h2, { fontFamily: fonts.display, fontSize: 18, marginBottom: 4, textTransform: 'uppercase' }]}>{title}</Text>
      {children ? <Text style={[s.body, { color: colors.text2, textAlign: 'center' }]}>{children}</Text> : null}
    </View>
  );
}

export function Loading() {
  return (
    <View style={{ padding: 40, alignItems: 'center' }}>
      <ActivityIndicator color={colors.pink} />
    </View>
  );
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text style={[s.small, { color: colors.red, marginTop: 8 }]}>{children}</Text>;
}

export const s = StyleSheet.create({
  modalTitle: { flex: 1, fontFamily: fonts.displayBold, fontSize: 30, lineHeight: 36, color: colors.text, letterSpacing: -0.4, marginRight: 12 },
  fieldLabel: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.text2 },
  input: { height: 54, borderRadius: radius.card, backgroundColor: colors.card, borderWidth: 1.5, borderColor: colors.line, color: colors.text, paddingHorizontal: 16, fontFamily: fonts.body, fontSize: 17 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(244,239,234,0.08)', alignItems: 'center', justifyContent: 'center' },
  h1: { fontFamily: fonts.displayBold, fontSize: 30, lineHeight: 36, color: colors.text, letterSpacing: -0.4 },
  h2: { fontFamily: fonts.displayBold, fontSize: 17, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  small: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18, color: colors.text2 },
  label: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 20, color: colors.text2 },
  rule: { fontFamily: fonts.displayBold, fontSize: 14, lineHeight: 20, color: colors.text, textTransform: 'uppercase' },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  btn: { height: 54, borderRadius: radius.button, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18 },
  btnText: { fontFamily: fonts.bodyBold, fontSize: 17 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { fontFamily: fonts.bodyBold, fontSize: 13 },
  empty: {
    alignItems: 'center',
    padding: 26,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.line,
  },
  note: { flexDirection: 'row', gap: 12, padding: 14, paddingHorizontal: 16, borderRadius: radius.card, borderWidth: 1.5, borderColor: colors.pink, backgroundColor: 'rgba(228,31,144,0.10)' },
  noteTitle: { fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 20, color: colors.text, marginBottom: 2 },
  noteText: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 16, paddingVertical: 11, paddingHorizontal: 16 },
  infoLabel: { fontFamily: fonts.body, fontSize: 16, color: colors.text2 },
  infoValue: { fontFamily: fonts.bodySemi, fontSize: 16, color: colors.text, textAlign: 'right' },
});

// title bar for screens opened as modals: a title in the same style as the tab screens, and a 44pt close button
export function ModalHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 12, paddingTop: 12, paddingBottom: 6 }}>
      <Text accessibilityRole="header" style={s.modalTitle} numberOfLines={1} adjustsFontSizeToFit>
        {title}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={({ pressed }) => [s.close, pressed && { backgroundColor: 'rgba(244,239,234,0.16)' }]}>
        <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
          <Path d="M6 6l12 12M18 6 6 18" stroke={colors.text} strokeWidth={2.4} strokeLinecap="round" />
        </Svg>
      </Pressable>
    </View>
  );
}

// a labelled text field: the label sits above, so it never disappears while typing
export function Field({ label, style, ...rest }: React.ComponentProps<typeof TextInput> & { label: string }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.text3} selectionColor={colors.pink} style={[s.input, style]} {...rest} />
    </View>
  );
}

// a right-pointing chevron for rows that open another screen
export function Chevron({ color = colors.text2 }: { color?: string }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no">
      <Path d="m9 5 7 7-7 7" stroke={color} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

// pink count bubble for unread messages (nothing when 0)
export function CountBadge({ n, style }: { n: number; style?: StyleProp<ViewStyle> }) {
  if (n <= 0) return null;
  return (
    <View accessibilityLabel={`${n} unread`} style={[{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' }, style]}>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 11, color: '#fff' }}>{n > 99 ? '99+' : n}</Text>
    </View>
  );
}
