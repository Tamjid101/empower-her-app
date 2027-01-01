// A member's own classes as a calendar her phone subscribes to ("Sync my classes to my calendar").
// Opened by her calendar app with her private link (?t=...), so it needs no sign-in. Lists the
// classes she's booked from a month ago onwards; cancelled ones simply drop off.
// With &studio=1, for a studio admin: every class on the timetable with who's booked (like Bookwhen's).
import { admin } from '../_shared/util.ts';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

Deno.serve(async (req) => {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(t)) return new Response('Not found', { status: 404 });
  const db = admin();
  const { data: me } = await db.from('profiles').select('id, role').eq('calendar_token', t).maybeSingle();
  if (!me) return new Response('Not found', { status: 404 });
  if (new URL(req.url).searchParams.get('studio') === '1') {
    if (me.role !== 'admin') return new Response('Not found', { status: 404 });
    return studioCalendar(db);
  }

  const since = new Date(Date.now() - 31 * 86400000).toISOString();
  const { data: rows } = await db
    .from('bookings')
    .select('id, status, sessions!inner(id, starts_at, location, cancelled, class_types(name, duration_min))')
    .eq('member_id', me.id)
    .in('status', ['booked', 'attended'])
    .gte('sessions.starts_at', since);
  const { data: venues } = await db.from('venues').select('name,address');
  const address = new Map((venues ?? []).map((v) => [v.name, v.address]));

  const now = stamp(new Date());
  const events = (rows ?? []).flatMap((b) => {
    const s = b.sessions as unknown as { id: string; starts_at: string; location: string; cancelled: boolean; class_types: { name: string; duration_min: number } };
    if (!s || s.cancelled) return [];
    const start = new Date(s.starts_at);
    const end = new Date(start.getTime() + (s.class_types?.duration_min ?? 60) * 60000);
    const where = address.get(s.location) ? `${s.location}, ${address.get(s.location)}` : s.location;
    return [
      'BEGIN:VEVENT',
      `UID:${b.id}@empowerherclub.co.uk`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(`${s.class_types?.name ?? 'Class'} · Empower Her`)}`,
      `LOCATION:${esc(where ?? '')}`,
      'DESCRIPTION:Booked with the Empower Her Club app. Cancel at least 24 hours before to get your credit back.',
      'END:VEVENT',
    ];
  });

  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Empower Her Club//My classes//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Empower Her classes',
    'X-WR-TIMEZONE:Europe/London',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
});

// the studio's timetable: every class from a week ago to two months ahead, with who's booked
// deno-lint-ignore no-explicit-any
async function studioCalendar(db: any) {
  const from = new Date(Date.now() - 7 * 86400000).toISOString();
  const to = new Date(Date.now() + 62 * 86400000).toISOString();
  const { data: sessions } = await db
    .from('sessions')
    .select('id, starts_at, location, capacity, class_types(name, duration_min), bookings(status, profiles(full_name, email))')
    .eq('cancelled', false)
    .gte('starts_at', from)
    .lte('starts_at', to)
    .order('starts_at');
  const { data: venues } = await db.from('venues').select('name,address');
  const address = new Map((venues ?? []).map((v: { name: string; address: string }) => [v.name, v.address]));
  const now = stamp(new Date());
  const events = (sessions ?? []).flatMap((s: Any) => {
    const ct = s.class_types ?? {};
    const start = new Date(s.starts_at);
    const end = new Date(start.getTime() + (ct.duration_min ?? 60) * 60000);
    const who = (st: string[]) =>
      (s.bookings ?? [])
        .filter((b: Any) => st.includes(b.status))
        .map((b: Any) => b.profiles?.full_name || b.profiles?.email || 'Member')
        .sort((a: string, b: string) => a.localeCompare(b));
    const booked = who(['booked', 'attended', 'informed']);
    const waiting = who(['waitlist']);
    const lines = [
      `Booked (${booked.length}/${s.capacity}):`,
      ...(booked.length ? booked : ['Nobody yet']),
      ...(waiting.length ? ['', `Waiting list (${waiting.length}):`, ...waiting] : []),
    ];
    const where = address.get(s.location) ? `${s.location}, ${address.get(s.location)}` : s.location;
    return [
      'BEGIN:VEVENT',
      `UID:studio-${s.id}@empowerherclub.co.uk`,
      `DTSTAMP:${now}`,
      `DTSTART:${stamp(start)}`,
      `DTEND:${stamp(end)}`,
      `SUMMARY:${esc(`${ct.name ?? 'Class'} (${booked.length}/${s.capacity})`)}`,
      `LOCATION:${esc(where ?? '')}`,
      `DESCRIPTION:${esc(lines.join('\n'))}`,
      'END:VEVENT',
    ];
  });
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Empower Her Club//Studio timetable//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Empower Her studio',
    'X-WR-TIMEZONE:Europe/London',
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H',
    'X-PUBLISHED-TTL:PT1H',
    ...events,
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-store' } });
}
// deno-lint-ignore no-explicit-any
type Any = any;
