import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { goBack, goHome } from '../../lib/nav';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BookingTerms, type TermsKind } from '../../components/BookingTerms';
import { launchWhen, useLaunch } from '../../components/LaunchCountdown';
import { spotsPill } from '../../components/ClassRow';
import { ClassFigure } from '../../components/Figures';
import { Body, Button, ErrorText, InfoTable, Loading, Note, Seats, Small } from '../../components/ui';
import {
  bookClass,
  cancelBooking,
  friendlyError,
  getClass,
  getSettings,
  getStrikes,
  listClasses,
  minutesText,
  openPaymentPage,
  payForClass,
  releaseHold,
  rescheduleBooking,
  type ClassItem,
  type Settings, myWorkout, progressOnFor, myCreditLots, nextMonthCredits, type CreditLot } from '../../lib/api';
import { addToCalendar, addToCalendarWeb, isInCalendar, removeFromCalendar } from '../../lib/calendar';
import { dateMedium, londonMonth, pounds, time } from '../../lib/format';
import { useSession } from '../../lib/session';
import { colors, fonts } from '../../theme';
import { empowerMe } from '../../lib/features';

type Done = { kind: 'booked' | 'waitlist' | 'cancelled' | 'moved' | 'paying'; refunded?: boolean; strike?: boolean; position?: number | null };

