import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Choice, Field, WEEKDAYS } from '../../components/admin';
import { Button, Card, ErrorText, Loading, Small } from '../../components/ui';
import {
  addClosure,
  announce,
  addSession,
  deleteSlot,
  generateSessions,
  getClassTypes,
  getClosures,
  getSlots,
  getTrainers,
  getVenues,
  removeClosure,
  saveSlot,
  type ClassType,
  type Closure,
  type Slot,
  type Trainer,
  type Venue,
} from '../../lib/admin';
import { friendlyError } from '../../lib/api';
import { dateMedium, ukLocalToDate } from '../../lib/format';
import { colors, fonts } from '../../theme';

type Draft = { id?: string; weekday: number; start_time: string; class_type_id: string; trainer_id: string | null; capacity: string; location: string };
const ORDER = [1, 2, 3, 4, 5, 6, 0]; // Monday first

export default function Timetable() {
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [types, setTypes] = useState<ClassType[]>([]);
  const [trainers, setTrainers] = useState<Trainer[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [oneOff, setOneOff] = useState<{ date: string; time: string; class_type_id: string; trainer_id: string | null; capacity: string; location: string } | null>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [closures, setClosures] = useState<Closure[]>([]);
  const [closing, setClosing] = useState<{ from: string; to: string; reason: string } | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [confirmTt, setConfirmTt] = useState(false);

  const load = useCallback(async () => {
    try {
      const [s, t, tr, v, c] = await Promise.all([getSlots(), getClassTypes(), getTrainers(), getVenues(), getClosures()]);
      setSlots(s.filter((x) => x.active));
      setVenues(v.filter((x) => x.active));
      setClosures(c);
      setTypes(t.filter((x) => x.active));
      setTrainers(tr.filter((x) => x.active));
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  async function run(key: string, fn: () => Promise<unknown>, ok = '') {
    setErr('');
    setDone('');
    setBusy(key);
    try {
      await fn();
      await load();
      if (ok) setDone(ok);
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  const typeOf = (id: string) => types.find((t) => t.id === id);
  const blank = (): Draft => ({ weekday: 1, start_time: '18:00', class_type_id: types[0]?.id ?? '', trainer_id: trainers[0]?.id ?? null, capacity: String(types[0]?.capacity ?? 7), location: venues[0]?.name ?? 'Woodford studio' });

  function saveDraft() {
    if (!draft) return;
    const t = /^(\d{1,2}):(\d{2})$/.exec(draft.start_time.trim());
    if (!t || +t[1] > 23 || +t[2] > 59) return setErr('Enter the time like 18:30');
    if (!(Number(draft.capacity) > 0)) return setErr('Spaces must be at least 1');
    run(
      'slot',
      async () => {
        await saveSlot({
          id: draft.id,
          weekday: draft.weekday,
          start_time: `${t[1].padStart(2, '0')}:${t[2]}`,
          class_type_id: draft.class_type_id,
          trainer_id: draft.trainer_id,
          capacity: Number(draft.capacity),
          location: draft.location.trim() || 'Woodford studio',
          active: true,
        });
        await generateSessions(4);
        setDraft(null);
      },
      'Saved. New classes are on the timetable.',
    );
  }

  function saveOneOff() {
    if (!oneOff) return;
    const when = ukLocalToDate(oneOff.date, oneOff.time);
    if (!when) return setErr('Enter the date like 2027-01-15 and the time like 18:30');
    if (when.getTime() < Date.now()) return setErr('That time has already passed');
    run(
      'oneoff',
      async () => {
        await addSession({ class_type_id: oneOff.class_type_id, trainer_id: oneOff.trainer_id, starts_at: when.toISOString(), capacity: Number(oneOff.capacity) || 7, location: oneOff.location || venues[0]?.name || 'Woodford studio' });
        setOneOff(null);
      },
      'One-off class added.',
    );
  }

  function saveClosure() {
    if (!closing) return;
    const ok = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
    const to = closing.to.trim() || closing.from.trim();
    if (!ok(closing.from.trim()) || !ok(to)) return setErr('Enter dates like 2026-12-24');
    if (to < closing.from.trim()) return setErr('The last day must be on or after the first day');
    if (!confirmClose) return setConfirmClose(true);
    run(
      'close',
      async () => {
        const n = await addClosure(closing.from.trim(), to, closing.reason.trim());
        setClosing(null);
        setConfirmClose(false);
        setDone(`Closed. ${n} class${n === 1 ? '' : 'es'} cancelled; members were refunded and told.`);
      },
    );
  }

  if (!slots) return <Loading />;
  const venueOptions = venues.map((v) => ({ value: v.name, label: v.name }));

  const typeOptions = types.map((t) => ({ value: t.id, label: t.name }));
  const trainerOptions = [{ value: null as string | null, label: 'No coach' }, ...trainers.map((t) => ({ value: t.id as string | null, label: t.name }))];

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Timetable" />
      <ScrollView contentContainerStyle={a.page}>
        <Small>You plan classes month by month in Admin → Plan a month. Weekly repeating classes below only add themselves if you switch them on.</Small>

        {/* after changing the timetable: let every member know */}
        <Card style={{ marginTop: 14, gap: 10 }}>
          <Text style={a.rowTitle}>New timetable released?</Text>
          <Small>Sends every member “New timetable released: Classes are now available to book” by phone notification and email.</Small>
          {confirmTt ? (
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Button
                title="Send to everyone"
                loading={busy === 'tt'}
                style={{ flex: 1 }}
                onPress={() =>
                  run('tt', async () => {
                    await announce('New timetable released', 'Classes are now available to book. Open the app to grab your place.');
                    setConfirmTt(false);
                  }, 'Sent to all members.')
                }
              />
              <Button kind="ghost" title="Not now" style={{ flex: 1 }} onPress={() => setConfirmTt(false)} />
            </View>
          ) : (
            <Button kind="ghost" title="Tell members" onPress={() => setConfirmTt(true)} />
          )}
        </Card>

        {ORDER.map((wd) => {
          const day = slots.filter((s) => s.weekday === wd);
          if (!day.length) return null;
          return (
            <View key={wd}>
              <Text style={a.section}>{WEEKDAYS[wd]}</Text>
              <View style={a.list}>
                {day.map((s) => {
                  const ct = typeOf(s.class_type_id);
                  return (
                    <Pressable
                      key={s.id}
                      style={a.row}
                      onPress={() =>
                        setDraft({ id: s.id, weekday: s.weekday, start_time: s.start_time.slice(0, 5), class_type_id: s.class_type_id, trainer_id: s.trainer_id, capacity: String(s.capacity), location: s.location })
                      }
                    >
                      <View style={{ width: 4, alignSelf: 'stretch', borderRadius: 2, backgroundColor: ct?.colour ?? colors.text3 }} />
                      <Text style={{ fontFamily: fonts.display, fontSize: 17, color: colors.text, width: 58 }}>{s.start_time.slice(0, 5)}</Text>
                      <View style={{ flex: 1 }}>
                        <Text style={a.rowTitle}>{ct?.name ?? 'Class'}</Text>
                        <Small>
                          {trainers.find((t) => t.id === s.trainer_id)?.name ?? 'No coach'} · {s.capacity} spaces
                        </Small>
                      </View>
                      <Small>Edit</Small>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          );
        })}

        {draft ? (
          <>
            <Text style={a.section}>{draft.id ? 'Edit weekly class' : 'New weekly class'}</Text>
            <Card style={{ gap: 14 }}>
              <Small>Day</Small>
              <Choice value={draft.weekday} onChange={(v) => setDraft({ ...draft, weekday: v })} options={ORDER.map((d) => ({ value: d, label: WEEKDAYS[d] }))} />
              <Small>Class</Small>
              <Choice value={draft.class_type_id} onChange={(v) => setDraft({ ...draft, class_type_id: v, capacity: draft.id ? draft.capacity : String(types.find((t) => t.id === v)?.capacity ?? draft.capacity) })} options={typeOptions} />
              <Small>Coach</Small>
              <Choice value={draft.trainer_id} onChange={(v) => setDraft({ ...draft, trainer_id: v })} options={trainerOptions} />
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <Field label="Start time" value={draft.start_time} onChangeText={(v) => setDraft({ ...draft, start_time: v })} placeholder="18:30" />
                <Field label="Spaces" value={draft.capacity} onChangeText={(v) => setDraft({ ...draft, capacity: v })} keyboardType="number-pad" />
              </View>
              {venueOptions.length > 1 ? (
                <>
                  <Small>Venue</Small>
                  <Choice value={draft.location} onChange={(v) => setDraft({ ...draft, location: v })} options={venueOptions} />
                </>
              ) : null}
              {draft.id ? <Small>Changes apply to classes added from now on. Classes already on the timetable stay as they are; change or cancel those from the dashboard.</Small> : null}
              <Button title="Save" loading={busy === 'slot'} onPress={saveDraft} />
              {draft.id ? (
                <Button
                  kind="danger"
                  title="Stop running this class"
                  loading={busy === 'del'}
                  onPress={() =>
                    run(
                      'del',
                      async () => {
                        await deleteSlot(draft.id!);
                        setDraft(null);
                      },
                      'Removed from the weekly timetable. Cancel any classes already booked from the dashboard.',
                    )
                  }
                />
              ) : null}
              <Button kind="ghost" title="Close" onPress={() => setDraft(null)} />
            </Card>
          </>
        ) : null}

        {oneOff ? (
          <>
            <Text style={a.section}>One-off class</Text>
            <Card style={{ gap: 14 }}>
              <Small>Class</Small>
              <Choice value={oneOff.class_type_id} onChange={(v) => setOneOff({ ...oneOff, class_type_id: v, capacity: String(types.find((t) => t.id === v)?.capacity ?? oneOff.capacity) })} options={typeOptions} />
              <Small>Coach</Small>
              <Choice value={oneOff.trainer_id} onChange={(v) => setOneOff({ ...oneOff, trainer_id: v })} options={trainerOptions} />
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <Field label="Date" value={oneOff.date} onChangeText={(v) => setOneOff({ ...oneOff, date: v })} placeholder="2027-01-15" />
                <Field label="Time" value={oneOff.time} onChangeText={(v) => setOneOff({ ...oneOff, time: v })} placeholder="18:30" />
                <Field label="Spaces" value={oneOff.capacity} onChangeText={(v) => setOneOff({ ...oneOff, capacity: v })} keyboardType="number-pad" />
              </View>
              {venueOptions.length > 1 ? (
                <>
                  <Small>Venue</Small>
                  <Choice value={oneOff.location} onChange={(v) => setOneOff({ ...oneOff, location: v })} options={venueOptions} />
                </>
              ) : null}
              <Button title="Add class" loading={busy === 'oneoff'} onPress={saveOneOff} />
              <Button kind="ghost" title="Close" onPress={() => setOneOff(null)} />
            </Card>
          </>
        ) : null}

        {!draft && !oneOff ? (
          <View style={{ gap: 10, marginTop: 24 }}>
            <Button title="Add a weekly class" onPress={() => setDraft(blank())} disabled={!types.length} />
            <Button
              kind="ghost"
              title="Add a one-off class"
              disabled={!types.length}
              onPress={() => setOneOff({ date: '', time: '18:00', class_type_id: types[0]?.id ?? '', trainer_id: trainers[0]?.id ?? null, capacity: String(types[0]?.capacity ?? 7), location: venues[0]?.name ?? '' })}
            />
            {!types.length ? <Small>Add a class type in Settings first.</Small> : null}
          </View>
        ) : null}

        <Text style={a.section}>Holidays and closures</Text>
        {closures.length ? (
          <View style={a.list}>
            {closures.map((c) => (
              <View key={c.id} style={a.row}>
                <View style={{ flex: 1 }}>
                  <Text style={a.rowTitle}>
                    {dateMedium(new Date(`${c.starts_on}T12:00:00`))}
                    {c.ends_on !== c.starts_on ? ` – ${dateMedium(new Date(`${c.ends_on}T12:00:00`))}` : ''}
                  </Text>
                  {c.reason ? <Small>{c.reason}</Small> : null}
                </View>
                <Pressable
                  hitSlop={8}
                  onPress={() => run(c.id, async () => setDone(`Reopened. ${await removeClosure(c.id)} classes are back on the timetable.`))}
                >
                  <Small style={{ color: colors.hot }}>{busy === c.id ? '…' : 'Reopen'}</Small>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <Small>No closures coming up.</Small>
        )}
        {closing ? (
          <Card style={{ gap: 14, marginTop: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
              <Field label="First day" value={closing.from} onChangeText={(from) => (setConfirmClose(false), setClosing({ ...closing, from }))} placeholder="2026-12-24" />
              <Field label="Last day" value={closing.to} onChangeText={(to) => (setConfirmClose(false), setClosing({ ...closing, to }))} placeholder="same day" />
            </View>
            <Field label="Reason (members see this)" value={closing.reason} onChangeText={(reason) => setClosing({ ...closing, reason })} placeholder="e.g. Christmas break" />
            {confirmClose ? (
              <Small style={{ color: colors.red }}>
                Every class in these dates will be cancelled, and booked members get their credit back and a message. Tap again to confirm.
              </Small>
            ) : (
              <Small>Classes in these dates are cancelled, and the weekly timetable skips them.</Small>
            )}
            <Button kind={confirmClose ? 'danger' : undefined} title={confirmClose ? 'Yes, close the studio' : 'Close the studio'} loading={busy === 'close'} onPress={saveClosure} />
            <Button kind="ghost" title="Never mind" onPress={() => (setClosing(null), setConfirmClose(false))} />
          </Card>
        ) : (
          <Button kind="ghost" title="Block out dates" style={{ marginTop: 12 }} onPress={() => setClosing({ from: '', to: '', reason: '' })} />
        )}

        <ErrorText>{err}</ErrorText>
        {done ? <Small style={{ color: colors.green, marginTop: 12, textAlign: 'center' }}>{done}</Small> : null}
      </ScrollView>
    </SafeAreaView>
  );
}
