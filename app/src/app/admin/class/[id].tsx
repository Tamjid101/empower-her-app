import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader, Field, Stat } from '../../../components/admin';
import { DumbbellIcon } from '../../../components/icons';
import { Button, Card, Chevron, Empty, ErrorText, Loading, Pill, Small } from '../../../components/ui';
import { announce, cancelClass, getRoster, getWorkout, markInformed, setAttendance, updateSession, type RosterRow } from '../../../lib/admin';
import { checkIn, friendlyError, getClass, getSettings, type ClassItem } from '../../../lib/api';
import { dateLong, time } from '../../../lib/format';
import { colors, fonts } from '../../../theme';
import { empowerMe } from '../../../lib/features';

export default function AdminClass() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [c, setC] = useState<ClassItem | null | undefined>(undefined);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [capacity, setCapacity] = useState('');
  const [cancelMsg, setCancelMsg] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [msg, setMsg] = useState('');
  const [opensMin, setOpensMin] = useState(60);
  const [exercises, setExercises] = useState<string[] | null>(null); // Empower Me workout
  const [asking, setAsking] = useState<string | null>(null); // the row whose "when did she tell you?" is open

  const load = useCallback(async () => {
    try {
      const [cls, r] = await Promise.all([getClass(id), getRoster(id)]);
      setC(cls);
      setRoster(r);
      if (cls) setCapacity(String(cls.capacity));
      if (empowerMe()) getWorkout(id).then((w) => setExercises(w.exercises.map((x) => x.name))).catch(() => setExercises([]));
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    getSettings().then((st) => st && setOpensMin(st.checkin_opens_minutes)).catch(() => {});
  }, []);

  async function run(key: string, fn: () => Promise<unknown>) {
    setErr('');
    setBusy(key);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(friendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  if (c === undefined) return <Loading />;
  if (c === null)
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
        <AdminHeader title="Class" />
        <Empty title="Class not found" />
      </SafeAreaView>
    );

  const start = new Date(c.starts_at);
  const started = start.getTime() < Date.now();
  // the coach can check members in over the same window members can: from opening until the class ends
  const canCheckIn = !c.cancelled && Date.now() >= start.getTime() - opensMin * 60000 && Date.now() <= start.getTime() + c.duration_min * 60000;
  const booked = roster.filter((r) => r.status !== 'waitlist'); // includes members who told us (Informed)
  const coming = booked.filter((r) => r.status !== 'cancelled');
  const waiting = roster.filter((r) => r.status === 'waitlist');
  const missed = booked.filter((r) => r.status === 'no_show').length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title={c.class_name} />
      <ScrollView contentContainerStyle={a.page}>
        <Small>
          {dateLong(start)} · {time(start)} · {c.duration_min} min · {c.trainer_name ?? 'No coach set'}
        </Small>
        {c.cancelled ? <View style={{ marginTop: 10 }}><Pill kind="classCancelled" /></View> : null}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 }}>
          <Stat n={`${coming.length}/${c.capacity}`} label="booked" />
          <Stat n={waiting.length} label="waiting list" tone={waiting.length ? colors.lilac : undefined} />
          <Stat n={booked.filter((r) => r.checked_in_at).length} label="checked in" tone={colors.green} />
          {started ? <Stat n={missed} label="no-shows" tone={missed ? colors.red : undefined} /> : null}
        </View>

        {empowerMe() && !c.cancelled ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/admin/workout/${c.session_id}`)}
            style={({ pressed }) => [{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, padding: 16, borderRadius: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line }, pressed && { opacity: 0.7 }]}
          >
            <DumbbellIcon color={colors.hot} size={24} />
            <View style={{ flex: 1 }}>
              <Text style={a.rowTitle}>{exercises?.length ? 'Workout' : 'Add the workout'}</Text>
              <Small numberOfLines={2}>{exercises?.length ? exercises.join(' · ') : 'So members can log their numbers and track PBs'}</Small>
            </View>
            <Chevron />
          </Pressable>
        ) : null}

        <Text style={a.section}>{started ? 'Who came' : 'Who’s coming'}</Text>
        {started && !c.cancelled ? <Small style={{ marginBottom: 10 }}>Everyone counts as attended unless you mark them otherwise. Informed: she let you know she couldn’t come. No-show: she didn’t come and didn’t tell you (that class’s credit is used, nothing extra).</Small> : null}
        {booked.length === 0 ? (
          <Empty title="No bookings yet" />
        ) : (
          <View style={a.list}>
            {booked.map((r) => {
              const informed = r.status === 'cancelled';
              const state = informed ? 'informed' : r.status === 'no_show' ? 'no_show' : 'here';
              const opts = started
                ? ([['here', 'Attended'], ['informed', 'Informed'], ['no_show', 'No-show']] as const)
                : ([['here', 'Booked'], ['informed', 'Informed']] as const);
              const pick = (v: string) => {
                if (v === state) return;
                if (v === 'informed') return setAsking(asking === r.id ? null : r.id);
                setAsking(null);
                run(r.id, () => setAttendance(r.id, v === 'here'));
              };
              return (
                <View key={r.id} style={[a.row, { flexDirection: 'column', alignItems: 'stretch', gap: 10 }]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <Pressable style={{ flex: 1 }} onPress={() => router.push(`/admin/member/${r.member.id}`)}>
                      <Text style={[a.rowTitle, informed && { color: colors.text2 }]}>{r.member.full_name || r.member.email}</Text>
                      <Small>
                        {informed
                          ? r.credit_refunded
                            ? 'Told you 24+ hours before · credit returned'
                            : 'Told you late · late cancellation'
                          : r.checked_in_at
                            ? `Checked in ${time(new Date(r.checked_in_at))}`
                            : r.member.phone ?? r.member.email ?? ''}
                      </Small>
                    </Pressable>
                    {canCheckIn && r.status === 'booked' && !r.checked_in_at ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Check in ${r.member.full_name || 'member'}`}
                        disabled={busy === r.id + 'ci'}
                        onPress={() => run(r.id + 'ci', () => checkIn(r.id))}
                        style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, justifyContent: 'center', backgroundColor: colors.pink }}
                      >
                        <Text style={{ fontFamily: fonts.bodyBold, color: '#fff' }}>{busy === r.id + 'ci' ? '…' : 'Check in'}</Text>
                      </Pressable>
                    ) : null}
                  </View>
                  {!c.cancelled ? (
                    <View style={{ flexDirection: 'row', gap: 6 }} accessibilityRole="radiogroup">
                      {opts.map(([v, label]) => {
                        const on = v === state;
                        const tone = v === 'no_show' ? [colors.redSoft, colors.red] : v === 'informed' ? ['rgba(182,156,255,0.16)', colors.lilac] : [colors.greenSoft, colors.green];
                        return (
                          <Pressable
                            key={v}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: on }}
                            disabled={busy === r.id}
                            onPress={() => pick(v)}
                            style={{ flex: 1, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? tone[0] : 'transparent', borderWidth: 1, borderColor: on ? tone[1] : colors.line }}
                          >
                            <Text style={{ fontFamily: fonts.bodyBold, fontSize: 13, color: on ? tone[1] : colors.text3 }}>{busy === r.id && on ? '…' : label}</Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  ) : null}
                  {asking === r.id ? (
                    <View style={{ backgroundColor: colors.card2, borderRadius: 12, padding: 12, gap: 8 }}>
                      <Text style={[a.rowTitle, { fontSize: 14 }]}>When did she let you know?</Text>
                      <Button
                        title="24 hours or more before class"
                        kind="ghost"
                        onPress={() => { setAsking(null); run(r.id, () => markInformed(r.id, true)); }}
                      />
                      <Small>Her credit is returned.</Small>
                      <Button
                        title="Less than 24 hours before"
                        kind="ghost"
                        onPress={() => { setAsking(null); run(r.id, () => markInformed(r.id, false)); }}
                      />
                      <Small>Counts as a late cancellation: her first this month is a strike and the credit comes back; after that the credit is used (you can excuse it on her profile).</Small>
                      <Pressable onPress={() => setAsking(null)} style={{ alignSelf: 'center', paddingVertical: 6 }}>
                        <Text style={{ fontFamily: fonts.bodySemi, color: colors.text3 }}>Never mind</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        )}

        {waiting.length ? (
          <>
            <Text style={a.section}>Waiting list</Text>
            <View style={a.list}>
              {waiting.map((r, i) => (
                <View key={r.id} style={a.row}>
                  <Text style={{ fontFamily: fonts.displayBold, color: colors.lilac, width: 24 }}>{i + 1}</Text>
                  <Text style={[a.rowTitle, { flex: 1 }]}>{r.member.full_name || r.member.email}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        {!c.cancelled && !started ? (
          <>
            <Text style={a.section}>Change this class</Text>
            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
                <Field label="Spaces" value={capacity} onChangeText={setCapacity} keyboardType="number-pad" />
                <Button
                  title="Save"
                  style={{ flex: 1 }}
                  loading={busy === 'cap'}
                  disabled={!(Number(capacity) > 0) || Number(capacity) === c.capacity}
                  onPress={() => run('cap', () => updateSession(c.session_id, { capacity: Number(capacity) }))}
                />
              </View>
              <Small>More spaces are offered to the waiting list straight away.</Small>
            </Card>

            <Text style={a.section}>Message everyone booked</Text>
            <Card style={{ gap: 12 }}>
              <Field label="Message" value={msg} onChangeText={setMsg} multiline placeholder="e.g. Bring a towel today" />
              <Button
                title={`Send to ${coming.length} member${coming.length === 1 ? '' : 's'}`}
                disabled={!msg.trim() || coming.length === 0}
                loading={busy === 'msg'}
                onPress={() =>
                  run('msg', async () => {
                    // not the members who told you they can't come (Informed)
                    await Promise.all(coming.map((r) => announce(c.class_name, msg.trim(), r.member.id)));
                    setMsg('');
                  })
                }
              />
            </Card>

            <Text style={a.section}>Cancel class</Text>
            <Card style={{ gap: 12 }}>
              {confirmCancel ? (
                <>
                  <Field label="Message to members (optional)" value={cancelMsg} onChangeText={setCancelMsg} multiline placeholder="e.g. Coach is unwell, sorry!" />
                  <Small>Everyone gets their credit back and a message straight away.</Small>
                  <Button kind="danger" title="Cancel this class" loading={busy === 'cancel'} onPress={() => run('cancel', () => cancelClass(c.session_id, cancelMsg.trim()))} />
                  <Button kind="ghost" title="Keep it" onPress={() => setConfirmCancel(false)} />
                </>
              ) : (
                <Button kind="danger" title="Cancel this class…" onPress={() => setConfirmCancel(true)} />
              )}
            </Card>
          </>
        ) : null}
        <ErrorText>{err}</ErrorText>
      </ScrollView>
    </SafeAreaView>
  );
}
