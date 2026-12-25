import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { bookingsOpenAt } from '../lib/api';
import { colors, fonts } from '../theme';
import { Small } from './ui';

// The launch countdown: until booking opens (Fatima sets the time in Settings), a big ticking
// clock. Shows nothing once it's open.
export function useLaunch() {
  const [openAt, setOpenAt] = useState<Date | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    bookingsOpenAt()
      .then((t) => setOpenAt(t ? new Date(t) : null))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!openAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [openAt]);
  const left = openAt ? openAt.getTime() - now : 0;
  return { openAt, left, before: left > 0 };
}

const pad = (n: number) => String(n).padStart(2, '0');
// "31st", "1st", "2nd", "3rd", "11th"...
const ordinal = (n: number) => {
  const t = n % 100;
  return `${n}${t >= 11 && t <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
};
const uk = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleString('en-GB', { timeZone: 'Europe/London', ...o });
// "midnight" (or "9:00") and "31st December" / "Thursday 31st December", in UK time
const openTime = (d: Date) => {
  const t = uk(d, { hour: '2-digit', minute: '2-digit', hour12: false });
  return t === '00:00' ? 'midnight' : t;
};
const openDay = (d: Date, weekday = false) =>
  `${weekday ? uk(d, { weekday: 'long' }) + ' ' : ''}${ordinal(Number(uk(d, { day: 'numeric' })))} ${uk(d, { month: 'long' })}`;
// "midnight on 31st December"
const openPhrase = (d: Date) => `${openTime(d)} on ${openDay(d)}`;
// "at midnight on Thursday 31st December"
export const launchWhen = (d: Date) => `at ${openTime(d)} on ${openDay(d, true)}`;

export function LaunchCountdown({ compact, note }: { compact?: boolean; note?: string }) {
  const { openAt, left, before } = useLaunch();
  if (!openAt || !before) return null;
  const s = Math.floor(left / 1000);
  const parts = [
    { n: Math.floor(s / 86400), l: 'days' },
    { n: Math.floor((s % 86400) / 3600), l: 'hours' },
    { n: Math.floor((s % 3600) / 60), l: 'mins' },
    { n: s % 60, l: 'secs' },
  ];
  if (compact) {
    return (
      <View style={{ backgroundColor: colors.pink, borderRadius: 14, padding: 14, gap: 4 }} accessibilityLabel={`Booking opens in ${parts[0].n} days`}>
        <Text style={{ fontFamily: fonts.display, fontSize: 13, letterSpacing: 1.2, color: colors.ink }}>BOOKING OPENS IN</Text>
        <Text style={{ fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.ink }}>
          {parts[0].n}d {pad(parts[1].n)}h {pad(parts[2].n)}m {pad(parts[3].n)}s
        </Text>
        <Text style={{ fontFamily: fonts.bodySemi, fontSize: 13, color: colors.ink }}>Get set up today, ready to book from {openPhrase(openAt)}.</Text>
      </View>
    );
  }
  return (
    <View style={{ backgroundColor: colors.pink, paddingHorizontal: 20, paddingVertical: 22, gap: 10 }} accessibilityLabel={`Booking opens in ${parts[0].n} days ${parts[1].n} hours`}>
      <Text style={{ fontFamily: fonts.display, fontSize: 15, letterSpacing: 1.5, color: colors.ink }}>BOOKING OPENS IN</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {parts.map((p) => (
          <View key={p.l} style={{ flex: 1, backgroundColor: colors.ink, borderRadius: 12, paddingVertical: 12, alignItems: 'center' }}>
            <Text style={{ fontFamily: fonts.display, fontSize: 38, lineHeight: 42, color: colors.text }}>{pad(p.n)}</Text>
            <Text style={{ fontFamily: fonts.bodySemi, fontSize: 12, color: colors.text2 }}>{p.l}</Text>
          </View>
        ))}
      </View>
      <Text style={{ fontFamily: fonts.bodyBold, fontSize: 16, color: colors.ink }}>You’re all signed up ✓</Text>
      <Small style={{ color: colors.ink }}>
        Booking opens {launchWhen(openAt)}. Come back then to book your first class 💪
        {note ? ` ${note}` : ''}
      </Small>
    </View>
  );
}
