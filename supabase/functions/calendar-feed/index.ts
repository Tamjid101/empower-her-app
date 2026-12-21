// A member's own classes as a calendar her phone subscribes to ("Sync my classes to my calendar").
// Opened by her calendar app with her private link (?t=...), so it needs no sign-in. Lists the
// classes she's booked from a month ago onwards; cancelled ones simply drop off.
import { admin } from '../_shared/util.ts';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

Deno.serve(async (req) => {
  const t = new URL(req.url).searchParams.get('t') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(t)) return new Response('Not found', { status: 404 });
  const db = admin();
  const { data: me } = await db.from('profiles').select('id').eq('calendar_token', t).maybeSingle();
  if (!me) return new Response('Not found', { status: 404 });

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
