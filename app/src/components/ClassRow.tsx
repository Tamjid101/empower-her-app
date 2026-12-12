import { router } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { BookingStatus, ClassItem } from '../lib/api';
import { relativeDay, time } from '../lib/format';
import { colors, fonts, radius } from '../theme';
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
};

export function ClassRow(p: Props) {
  const d = new Date(p.startsAt);
  const held = !p.status && p.heldUntil && !p.classCancelled ? <Pill kind="almost" label="Held for you" /> : null;
  const pill =
    held ??
    statusPill(p.status ?? null, { position: p.waitlistPosition, classCancelled: p.classCancelled }) ??
    (p.capacity != null && p.seatsTaken != null ? spotsPill({ capacity: p.capacity, seats_taken: p.seatsTaken }) : null);
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/class/[id]', params: { id: p.id } })}
      style={({ pressed }) => [st.row, p.faded && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.985 }] }]}
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${relativeDay(d)} at ${time(d)}`}
    >
      <View style={st.time}>
        <Text style={st.timeBig}>{time(d)}</Text>
        <Text style={st.timeSmall}>{p.showDate ? relativeDay(d) : `${p.durationMin} min`}</Text>
      </View>
      <View style={[st.bar, { backgroundColor: p.colour }]} />
      <View style={{ flex: 1 }}>
        <Text style={st.name}>{p.name}</Text>
        <Text style={st.sub}>{p.trainer ?? 'Empower Her'} · Woodford studio</Text>
      </View>
      <View style={st.side}>
        {pill}
        {p.capacity != null && p.seatsTaken != null && !p.status ? <Seats taken={p.seatsTaken} capacity={p.capacity} /> : null}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 14,
    borderRadius: radius.card,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 10,
  },
  time: { width: 58, alignItems: 'center' },
  timeBig: { fontFamily: fonts.display, fontSize: 20, color: colors.text },
  timeSmall: { fontFamily: fonts.bodyMedium, fontSize: 12, color: colors.text3, marginTop: 2, textAlign: 'center' },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 4 },
  name: { fontFamily: fonts.displayBold, fontSize: 16, color: colors.text },
  sub: { fontFamily: fonts.body, fontSize: 13, color: colors.text2, marginTop: 2 },
  side: { alignItems: 'flex-end', gap: 8 },
});
