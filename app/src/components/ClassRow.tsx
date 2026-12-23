import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BookingStatus, ClassItem } from '../lib/api';
import { relativeDay, time } from '../lib/format';
import { colors, fonts } from '../theme';
import { Pill, Seats } from './ui';

export function statusPill(status: BookingStatus | null, opts: { position?: number | null; checkedIn?: boolean; classCancelled?: boolean }) {
  if (opts.classCancelled) return <Pill kind="classCancelled" />;
  if (status === 'booked') return opts.checkedIn ? <Pill kind="checked" /> : <Pill kind="booked" />;
  if (status === 'waitlist') return <Pill kind="waitlist" label={opts.position ? `Waitlist #${opts.position}` : 'Waitlist'} />;
  if (status) return <Pill kind={status} />;
  return null;
}

export function spotsPill(c: Pick<ClassItem, 'capacity' | 'seats_taken'>) {
  const left = c.capacity - c.seats_taken;
  if (left <= 0) return <Pill kind="full" />;
  if (left <= 2) return <Pill kind="almost" label={`${left} left`} />;
  return <Pill kind="open" label={`${left} spots`} />;
}

type Props = {
  id: string; // session id
  startsAt: string;
  name: string;
  colour: string;
  trainer: string | null;
  durationMin: number;
  showDate?: boolean;
  capacity?: number;
  seatsTaken?: number;
  status?: BookingStatus | null;
  waitlistPosition?: number | null;
  classCancelled?: boolean;
  heldUntil?: string | null; // a space held for her to pay for
  faded?: boolean;
  last?: boolean; // no line under the last row
  // picking several classes to book at once: a tick box instead of opening the class
  selectable?: boolean;
  selected?: boolean;
  onSelect?: () => void;
};

// what the right-hand side of a row says, in the poster style
function statusText(p: Props): { text: string; color: string } | null {
  if (p.classCancelled) return { text: 'Class cancelled', color: colors.red };
  if (!p.status && p.heldUntil) return { text: 'Held for you', color: colors.hot };
  switch (p.status) {
    case 'booked':
      return { text: 'Booked', color: colors.hot };
    case 'waitlist':
      return { text: p.waitlistPosition ? `#${p.waitlistPosition} in line` : 'Waitlist', color: colors.text };
    case 'cancelled':
      return { text: 'Cancelled', color: colors.text2 };
    case 'attended':
      return { text: 'Attended', color: colors.text2 };
    case 'no_show':
      return { text: 'Missed', color: colors.red };
  }
  if (p.capacity != null && p.seatsTaken != null) {
    const left = p.capacity - p.seatsTaken;
    return left <= 0 ? { text: 'Full', color: colors.text2 } : { text: `${left} left`, color: colors.text };
  }
  return null;
}

export function ClassRow(p: Props) {
  const d = new Date(p.startsAt);
  const status = statusText(p);
  const showSeats = p.capacity != null && p.seatsTaken != null && !p.classCancelled && p.status !== 'cancelled' && p.status !== 'attended' && p.status !== 'no_show';
  const struck = p.classCancelled || p.status === 'cancelled';
  return (
    <Pressable
      onPress={() => (p.onSelect ? p.onSelect() : router.push({ pathname: '/class/[id]', params: { id: p.id } }))}
      disabled={p.onSelect != null && !p.selectable}
      style={({ pressed }) => [st.row, p.last && { borderBottomWidth: 0 }, p.faded && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
      accessibilityRole={p.onSelect ? 'checkbox' : 'button'}
      accessibilityLabel={`${p.name}, ${relativeDay(d)} at ${time(d)}${status ? `, ${status.text}` : ''}`}
      accessibilityState={p.onSelect ? { checked: !!p.selected, disabled: !p.selectable } : undefined}
    >
      {p.onSelect ? (
        p.selectable ? (
          <View style={[st.tick, p.selected && st.tickOn]}>{p.selected ? <Text style={st.tickMark}>✓</Text> : null}</View>
        ) : (
          <View style={{ width: 26 }} />
        )
      ) : null}
      <Text style={st.time}>{time(d)}</Text>
      <View style={{ flex: 1 }}>
        <Text style={[st.name, struck && st.struck]}>{p.name}</Text>
        <Text style={st.sub}>
          {p.showDate ? `${relativeDay(d)} · ` : ''}
          {p.trainer ?? 'Empower Her'} · {p.durationMin} min
        </Text>
      </View>
      <View style={st.side}>
        {status ? <Text style={[st.status, { color: status.color }]}>{status.text}</Text> : null}
        {showSeats ? <Seats taken={p.seatsTaken!} capacity={p.capacity!} /> : null}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  tick: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.text3, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.pink, borderColor: colors.pink },
  tickMark: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.ink, marginTop: -1 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  time: { width: 62, fontFamily: fonts.displayBold, fontSize: 20, lineHeight: 24, color: colors.text, fontVariant: ['tabular-nums'] },
  name: { fontFamily: fonts.displayBold, fontSize: 15, lineHeight: 19, color: colors.text, textTransform: 'uppercase' },
  struck: { textDecorationLine: 'line-through', color: colors.text2 },
  sub: { fontFamily: fonts.body, fontSize: 13, color: colors.text2, marginTop: 2 },
  side: { alignItems: 'flex-end', gap: 4, minWidth: 64 },
  status: { fontFamily: fonts.displayBold, fontSize: 13, lineHeight: 18, textTransform: 'uppercase', textAlign: 'right' },
});
