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