export default function ClassSheet() {
  const { id, payment } = useLocalSearchParams<{ id: string; payment?: string }>();
  const { changed, profile } = useSession();
  const [c, setC] = useState<ClassItem | null | undefined>(undefined);
  const [lots, setLots] = useState<CreditLot[] | null>(null);
  const [windowHours, setWindowHours] = useState(24);
  const [price, setPrice] = useState(0);
  const [rules, setRules] = useState<Settings | null>(null);
  // late cancellations she has already had this calendar month (the first one each month gets the credit back)
  const [lateThisMonth, setLateThisMonth] = useState(0);
  // before launch, members can look but not book (admins can)
  const launch = useLaunch();
  // the booking waiting on "I agree" in the terms pop-up
  const [terms, setTerms] = useState<{ kind: TermsKind; go: () => void } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState<Done | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [moving, setMoving] = useState<ClassItem[] | null>(null);
  const [inCal, setInCal] = useState(false);
  const [more, setMore] = useState(false);
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();

  const load = useCallback(async () => {
    try {
      const row = await getClass(id);
      setC(row);
      myCreditLots().then(setLots).catch(() => setLots([]));
      if (row?.my_booking_id) setInCal(await isInCalendar(row.my_booking_id));
    } catch (e) {
      setErr(friendlyError(e));
      setC(null);
    }
  }, [id]);

  // back from Stripe in the web app: wait for the payment to book the space
  useEffect(() => {
    if (payment !== 'success') return;
    let stop = false;
    (async () => {
      setDone({ kind: 'paying' });
      for (let i = 0; i < 8 && !stop; i++) {
        const row = await getClass(id).catch(() => null);
        if (row?.my_status === 'booked' || row?.my_status === 'waitlist') {
          setC(row);
          setDone({ kind: row.my_status === 'booked' ? 'booked' : 'waitlist', position: row.my_waitlist_position });
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
    })();
    return () => {
      stop = true;
    };
  }, [payment, id]);

  useEffect(() => {
    if (!profile?.id) return;
    const month = londonMonth();
    getStrikes(profile.id)
      .then((all) => setLateThisMonth(all.filter((x) => x.kind === 'late_cancel' && !x.removed_at && londonMonth(x.created_at) === month).length))
      .catch(() => {});
  }, [profile?.id]);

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

  // Empower Me: once the class has started, members who came can record their numbers
  const [workout, setWorkout] = useState<{ count: number; logged: boolean } | null>(null);
  const classStarted = c ? Date.parse(c.starts_at) <= Date.now() : false;
  const mine = c?.my_status === 'booked' || c?.my_status === 'attended';
  const progressOn = empowerMe() && progressOnFor(profile, rules);
  useEffect(() => {
    if (!classStarted || !mine || !progressOn || c?.cancelled) return;
    myWorkout(id)
      .then((w) => setWorkout({ count: w.length, logged: w.some((x) => x.value != null) }))
      .catch(() => {});
  }, [id, classStarted, mine, progressOn, c?.cancelled]);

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
  const strikeLeft = lateThisMonth < (rules?.late_cancel_free_per_month ?? 1);
  const credits = c.my_usable_credits; // credits she can use on the class date
  const ahead = nextMonthCredits(lots);
  const waitForNext = ahead && ahead.n >= c.credits_cost && new Date(ahead.from).getTime() > start.getTime() ? ahead : null;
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
      // after a move the screen shows the new class, loaded in moveTo (this load is for the old one)
      if (r.kind !== 'moved') await load();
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
      if (!(await openPaymentPage(url))) return { kind: 'paying' };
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
      goBack();
      return { kind: 'cancelled', refunded: true };
    });

  const cancel = () =>
    run(async () => {
      const r = await cancelBooking(c.my_booking_id!);
      await removeFromCalendar(c.my_booking_id!).catch(() => {});
      // a booked place cancelled late that still got its credit back = her strike for the month
      const strike = c.my_status === 'booked' && lateCancel && r.credit_refunded;
      return { kind: 'cancelled', refunded: r.credit_refunded || c.my_status === 'waitlist', strike };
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
      setC(await getClass(target.session_id));
      router.setParams({ id: target.session_id });
      return { kind: 'moved' };
    });

  async function calendar() {
    if (!c?.my_booking_id) return;
    if (Platform.OS === 'web') {
      addToCalendarWeb({ sessionId: c.session_id, title: `${c.class_name} · Empower Her`, start, minutes: c.duration_min, location: c.venue_address || c.location });
      return;
    }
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

  // ---------- after an action: a big pink poster ----------
  if (done) {
    const headline = {
      booked: 'You’re\nin.',
      waitlist: 'On the\nlist.',
      cancelled: 'Cancelled.',
      moved: 'Moved.',
      paying: 'Nearly\nthere.',
    }[done.kind];
    // the longest line must fit on one line at this screen width (Archivo Black is up to 0.71em a letter, plus a margin)
    const longest = Math.max(...headline.split('\n').map((l) => l.length));
    const headSize = Math.min(84, Math.floor((Math.min(width, 520) - 40) / (longest * 0.74)));
    const text = {
      booked: 'One step closer to a stronger you.\nWe will send you a reminder before class.',
      waitlist: `You’re #${c.my_waitlist_position ?? '?'} in line. If a space opens we’ll let you know, and you’ll have ${offer} to accept it. No credit is used unless you do.`,
      cancelled: done.refunded
        ? done.strike
          ? 'That’s your strike for this month, so your credit is back in your account.'
          : 'Your credit is back in your account.'
        : `You’d already had your strike this month, so the credit for this class is used.`,
      moved: 'You’re now booked into the new class.',
      paying: 'If you finished paying, we’ll book you in within a minute and send you a confirmation. If you closed the page, nothing was taken.',
    }[done.kind];
    return (
      <View style={{ flex: 1, backgroundColor: colors.ink }}>
        <ScrollView contentContainerStyle={{ paddingBottom: 24 }}>
          <View style={st.poster}>
            <Text style={[st.posterH, { fontSize: headSize, lineHeight: Math.round(headSize * 0.95) }]}>{headline}</Text>
            <Text style={st.posterName}>{c.class_name}</Text>
            <Text style={st.posterWhen}>
              {dateMedium(start)} at {time(start)} · {c.trainer_name ?? 'Empower Her'}
            </Text>
            <Text style={[st.posterWhen, { marginTop: 0 }]} numberOfLines={1}>
              {c.location}
            </Text>
          </View>
          <View style={{ padding: 20 }}>
            {text.includes('\n') ? (
              <>
                <Text style={[st.lead, { fontFamily: fonts.bodyBold }]}>{text.split('\n')[0]}</Text>
                <Text style={[st.lead, { fontSize: 15, lineHeight: 22, color: colors.text2, marginTop: 4 }]}>{text.split('\n')[1]}</Text>
              </>
            ) : (
              <Text style={st.lead}>{text}</Text>
            )}
            {done.kind === 'booked' || done.kind === 'moved' ? (
              <Text style={[st.lead, { marginTop: 14, color: colors.text2, fontSize: 15 }]}>
                You have {c.my_usable_credits} {c.my_usable_credits === 1 ? 'credit' : 'credits'} left.
              </Text>
            ) : null}
            <ErrorText>{err}</ErrorText>
          </View>
        </ScrollView>
        <View style={[st.bar, { paddingBottom: Math.max(20, insets.bottom + 8) }]}>
          {done.kind === 'booked' || done.kind === 'moved' ? (
            // the web app can't add it by itself, so this is the main button after booking
            <Button title={inCal ? 'Added to your calendar ✓' : 'Add to my calendar'} onPress={calendar} />
          ) : null}
          <Button kind={done.kind === 'booked' || done.kind === 'moved' ? 'ghost' : 'primary'} title="Done" onPress={goHome} />
        </View>
      </View>
    );
  }

  // ---------- choosing a class to move to ----------
  if (moving) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.ink }}>
        <ScrollView contentContainerStyle={st.wrap}>
          <Text style={st.title}>Move to another class</Text>
          <Body muted style={{ marginTop: 10, marginBottom: 12 }}>
            {lateCancel
              ? `This class is less than ${windowHours} hours away, so moving it counts as a late cancel and uses a new credit.`
              : 'Moving is free: your credit moves with you.'}
          </Body>
          {moving.map((x) => {
            const d = new Date(x.starts_at);
            return (
              <Pressable key={x.session_id} style={st.moveRow} onPress={() => moveTo(x)} disabled={busy} accessibilityRole="button">
                <Text style={st.moveTime}>{time(d)}</Text>
                <View style={{ flex: 1 }}>
                  <Text style={st.moveName}>{x.class_name}</Text>
                  <Small>{dateMedium(d)}</Small>
                </View>
                {spotsPill(x)}
              </Pressable>
            );
          })}
          <ErrorText>{err}</ErrorText>
        </ScrollView>
        <View style={[st.bar, { paddingBottom: Math.max(20, insets.bottom + 8) }]}>
          <Button kind="ghost" title="Keep my booking" onPress={() => setMoving(null)} />
        </View>
      </View>
    );
  }

  // ---------- details ----------
  const isBooked = c.my_status === 'booked';
  const isWait = c.my_status === 'waitlist';
  const cut = new Date(start.getTime() - windowHours * 3600000);
  const cutText = `${dateMedium(cut)}, ${time(cut)}`;
  // show the first two sentences, the rest behind "Read more"
  const sentences = (c.description || '').match(/[^.!?]+[.!?]+(\s|$)/g) ?? (c.description ? [c.description] : []);
  const short = sentences.slice(0, 2).join('').trim();
  const longer = sentences.slice(2).join('').trim();

  let note: React.ReactNode = null;
  let actions: React.ReactNode = null;
  if (c.cancelled) {
    note = <Note title="This class has been cancelled" calm>Any credit used has been refunded.</Note>;
  } else if (started) {
    note = <Note title={`This class has ${isBooked ? 'started' : 'finished'}`} calm />;
    if (workout && !workout.count && Date.now() - start.getTime() < 3 * 86400000) {
      note = (
        <Note title="Track today’s workout" calm>
          Fatima hasn’t added this class’s workout yet. Snap the whiteboard and it’s added for everyone who came.
        </Note>
      );
      actions = <Button kind="ghost" title="Snap the whiteboard" onPress={() => router.push({ pathname: '/workout/[id]', params: { id: c.session_id } })} />;
    }
    if (workout?.count) {
      note = (
        <Note title={workout.logged ? 'Your numbers are saved' : 'How did it go?'} calm>
          {workout.logged ? 'You can change them any time. Your bests are in Empower Me.' : 'Record your weights, reps or times and see if you’ve hit a new personal best.'}
        </Note>
      );
      actions = (
        <Button
          title={workout.logged ? 'Update my numbers' : 'Log your workout'}
          kind={workout.logged ? 'ghost' : 'primary'}
          onPress={() => router.push({ pathname: '/workout/[id]', params: { id: c.session_id } })}
        />
      );
    }
  } else if (isBooked) {
    if (confirmCancel) {
      note = lateCancel ? (
        strikeLeft ? (
          <Note title="Late cancellation">
            It’s less than {windowHours} hours until class. This will be your strike for this month, so your credit comes back. Any more late cancellations this month lose the class credit.
          </Note>
        ) : (
          <Note title="Too late for a refund">
            It’s less than {windowHours} hours until class and you’ve already had your strike this month, so if you cancel now the credit is used.
          </Note>
        )
      ) : (
        <Note title="Cancel this booking?" calm>Your credit goes straight back into your account.</Note>
      );
      actions = (
        <>
          <Button kind="danger" title={lateCancel ? (strikeLeft ? 'Cancel · uses your strike' : 'Cancel anyway · credit is used') : 'Yes, cancel'} onPress={cancel} loading={busy} />
          <Button kind="ghost" title="Keep my place" onPress={() => setConfirmCancel(false)} />
        </>
      );
    } else {
      note = lateCancel ? (
        <Note title={`Inside the ${windowHours}-hour window`} calm>
          {strikeLeft
            ? 'Cancelling now uses your one strike this month, and your credit comes back.'
            : 'You’ve had your strike this month, so cancelling now uses the credit.'}{' '}
          To move to another class, message the studio.
        </Note>
      ) : (
        <Note title={`Free to cancel until ${cutText}`} calm>You’ll get your credit back.</Note>
      );
      actions = (
        <>
          <Button kind="ghost" title={inCal ? 'Remove from calendar' : 'Add to calendar'} onPress={calendar} />
          {lateCancel ? (
            <Button kind="ghost" title="Cancel booking" onPress={() => setConfirmCancel(true)} />
          ) : (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button kind="ghost" title="Move" onPress={showMoveOptions} style={{ flex: 1 }} />
              <Button kind="ghost" title="Cancel booking" onPress={() => setConfirmCancel(true)} style={{ flex: 1.4 }} />
            </View>
          )}
        </>
      );
    }
  } else if (launch.before && profile?.role !== 'admin') {
    note = (
      <Note title={`Booking opens ${launch.openAt ? launchWhen(launch.openAt) : 'soon'}`} calm>
        You’re signed up, so you’re all set. Come back then to book this class.
      </Note>
    );
    actions = <Button title="Booking opens soon" disabled onPress={() => {}} />;
  } else if (heldUntil) {
    note = (
      <Note title={`A space is yours until ${time(heldUntil)}`}>
        {credits >= c.credits_cost
          ? `Accept it to book with ${c.credits_cost === 1 ? 'a credit' : `${c.credits_cost} credits`}.`
          : `Pay ${pounds(price)} to book it.`}{' '}
        If you don’t answer by then, it goes to the next person.
      </Note>
    );
    actions = (
      <>
        {credits >= c.credits_cost ? <Button title="Accept and book" onPress={agreeThen('credit', book)} loading={busy} /> : null}
        {price > 0 ? (
          <Button kind={credits >= c.credits_cost ? 'ghost' : 'primary'} title={`Pay ${pounds(price)} and book`} onPress={agreeThen('pay', pay)} loading={busy} />
        ) : null}
        <Button kind="ghost" title="I can’t make it" onPress={decline} disabled={busy} />
      </>
    );
  } else if (isWait) {
    note = (
      <Note title={`You’re #${c.my_waitlist_position} in line`} calm>
        If a space opens we’ll let you know, and you’ll have {offer} to accept it. No credit is used unless you do.
      </Note>
    );
    actions = <Button kind="ghost" title="Leave waitlist" onPress={cancel} loading={busy} />;
  } else if (left <= 0) {
    note = (
      <Note title="This class is full" calm>
        Join the waitlist for free. If a space opens you’ll have {offer} to accept it, and only then is a credit used.
      </Note>
    );
    actions = <Button title="Join waitlist · free" onPress={agreeThen('waitlist', book)} loading={busy} />;
  } else if (credits < c.credits_cost) {
    note = (
      <Note title={waitForNext ? `Your next month’s credits start ${dateMedium(new Date(waitForNext.from))}` : 'You don’t have a credit for this class'} calm>
        {waitForNext
          ? `They’re for classes from then. Going away next month? Ask the studio about Holiday Mode.${price > 0 ? ' Or pay as you go by card.' : ''}`
          : price > 0 ? 'Pay as you go by card, or choose a membership to book with credits.' : 'Choose a membership to get credits.'}
      </Note>
    );
    actions = (
      <>
        {price > 0 ? <Button title={`Pay ${pounds(price)} and book`} onPress={agreeThen('pay', pay)} loading={busy} /> : null}
        <Button kind="ghost" title="See memberships" onPress={() => router.push('/membership')} />
      </>
    );
  } else {
    note = (
      <Note title={`Cancel by ${cutText}`}>
        to get your credit back. After that, your first late cancellation each month is a strike and the credit still comes back; any more that month lose the credit.
      </Note>
    );
    actions = (
      <Button
        title={`Book · ${c.credits_cost === 1 ? '1 credit' : `${c.credits_cost} credits`}`}
        onPress={agreeThen('credit', book)}
        loading={busy}
      />
    );
  }

  const pill = c.cancelled ? null : isBooked ? (
    <Text style={[st.pill, { backgroundColor: c.my_checked_in ? colors.greenSoft : colors.hot, color: c.my_checked_in ? colors.green : colors.ink }]}>
      {c.my_checked_in ? 'Checked in' : 'You’re booked'}
    </Text>
  ) : isWait ? (
    <Text style={[st.pill, { backgroundColor: colors.dim, color: colors.text }]}>Waitlist · #{c.my_waitlist_position} in line</Text>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.ink }}>
      <ScrollView contentContainerStyle={st.wrap}>
        <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
          <Pressable onPress={() => goBack()} hitSlop={10} style={{ height: 44, justifyContent: 'center' }} accessibilityRole="button">
            <Text style={st.close}>Close</Text>
          </Pressable>
        </View>
        <Text style={[st.title, c.cancelled && { textDecorationLine: 'line-through', color: colors.text2 }]}>{c.class_name.replace(' & ', ' &\n')}</Text>
        <Text style={st.when}>
          {dateMedium(start)} · {time(start)} · {c.duration_min} min
        </Text>
        {pill ? <View style={{ flexDirection: 'row', marginTop: 12 }}>{pill}</View> : null}

        <View style={st.descRow}>
          <Text style={st.desc}>{short}</Text>
          <ClassFigure name={c.class_name} />
        </View>
        {longer ? (
          more ? (
            <Text style={[st.desc, { marginTop: 8 }]}>{longer}</Text>
          ) : (
            <Pressable onPress={() => setMore(true)} style={{ height: 36, justifyContent: 'center' }} accessibilityRole="button">
              <Text style={st.more}>Read more</Text>
            </Pressable>
          )
        ) : null}

        <View style={st.spots}>
          <Seats taken={c.seats_taken} capacity={c.capacity} height={48} width={12} gap={4} />
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={st.spotsN}>{left > 0 ? `${left} of ${c.capacity}` : 'Full'}</Text>
            <Small>{left > 0 ? 'spaces left' : c.waitlist_count ? `${c.waitlist_count} on the waitlist` : 'join the waitlist'}</Small>
          </View>
        </View>

        <View style={{ marginTop: 16 }}>
          <InfoTable
            rows={[
              { label: 'Coach', value: c.trainer_name ?? 'Empower Her' },
              { label: 'Venue', value: c.location, sub: c.venue_address ?? undefined },
              {
                label: 'Cost',
                value: c.credits_cost === 1 ? '1 credit' : `${c.credits_cost} credits`,
                sub: isBooked
                  ? 'Paid'
                  : isWait || left <= 0
                    ? 'Only if you get a space'
                    : credits >= c.credits_cost
                      ? `${credits} ${credits === 1 ? 'credit' : 'credits'} → ${credits - c.credits_cost} after booking`
                      : price > 0
                        ? `or ${pounds(price)} pay as you go`
                        : undefined,
              },
            ]}
          />
        </View>
        {note ? <View style={{ marginTop: 14 }}>{note}</View> : null}
        <ErrorText>{err}</ErrorText>
      </ScrollView>
      {actions ? <View style={[st.bar, { paddingBottom: Math.max(20, insets.bottom + 8) }]}>{actions}</View> : null}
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
    </View>
  );
}

