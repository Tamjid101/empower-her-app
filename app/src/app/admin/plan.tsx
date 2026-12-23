import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { a, AdminHeader } from '../../components/admin';
import { Button, Card, ErrorText, Loading, Small } from '../../components/ui';
import { announce, getClassTypes, monthClasses, publishMonth, type ClassType, type PlannedClass } from '../../lib/admin';
import { friendlyError } from '../../lib/api';
import { ukLocalToDate } from '../../lib/format';
import { colors, fonts } from '../../theme';

// Plan a month: every day of the month with the usual class times. Tap a time to cycle
// Strength & Conditioning → Boxing → off, then Publish. Fatima plans each month the month before.

const PRESET_TIMES = ['08:30', '09:00', '09:30', '12:00', '19:30'];
const TYPE_COLOURS = [colors.pink, colors.citrus, colors.lilac, colors.green];
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

type Month = { y: number; m: number }; // m: 0-11
const pad = (n: number) => String(n).padStart(2, '0');
const dateKey = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const daysIn = ({ y, m }: Month) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const addMonths = ({ y, m }: Month, n: number): Month => ({ y: y + Math.floor((m + n) / 12), m: (((m + n) % 12) + 12) % 12 });
const monthRange = (mo: Month): [Date, Date] => {
  const next = addMonths(mo, 1);
  return [ukLocalToDate(dateKey(mo.y, mo.m, 1), '00:00')!, ukLocalToDate(dateKey(next.y, next.m, 1), '00:00')!];
};
// a class's UK date and time, e.g. ['2027-01-04', '09:00']
const ukParts = (iso: string) => {
  const d = new Date(iso);
  return [d.toLocaleDateString('en-CA', { timeZone: 'Europe/London' }), d.toLocaleTimeString('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit' })];
};

