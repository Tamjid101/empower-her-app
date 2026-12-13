import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { BookingTerms, type TermsKind } from '../../components/BookingTerms';
import { spotsPill, statusPill } from '../../components/ClassRow';
import { TickIcon } from '../../components/icons';
import { Body, Button, Card, ErrorText, Loading, Seats, Small } from '../../components/ui';
import {
  bookClass,
  cancelBooking,
  friendlyError,
  getClass,
  getSettings,
  listClasses,
  minutesText,
  payForClass,
  releaseHold,
  rescheduleBooking,
  type ClassItem,
  type Settings,
} from '../../lib/api';
import { addToCalendar, isInCalendar, removeFromCalendar } from '../../lib/calendar';
import { dateLong, dateMedium, pounds, relativeDay, time } from '../../lib/format';
import { useSession } from '../../lib/session';
import { colors, fonts } from '../../theme';

type Done = { kind: 'booked' | 'waitlist' | 'cancelled' | 'moved' | 'paying'; refunded?: boolean; position?: number | null };

export default function ClassSheet() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { changed } = useSession();
  const [c, setC] = useState<ClassItem | null | undefined>(undefined);
  const [windowHours, setWindowHours] = useState(24);
  const [price, setPrice] = useState(0);
  const [rules, setRules] = useState<Settings | null>(null);
  // the booking waiting on "I agree" in the terms pop-up
  const [terms, setTerms] = useState<{ kind: TermsKind; go: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [moving, setMoving] = useState<ClassItem[] | null>(null);
  const [inCal, setInCal] = useState(false);

  const load = useCallback(async () => {
    try {
      const row = await getClass(id);
      setC(row);
      if (row?.my_booking_id) setInCal(await isInCalendar(row.my_booking_id));
    } catch (e) {
      setErr(friendlyError(e));
      setC(null);
    }
  }, [id]);

  useEffect(() => {
    load();
    getSettings()
      .then((s) => {
        setWindowHours(s.cancel_window_hours);
        setPrice(s.payg_price_pence);
        setRules(s);
      })
      .catch(() => {});
  }, [load]);

  if (c === undefined) return <Loading />;
  if (c === null)
    return (
      <View style={st.wrap}>
        <Body>This class couldn’t be found.</Body>
        <ErrorText>{err}</ErrorText>
      </View>
    );

  const start = new Date(c.starts_at);
  const started = start.getTime() <= Date.now();
  const left = c.capacity - c.seats_taken;
  const lateCancel = start.getTime() - Date.now() < windowHours * 3600000;
  const credits = c.my_usable_credits; // credits still valid on the class date
  const heldUntil = c.my_hold_until ? new Date(c.my_hold_until) : null;
  const offer = minutesText(rules?.waitlist_offer_minutes ?? 120);

  async function run(fn: () => Promise<Done>) {
    setBusy(true);
    setErr('');
    try {
      const r = await fn();
      if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setDone(r);
      changed();
      await load();
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(false);
  }

  const book = () =>
    run(async () => {
      const b = await bookClass(c.session_id);
      return { kind: b.status === 'waitlist' ? 'waitlist' : 'booked' };
    });

  // pay as you go: a space is held while she pays on Stripe's page, then the payment books it
  const pay = () =>
    run(async () => {
      const url = await payForClass(c.session_id);
      await WebBrowser.openAuthSessionAsync(url, 'empowerher://');
      for (let i = 0; i < 6; i++) {
        const row = await getClass(c.session_id);
        if (row?.my_status === 'booked') return { kind: 'booked' };
        if (row?.my_status === 'waitlist') return { kind: 'waitlist' };
        await new Promise((r) => setTimeout(r, 1500));
      }
      return { kind: 'paying' };
    });

  const agreeThen = (kind: TermsKind, go: () => void) => () => setTerms({ kind, go });

  const decline = () =>
    run(async () => {
      await releaseHold(c.session_id);
      router.back();
      return { kind: 'cancelled', refunded: true };
    });

  const cancel = () =>
    run(async () => {
      const r = await cancelBooking(c.my_booking_id!);
      await removeFromCalendar(c.my_booking_id!).catch(() => {});
      return { kind: 'cancelled', refunded: r.credit_refunded || c.my_status === 'waitlist' };
    });

  async function showMoveOptions() {
    setErr('');
    try {
      const all = await listClasses(new Date(), new Date(Date.now() + 14 * 86400000));
      setMoving(all.filter((x) => x.session_id !== c!.session_id && !x.cancelled && !x.my_status?.match(/booked|waitlist/)));
    } catch (e) {
      setErr(friendlyError(e));
    }
  }

  const moveTo = (target: ClassItem) =>
    run(async () => {
      await removeFromCalendar(c.my_booking_id!).catch(() => {});
      await rescheduleBooking(c.my_booking_id!, target.session_id);
      setMoving(null);
      router.setParams({ id: target.session_id });
      return { kind: 'moved' };
    });

  async function calendar() {
    if (!c?.my_booking_id) return;
    if (inCal) {
      await removeFromCalendar(c.my_booking_id);
      setInCal(false);
      return;
    }
    const r = await addToCalendar({
      bookingId: c.my_booking_id,
      title: `${c.class_name} · Empower Her`,
      start,
      minutes: c.duration_min,
      location: c.venue_address || c.location,
    }).catch(() => 'unavailable' as const);
    if (r === 'added') setInCal(true);
    else if (r === 'denied') setErr('Allow calendar access in your phone settings to add classes.');
    else setErr("Your calendar isn't available on this device.");
  }

  // ---------- after an action ----------
  if (done) {
    const title = {
      booked: "You're booked in!",
      waitlist: "You're on the waiting list",
      cancelled: 'Booking cancelled',
      moved: 'Booking moved',
      paying: 'Payment on its way',
    }[done.kind];
    const text = {
      booked: `See you on the mat. We'll remind you before class.`,
      waitlist: `You're #${c.my_waitlist_position ?? '?'} in line. If a space opens we'll let you know, and you'll have ${offer} to accept it. Nothing is taken unless you do.`,
      cancelled: done.refunded ? 'Your credit is back in your account.' : `This was within ${windowHours} hours of class, so the credit isn't refunded.`,
      moved: "You're now booked into the new class.",
      paying: "If you finished paying, we'll book you in within a minute and send you a confirmation. If you closed the page, nothing was taken.",
    }[done.kind];
    return (
      <ScrollView contentContainerStyle={[st.wrap, { alignItems: 'center' }]}>
        {done.kind !== 'cancelled' && done.kind !== 'paying' ? <TickIcon color={colors.pink} /> : null}
        <Text style={[st.title, { textAlign: 'center', marginTop: 12 }]}>{title}</Text>
        <Body muted style={{ textAlign: 'center', marginBottom: 16 }}>{text}</Body>
        <Card style={st.ticket}>
          <View style={{ flex: 1 }}>
            <Text style={st.ticketName}>{c.class_name}</Text>
            <Small>{relativeDay(start)} · {time(start)} · {c.trainer_name ?? 'Empower Her'}</Small>
          </View>
          {statusPill(c.my_status === 'cancelled' ? 'cancelled' : c.my_status, { position: c.my_waitlist_position })}
        </Card>
        {(done.kind === 'booked' || done.kind === 'moved') && Platform.OS !== 'web' ? (
          <Button kind="ghost" title={inCal ? 'Added to your calendar ✓' : 'Add to my calendar'} onPress={calendar} style={st.full} />
        ) : null}
        <Button title="Done" onPress={() => router.back()} style={st.full} />
        <ErrorText>{err}</ErrorText>
      </ScrollView>
    );
  }

  // ---------- choosing a class to move to ----------
  if (moving) {
    return (
      <ScrollView contentContainerStyle={st.wrap}>
        <Text style={st.title}>Move to another class</Text>
        <Body muted style={{ marginBottom: 12 }}>
          {lateCancel
            ? `This class is less than ${windowHours} hours away, so moving it counts as a late cancel and uses a new credit.`
            : 'Moving is free: your credit moves with you.'}
        </Body>
        {moving.map((x) => {
          const d = new Date(x.starts_at);
          return (
            <Pressable key={x.session_id} style={st.moveRow} onPress={() => moveTo(x)} disabled={busy}>
              <View style={[st.bar, { backgroundColor: x.colour }]} />
              <View style={{ flex: 1 }}>
                <Text style={st.ticketName}>{x.class_name}</Text>
                <Small>{dateMedium(d)} · {time(d)}</Small>
              </View>
              {spotsPill(x)}
            </Pressable>
          );
        })}
        <Button kind="ghost" title="Keep my booking" onPress={() => setMoving(null)} style={st.full} />
        <ErrorText>{err}</ErrorText>
      </ScrollView>
    );
  }

  // ---------- details ----------
  const isBooked = c.my_status === 'booked';
  const isWait = c.my_status === 'waitlist';
  return (
    <ScrollView contentContainerStyle={st.wrap}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={[st.dot, { backgroundColor: c.colour }]} />
        <Small>{c.class_name.split(' ')[0]} · {relativeDay(start)}</Small>
      </View>
      <Text style={st.title}>{c.class_name}</Text>
      <View style={{ marginBottom: 10 }}>
        {statusPill(c.my_status === 'cancelled' ? null : c.my_status, {
          position: c.my_waitlist_position,
          checkedIn: c.my_checked_in,
          classCancelled: c.cancelled,
        })}
      </View>
      {c.description ? <Body muted style={{ marginBottom: 16 }}>{c.description}</Body> : null}

      <View style={st.grid}>
        <Cell big={time(start)} label={dateLong(start)} />
        <Cell big={`${c.duration_min} min`} label="duration" />
        <Cell big={c.trainer_name ?? 'Empower Her'} label="coach" />
        <Cell big={c.credits_cost === 1 ? '1 credit' : `${c.credits_cost} credits`} label={`you have ${credits}`} />
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 }}>
        <Seats taken={c.seats_taken} capacity={c.capacity} size={12} />
        <Small>
          {left > 0 ? `${left} of ${c.capacity} spots left` : `Full${c.waitlist_count ? ` · ${c.waitlist_count} on the waiting list` : ''}`}
        </Small>
      </View>

      {c.cancelled ? (
        <Body muted>This class has been cancelled. Any credit used has been refunded.</Body>
      ) : started ? (
        <Body muted>This class has {isBooked ? 'started' : 'finished'}.</Body>
      ) : isBooked ? (
        confirmCancel ? (
          <Card style={{ borderColor: lateCancel ? 'rgba(255,99,99,0.5)' : colors.line }}>
            <Text style={st.ticketName}>Cancel this booking?</Text>
            <Body muted style={{ marginVertical: 8 }}>
              {lateCancel
                ? `It's less than ${windowHours} hours until class, so you won't get this credit back.`
                : 'Your credit will go straight back into your account.'}
            </Body>
            <Button kind="danger" title="Yes, cancel" onPress={cancel} loading={busy} />
            <Button kind="ghost" title="Keep my booking" onPress={() => setConfirmCancel(false)} style={{ marginTop: 10 }} />
          </Card>
        ) : (
          <View style={{ gap: 10 }}>
            {Platform.OS !== 'web' ? (
              <Button kind="ghost" title={inCal ? 'Remove from my calendar' : 'Add to my calendar'} onPress={calendar} />
            ) : null}
            <Button kind="ghost" title="Move to another class" onPress={showMoveOptions} />
            <Button kind="ghost" title="Cancel booking" onPress={() => setConfirmCancel(true)} />
            <Small style={{ textAlign: 'center' }}>Cancel up to {windowHours} hours before to get your credit back.</Small>
          </View>
        )
      ) : heldUntil ? (
        <Card style={{ gap: 10, borderColor: colors.pink }}>
          <Text style={st.ticketName}>A space is yours if you want it</Text>
          <Body muted>
            We’re holding it for you until {time(heldUntil)}.{' '}
            {credits >= c.credits_cost ? `Accept it to book with ${c.credits_cost === 1 ? 'a credit' : `${c.credits_cost} credits`}.` : `Pay ${pounds(price)} to book it.`} If you don’t
            answer by then, it goes to the next person.
          </Body>
          {credits >= c.credits_cost ? <Button title="Accept and book" onPress={agreeThen('credit', book)} loading={busy} /> : null}
          {price > 0 ? (
            <Button kind={credits >= c.credits_cost ? 'ghost' : undefined} title={`Pay ${pounds(price)} and book`} onPress={agreeThen('pay', pay)} loading={busy} />
          ) : null}
          <Button kind="ghost" title="I can’t make it" onPress={decline} disabled={busy} />
        </Card>
      ) : isWait ? (
        <View style={{ gap: 10 }}>
          <Body muted>
            You’re #{c.my_waitlist_position} on the waiting list. If a space opens we’ll let you know, and you’ll have {offer} to accept
            it. Nothing is taken unless you do.
          </Body>
          <Button kind="ghost" title="Leave waiting list" onPress={cancel} loading={busy} />
        </View>
      ) : left <= 0 ? (
        <View style={{ gap: 10 }}>
          <Button title="Join waiting list" onPress={agreeThen('waitlist', book)} loading={busy} style={{ backgroundColor: '#6b4fd1' }} />
          <Small style={{ textAlign: 'center' }}>
            If a space opens you’ll have {offer} to accept it. Nothing is taken unless you do.
          </Small>
        </View>
      ) : credits < c.credits_cost ? (
        <View style={{ gap: 10 }}>
          {price > 0 ? <Button title={`Pay ${pounds(price)} and book`} onPress={agreeThen('pay', pay)} loading={busy} /> : null}
          <Button kind="ghost" title="See memberships" onPress={() => router.push('/membership')} />
          <Small style={{ textAlign: 'center' }}>
            {price > 0 ? 'Pay as you go by card. Members book with credits instead.' : 'You don’t have a credit for this class.'}
          </Small>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          <Button title="Confirm booking" onPress={agreeThen('credit', book)} loading={busy} />
          <Small style={{ textAlign: 'center' }}>
            Uses {c.credits_cost} of your {credits} credits · {credits - c.credits_cost} left after this
          </Small>
        </View>
      )}
      <ErrorText>{err}</ErrorText>
      <BookingTerms
        kind={terms?.kind ?? null}
        rules={rules}
        onClose={() => setTerms(null)}
        onAgree={() => {
          const go = terms?.go;
          setTerms(null);
          go?.();
        }}
      />
    </ScrollView>
  );
}

const Cell = ({ big, label }: { big: string; label: string }) => (
  <View style={st.cell}>
    <Text style={st.cellBig} numberOfLines={1}>{big}</Text>
    <Small>{label}</Small>
  </View>
);

const st = StyleSheet.create({
  wrap: { padding: 20, paddingTop: 24, paddingBottom: 48 },
  title: { fontFamily: fonts.display, fontSize: 28, lineHeight: 30, color: colors.text, marginVertical: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  cell: { width: '48%', flexGrow: 1, backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 16, padding: 12 },
  cellBig: { fontFamily: fonts.displayBold, fontSize: 16, color: colors.text },
  ticket: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%', borderStyle: 'dashed', borderColor: 'rgba(228,31,144,0.5)' },
  ticketName: { fontFamily: fonts.displayBold, fontSize: 16, color: colors.text },
  full: { width: '100%', marginTop: 12 },
  moveRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.line,
    marginBottom: 8,
  },
  bar: { width: 4, alignSelf: 'stretch', borderRadius: 4 },
});
