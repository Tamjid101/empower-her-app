import { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type PressableProps,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import type { BookingStatus } from '../lib/api';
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
export function Small({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[s.small, style]}>{children}</Text>;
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
  const bg = { primary: colors.pink, ghost: 'rgba(255,255,255,0.08)', ok: '#1f3a2c', danger: colors.redSoft }[kind];
  const fg = { primary: '#fff', ghost: colors.text2, ok: colors.green, danger: colors.red }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        { backgroundColor: bg, opacity: disabled ? 0.5 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
      {...rest}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, { color: fg }]}>{title}</Text>}
    </Pressable>
  );
}

const PILL: Record<string, { bg: string; fg: string; label: string }> = {
  booked: { bg: colors.pinkSoft, fg: colors.hot, label: 'Booked' },
  checked: { bg: colors.greenSoft, fg: colors.green, label: 'Checked in' },
  waitlist: { bg: 'rgba(182,156,255,0.16)', fg: colors.lilac, label: 'Waitlist' },
  cancelled: { bg: colors.redSoft, fg: colors.red, label: 'Cancelled' },
  attended: { bg: colors.greenSoft, fg: colors.green, label: 'Attended' },
  no_show: { bg: colors.redSoft, fg: colors.red, label: 'Missed' },
  almost: { bg: 'rgba(255,209,102,0.15)', fg: colors.citrus, label: '' },
  full: { bg: 'rgba(255,255,255,0.08)', fg: colors.text2, label: 'Full' },
  open: { bg: 'rgba(255,255,255,0.06)', fg: colors.text2, label: '' },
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

export function Seats({ taken, capacity, size = 7 }: { taken: number; capacity: number; size?: number }) {
  return (
    <View style={{ flexDirection: 'row', gap: 3 }} accessibilityLabel={`${Math.max(0, capacity - taken)} of ${capacity} spots left`}>
      {Array.from({ length: capacity }, (_, i) => (
        <View
          key={i}
          style={{
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: i < taken ? colors.pink : 'rgba(255,255,255,0.14)',
          }}
        />
      ))}
    </View>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <Text style={[s.h2, { fontSize: 18, marginBottom: 4 }]}>{title}</Text>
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
  close: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center', justifyContent: 'center' },
  h1: { fontFamily: fonts.display, fontSize: 30, lineHeight: 32, color: colors.text, letterSpacing: -0.5 },
  h2: { fontFamily: fonts.displayBold, fontSize: 18, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  small: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18, color: colors.text2 },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
  },
  btn: { height: 52, borderRadius: radius.button, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
  btnText: { fontFamily: fonts.displayBold, fontSize: 16 },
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
    padding: 32,
    borderRadius: radius.card,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.line,
  },
});

// title bar for screens opened as modals
export function ModalHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingTop: 14, paddingBottom: 8 }}>
      <H1 style={{ fontSize: 26 }}>{title}</H1>
      <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12} style={s.close}>
        <Text style={{ color: colors.text, fontSize: 18, lineHeight: 20 }}>✕</Text>
      </Pressable>
    </View>
  );
}