export default function PlanMonth() {
  const now = new Date();
  const [month, setMonth] = useState<Month>(() => addMonths({ y: now.getFullYear(), m: now.getMonth() }, 1));
  const [types, setTypes] = useState<ClassType[]>([]);
  const [saved, setSaved] = useState<PlannedClass[] | null>(null);
  const [draft, setDraft] = useState<Map<string, string>>(new Map()); // 'YYYY-MM-DD HH:MM' → class type
  const [extraTimes, setExtraTimes] = useState<string[]>([]);
  const [newTime, setNewTime] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [confirm, setConfirm] = useState(false);
  const [told, setTold] = useState(false);

  // S&C first, then Boxing, then any others
  const order = useMemo(
    () => [...types].filter((t) => t.active).sort((x, y) => (/strength/i.test(y.name) ? 1 : 0) - (/strength/i.test(x.name) ? 1 : 0) || x.name.localeCompare(y.name)),
    [types],
  );
  const colourOf = (id: string) => TYPE_COLOURS[Math.max(0, order.findIndex((t) => t.id === id)) % TYPE_COLOURS.length];
  const short = (t: ClassType) => (/strength/i.test(t.name) ? 'S&C' : /box/i.test(t.name) ? 'Boxing' : t.name.split(' ')[0]);

  const toDraft = (rows: PlannedClass[]) => new Map(rows.map((r) => [ukParts(r.starts_at).join(' '), r.class_type_id]));

  const load = useCallback(async () => {
    setErr('');
    setDone('');
    setConfirm(false);
    setTold(false);
    setSaved(null);
    try {
      const [from, to] = monthRange(month);
      const [t, rows] = await Promise.all([getClassTypes(), monthClasses(from, to)]);
      setTypes(t);
      setSaved(rows);
      setDraft(toDraft(rows));
    } catch (e) {
      setErr(friendlyError(e));
    }
  }, [month]);
  useEffect(() => {
    load();
  }, [load]);

  const savedMap = useMemo(() => (saved ? toDraft(saved) : new Map<string, string>()), [saved]);
  const bookedAt = useMemo(() => new Map((saved ?? []).map((r) => [ukParts(r.starts_at).join(' '), r])), [saved]);

  const times = useMemo(() => {
    const all = new Set([...PRESET_TIMES, ...extraTimes, ...[...draft.keys()].map((k) => k.slice(11))]);
    return [...all].sort();
  }, [draft, extraTimes]);

  const tap = (key: string) => {
    const cur = draft.get(key);
    const i = cur ? order.findIndex((t) => t.id === cur) : -1;
    const next = new Map(draft);
    if (i + 1 < order.length) next.set(key, order[i + 1].id);
    else next.delete(key);
    setDraft(next);
    setDone('');
    setConfirm(false);
  };

  // copy last month by "nth weekday": the 2nd Tuesday's classes go on this month's 2nd Tuesday
  const copyLastMonth = async () => {
    setErr('');
    setBusy('copy');
    try {
      const prev = addMonths(month, -1);
      const [from, to] = monthRange(prev);
      const rows = await monthClasses(from, to);
      const next = new Map<string, string>();
      for (const r of rows) {
        const [d, t] = ukParts(r.starts_at);
        const day = +d.slice(8, 10);
        const dow = new Date(Date.UTC(prev.y, prev.m, day)).getUTCDay();
        const nth = Math.ceil(day / 7);
        const first = new Date(Date.UTC(month.y, month.m, 1)).getUTCDay();
        const target = 1 + ((dow - first + 7) % 7) + (nth - 1) * 7;
        if (target <= daysIn(month)) next.set(`${dateKey(month.y, month.m, target)} ${t}`, r.class_type_id);
      }
      setDraft(next);
      setDone(rows.length ? `Copied ${next.size} classes from ${MONTHS[prev.m]}. Change anything you like, then Publish.` : `There were no classes in ${MONTHS[prev.m]} to copy.`);
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(null);
  };

  // what Publish will do
  const changes = useMemo(() => {
    const added = [...draft].filter(([k, v]) => savedMap.get(k) !== v).length;
    const removed = [...savedMap].filter(([k, v]) => draft.get(k) !== v);
    const booked = removed.filter(([k]) => (bookedAt.get(k)?.booked ?? 0) > 0);
    return { added, removed: removed.length, booked: booked.length, people: booked.reduce((n, [k]) => n + (bookedAt.get(k)?.booked ?? 0), 0) };
  }, [draft, savedMap, bookedAt]);
  const counts = useMemo(() => order.map((t) => ({ t, n: [...draft.values()].filter((v) => v === t.id).length })), [draft, order]);

  const publish = async () => {
    setErr('');
    setBusy('publish');
    try {
      const [from, to] = monthRange(month);
      const classes = [...draft].map(([k, id]) => ({ at: ukLocalToDate(k.slice(0, 10), k.slice(11))!.toISOString(), class_type_id: id }));
      const r = await publishMonth(from, to, classes);
      await load();
      setDone(
        `Published ✓ ${r.added} added` + (r.removed ? `, ${r.removed} removed` : '') + (r.cancelled ? `, ${r.cancelled} cancelled (everyone booked got their credit back and a message)` : '') + '.',
      );
    } catch (e) {
      setErr(friendlyError(e));
    }
    setBusy(null);
  };

  const todayKey = now.toLocaleDateString('en-CA', { timeZone: 'Europe/London' });
  const unpublished = changes.added + changes.removed > 0;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.ink }}>
      <AdminHeader title="Plan a month" />
      <ScrollView contentContainerStyle={a.page}>
        {/* month picker */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Previous month" onPress={() => setMonth(addMonths(month, -1))} style={st.arrow}>
            <Text style={st.arrowText}>‹</Text>
          </Pressable>
          <Text style={{ fontFamily: fonts.display, fontSize: 22, color: colors.text, textTransform: 'uppercase' }}>
            {MONTHS[month.m]} {month.y}
          </Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Next month" onPress={() => setMonth(addMonths(month, 1))} style={st.arrow}>
            <Text style={st.arrowText}>›</Text>
          </Pressable>
        </View>

        <Small style={{ marginTop: 12 }}>Tap a time to add a class. Tap again to switch the class type, and once more to take it off.</Small>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {counts.map(({ t, n }) => (
            <View key={t.id} style={[st.legend, { borderColor: colourOf(t.id) }]}>
              <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colourOf(t.id) }} />
              <Text style={st.legendText}>
                {t.name} · {n}
              </Text>
            </View>
          ))}
        </View>

        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
          <Button kind="ghost" title="Copy last month" loading={busy === 'copy'} onPress={copyLastMonth} style={{ flex: 1 }} />
          <Button kind="ghost" title="Undo changes" onPress={() => setDraft(new Map(savedMap))} disabled={!unpublished} style={{ flex: 1 }} />
        </View>

        <ErrorText>{err}</ErrorText>
        {!saved ? (
          <Loading />
        ) : (
          <View style={[a.list, { marginTop: 14 }]}>
            {Array.from({ length: daysIn(month) }, (_, i) => i + 1).map((d) => {
              const dk = dateKey(month.y, month.m, d);
              const dow = new Date(Date.UTC(month.y, month.m, d)).getUTCDay();
              const past = dk < todayKey;
              return (
                <View key={dk} style={[st.day, dow === 0 && { opacity: 0.55 }, dow === 1 && d > 1 && { borderTopWidth: 2, borderTopColor: colors.line }]}>
                  <View style={{ width: 54 }}>
                    <Text style={st.dow}>{DOW[dow]}</Text>
                    <Text style={st.date}>{d}</Text>
                  </View>
                  <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {times.map((t) => {
                      const key = `${dk} ${t}`;
                      const id = draft.get(key);
                      const type = order.find((x) => x.id === id);
                      const booked = bookedAt.get(key)?.booked ?? 0;
                      const col = id ? colourOf(id) : undefined;
                      return (
                        <Pressable
                          key={t}
                          disabled={past}
                          accessibilityRole="button"
                          accessibilityLabel={`${DOW[dow]} ${d} at ${t}: ${type ? type.name : 'no class'}${booked ? `, ${booked} booked` : ''}`}
                          onPress={() => tap(key)}
                          style={[st.chip, col ? { backgroundColor: col, borderColor: col } : null, past && { opacity: 0.4 }]}
                        >
                          <Text style={[st.chipTime, col && { color: colors.ink }]}>{t}</Text>
                          {type ? <Text style={st.chipType}>{short(type)}{booked ? ` · ${booked}👤` : ''}</Text> : null}
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {/* another time of day */}
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 14, alignItems: 'center' }}>
          <TextInput value={newTime} onChangeText={setNewTime} placeholder="Another time, e.g. 18:30" placeholderTextColor={colors.text3} style={[a.input, { flex: 1 }]} />
          <Button
            kind="ghost"
            title="Add time"
            onPress={() => {
              const m = /^(\d{1,2}):(\d{2})$/.exec(newTime.trim());
              if (!m || +m[1] > 23 || +m[2] > 59) return setErr('Write the time like 18:30');
              setExtraTimes([...extraTimes, `${pad(+m[1])}:${m[2]}`]);
              setNewTime('');
              setErr('');
            }}
          />
        </View>

        {/* publish */}
        <Card style={{ marginTop: 18, gap: 10 }}>
          <Text style={a.rowTitle}>
            {unpublished ? `${changes.added} to add${changes.removed ? `, ${changes.removed} to take off` : ''}` : 'Everything here is published'}
          </Text>
          {changes.booked ? (
            <Small style={{ color: colors.red }}>
              {changes.booked} of the classes you’re taking off {changes.booked === 1 ? 'has' : 'have'} bookings ({changes.people} {changes.people === 1 ? 'person' : 'people'}). They’ll be cancelled: everyone gets their credit back and a message.
            </Small>
          ) : null}
          {confirm ? (
            <>
              <Button title={`Publish ${MONTHS[month.m]}`} loading={busy === 'publish'} onPress={publish} />
              <Button kind="ghost" title="Not yet" onPress={() => setConfirm(false)} />
            </>
          ) : (
            <Button title="Publish" disabled={!unpublished} onPress={() => setConfirm(true)} />
          )}
          {done ? <Small style={{ color: colors.green }}>{done}</Small> : null}
          {done.startsWith('Published') && !told ? (
            <Button
              kind="ghost"
              title="Tell members: new timetable released"
              loading={busy === 'tell'}
              onPress={async () => {
                setBusy('tell');
                try {
                  await announce('New timetable released', `${MONTHS[month.m]}’s classes are now available to book. Open the app to grab your place.`);
                  setTold(true);
                  setDone('Members have been told 🎉');
                } catch (e) {
                  setErr(friendlyError(e));
                }
                setBusy(null);
              }}
            />
          ) : null}
        </Card>
      </ScrollView>
    </SafeAreaView>
  );
}

const st = {
  arrow: { width: 44, height: 44, borderRadius: 22, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  arrowText: { fontFamily: fonts.display, fontSize: 24, color: colors.text, marginTop: -2 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
  legendText: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.text },
  day: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: colors.line },
  dow: { fontFamily: fonts.bodySemi, fontSize: 12, color: colors.text3 },
  date: { fontFamily: fonts.display, fontSize: 20, color: colors.text },
  chip: { minWidth: 58, paddingHorizontal: 8, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: colors.line, alignItems: 'center' },
  chipTime: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.text2 },
  chipType: { fontFamily: fonts.bodySemi, fontSize: 10, color: colors.ink },
} as const;