const st = StyleSheet.create({
  wrap: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 32 },
  close: { fontFamily: fonts.bodySemi, fontSize: 17, color: colors.hot },
  title: { fontFamily: fonts.display, fontSize: 34, lineHeight: 36, color: colors.text, textTransform: 'uppercase', letterSpacing: -0.6 },
  when: { marginTop: 10, fontFamily: fonts.displayBold, fontSize: 17, lineHeight: 22, color: colors.hot, textTransform: 'uppercase' },
  pill: { overflow: 'hidden', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 14, fontFamily: fonts.bodyBold, fontSize: 14 },
  descRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 12, marginTop: 14 },
  desc: { flex: 1, fontFamily: fonts.body, fontSize: 15, lineHeight: 21, color: '#D4CDD6' },
  more: { fontFamily: fonts.bodySemi, fontSize: 15, color: colors.hot },
  spots: { marginTop: 14, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  spotsN: { fontFamily: fonts.display, fontSize: 30, lineHeight: 34, color: colors.text, textTransform: 'uppercase' },
  bar: { paddingHorizontal: 20, paddingTop: 12, gap: 10, borderTopWidth: 1, borderTopColor: 'rgba(244,239,234,0.12)', backgroundColor: colors.ink },
  poster: { backgroundColor: colors.pink, paddingHorizontal: 20, paddingTop: 56, paddingBottom: 24 },
  posterH: { fontFamily: fonts.display, fontSize: 84, lineHeight: 80, color: colors.ink, textTransform: 'uppercase', letterSpacing: -2 },
  posterName: { marginTop: 18, fontFamily: fonts.display, fontSize: 20, lineHeight: 24, color: colors.ink, textTransform: 'uppercase' },
  posterWhen: { marginTop: 4, fontFamily: fonts.bodyMedium, fontSize: 16, lineHeight: 21, color: colors.ink },
  lead: { fontFamily: fonts.body, fontSize: 17, lineHeight: 24, color: colors.text },
  moveRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  moveTime: { width: 62, fontFamily: fonts.displayBold, fontSize: 20, color: colors.text },
  moveName: { fontFamily: fonts.displayBold, fontSize: 15, color: colors.text, textTransform: 'uppercase' },
});
