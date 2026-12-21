// "Add to calendar" for the web app on iPhone: returns one class as a calendar file (.ics).
// Opening it shows the phone's own "Add to Calendar" screen. Only public timetable details
// (class name, time, studio) are included, so it needs no sign-in.
import { admin } from '../_shared/util.ts';

const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

Deno.serve(async (req) => {
  const id = new URL(req.url).searchParams.get('session') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response('Not found', { status: 404 });
  const db = admin();
  const { data: s } = await db
    .from('sessions')
    .select('id, starts_at, location, cancelled, class_types(name, duration_min)')
    .eq('id', id)
    .maybeSingle();
  if (!s || s.cancelled) return new Response('This class is no longer on the timetable.', { status: 404 });
  const ct = s.class_types as unknown as { name: string; duration_min: number };
  const { data: venue } = await db.from('venues').select('name,address').eq('name', s.location).maybeSingle();
  const start = new Date(s.starts_at);
  const end = new Date(start.getTime() + (ct?.duration_min ?? 60) * 60000);
  const where = venue?.address ? `${venue.name}, ${venue.address}` : s.location;
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Empower Her Club//Classes//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${s.id}@empowerherclub.co.uk`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(end)}`,
    `SUMMARY:${esc(`${ct?.name ?? 'Class'} · Empower Her`)}`,
    `LOCATION:${esc(where ?? '')}`,
    'DESCRIPTION:Booked with the Empower Her Club app. Cancel at least 24 hours before to get your credit back.',
    'BEGIN:VALARM',
    'TRIGGER:-PT1H',
    'ACTION:DISPLAY',
    'DESCRIPTION:Class in 1 hour',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
  return new Response(ics, {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="empower-her-class.ics"', 'Cache-Control': 'no-store' },
  });
});
