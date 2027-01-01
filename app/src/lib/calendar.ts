import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as Cal from 'expo-calendar/legacy';

// Adds a booked class to the phone's calendar and removes it if the booking is cancelled.
// The calendar event id is kept on the phone, keyed by booking id.
const key = (bookingId: string) => `eh-cal-${bookingId}`;

export async function addToCalendar(opts: {
  bookingId: string;
  title: string;
  start: Date;
  minutes: number;
  location: string;
}): Promise<'added' | 'denied' | 'unavailable'> {
  if (Platform.OS === 'web') return 'unavailable';
  const perm = await Cal.requestCalendarPermissionsAsync();
  if (perm.status !== 'granted') return 'denied';

  let calendarId: string | undefined;
  if (Platform.OS === 'ios') {
    calendarId = (await Cal.getDefaultCalendarAsync()).id;
  } else {
    const cals = await Cal.getCalendarsAsync(Cal.EntityTypes.EVENT);
    calendarId = (cals.find((c) => c.isPrimary && c.allowsModifications) ?? cals.find((c) => c.allowsModifications))?.id;
  }
  if (!calendarId) return 'unavailable';

  const id = await Cal.createEventAsync(calendarId, {
    title: opts.title,
    startDate: opts.start,
    endDate: new Date(opts.start.getTime() + opts.minutes * 60000),
    location: opts.location,
    notes: 'Booked with the Empower Her Club app.',
    timeZone: 'Europe/London',
    alarms: [{ relativeOffset: -60 }],
  });
  await AsyncStorage.setItem(key(opts.bookingId), id);
  return 'added';
}

export async function isInCalendar(bookingId: string) {
  return Boolean(await AsyncStorage.getItem(key(bookingId)));
}

export async function removeFromCalendar(bookingId: string) {
  const id = await AsyncStorage.getItem(key(bookingId));
  if (!id) return;
  try {
    await Cal.deleteEventAsync(id);
  } catch {
    // already deleted by the member in their calendar app
  }
  await AsyncStorage.removeItem(key(bookingId));
}

// The web app (installed from the browser) can't write to the calendar directly.
// iPhone/iPad/Mac: open the class as a calendar file, which shows the "Add to Calendar" screen.
// Android and others: open Google Calendar with the class filled in.
export function addToCalendarWeb(opts: { sessionId: string; title: string; start: Date; minutes: number; location: string }) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod|Macintosh/.test(ua) && !/Android/.test(ua);
  if (apple) {
    // a new window: on a home-screen app this opens over the top, so the app itself stays put
    window.open(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/class-calendar?session=${encodeURIComponent(opts.sessionId)}`, '_blank');
    return;
  }
  const t = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const end = new Date(opts.start.getTime() + opts.minutes * 60000);
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: opts.title,
    dates: `${t(opts.start)}/${t(end)}`,
    location: opts.location,
    details: 'Booked with the Empower Her Club app. Cancel at least 24 hours before to get your credit back.',
  });
  window.open(`https://calendar.google.com/calendar/render?${q}`, '_blank');
}

// "Sync my classes to my calendar": subscribe once to her private calendar link, and every class
// she books shows up by itself. iPhone/Mac: the phone's own "Subscribe" screen. Android and others:
// Google Calendar's "add this calendar" screen (Google refreshes it every few hours).
// studio: true (admins) gives every class on the timetable with who's booked
export function subscribeToMyClasses(token: string, studio = false) {
  if (typeof window === 'undefined') return;
  const feed = `${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/calendar-feed?t=${encodeURIComponent(token)}${studio ? '&studio=1' : ''}`;
  const webcal = feed.replace(/^https?:/, 'webcal:');
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const apple = /iPhone|iPad|iPod|Macintosh/.test(ua) && !/Android/.test(ua);
  if (Platform.OS === 'ios' || (Platform.OS === 'web' && apple)) {
    window.location.href = webcal;
    return;
  }
  window.open(`https://calendar.google.com/calendar/r?cid=${encodeURIComponent(webcal)}`, '_blank');
}
