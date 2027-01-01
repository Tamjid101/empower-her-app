// Studio (admin) data. Every call here is also checked by the database: non-admins get not_allowed.
import { callFunction, must, type BookingStatus, type Profile, type Settings, type Tier } from './api';
import { supabase } from './supabase';

export type RosterRow = {
  id: string;
  status: BookingStatus;
  checked_in_at: string | null;
  created_at: string;
  informed: boolean;
  credit_refunded: boolean;
  member: { id: string; full_name: string; email: string | null; phone: string | null; health_notes_consent: boolean };
};

export const getRoster = async (sessionId: string) =>
  must(
    await supabase
      .from('bookings')
      .select('id,status,checked_in_at,created_at,informed,credit_refunded,member:profiles(id,full_name,email,phone,health_notes_consent)')
      .eq('session_id', sessionId)
      .or('status.neq.cancelled,informed.eq.true') // members who told the studio stay on the register
      .order('created_at'),
  ) as unknown as RosterRow[];

export const setAttendance = async (bookingId: string, attended: boolean) =>
  must(await supabase.rpc('admin_set_attendance', { p_booking: bookingId, p_attended: attended }));

// she let the studio know she couldn't come; inTime = 24 hours or more before class (credit back),
// otherwise it counts as a late cancellation
export const markInformed = async (bookingId: string, inTime: boolean) =>
  must(await supabase.rpc('admin_mark_informed', { p_booking: bookingId, p_in_time: inTime }));

export const cancelClass = async (sessionId: string, message: string) =>
  must(await supabase.rpc('admin_cancel_class', { p_session: sessionId, p_message: message }));

export const updateSession = async (sessionId: string, fields: { capacity?: number; notes?: string; trainer_id?: string | null }) =>
  must(await supabase.from('sessions').update(fields).eq('id', sessionId).select('id'));

export const announce = async (title: string, body: string, memberId: string | null = null) =>
  must(await supabase.rpc('admin_announce', { p_title: title, p_body: body, p_member: memberId }));

// ---------- members ----------
export const listMembers = async () =>
  must(await supabase.from('profiles').select('*').order('full_name')) as Profile[];

// a member's credit batches still to use (the studio can read them all)
export const memberCreditLots = async (id: string) =>
  must(await supabase.from('credit_lots').select('id,remaining,expires_at,source,granted_at,usable_from').eq('member_id', id).gt('remaining', 0)) as import('./api').CreditLot[];
// delete a member's account: stops her Direct Debit, then removes her login, bookings and credits
export const deleteMember = (id: string) => callFunction<{ deleted: boolean }>('delete-account', { member_id: id });
export const getMember = async (id: string) =>
  must(await supabase.from('profiles').select('*').eq('id', id).single()) as Profile;

export const updateMember = async (id: string, role: string, tierId: string | null, status: string) =>
  must(await supabase.rpc('admin_update_member', { p_member: id, p_role: role, p_tier: tierId, p_status: status }));

export const adjustCredits = async (id: string, delta: number, note: string) =>
  must(await supabase.rpc('admin_adjust_credits', { p_member: id, p_delta: delta, p_note: note })) as number;

export type Note = { id: string; body: string; created_at: string; author: { full_name: string } | null };
export const getNotes = async (memberId: string) =>
  must(
    await supabase
      .from('member_notes')
      .select('id,body,created_at,author:profiles!member_notes_author_id_fkey(full_name)')
      .eq('member_id', memberId)
      .order('created_at', { ascending: false }),
  ) as unknown as Note[];
export const addNote = async (memberId: string, body: string) =>
  must(await supabase.from('member_notes').insert({ member_id: memberId, body }).select('id'));
export const deleteNote = async (id: string) => must(await supabase.from('member_notes').delete().eq('id', id).select('id'));

export type MemberBooking = { id: string; status: BookingStatus; session: { starts_at: string; class_type: { name: string } } };
export const memberBookings = async (memberId: string) =>
  must(
    await supabase
      .from('bookings')
      .select('id,status,session:sessions(starts_at,class_type:class_types(name))')
      .eq('member_id', memberId)
      .order('created_at', { ascending: false })
      .limit(30),
  ) as unknown as MemberBooking[];

// ---------- timetable ----------
export type Slot = {
  id: string;
  weekday: number;
  start_time: string;
  class_type_id: string;
  trainer_id: string | null;
  capacity: number;
  location: string;
  active: boolean;
};
export type ClassType = { id: string; name: string; description: string; colour: string; duration_min: number; credits_cost: number; capacity: number; active: boolean };
export type Trainer = { id: string; name: string; bio: string; active: boolean };

export const getSlots = async () =>
  must(await supabase.from('timetable_slots').select('*').order('weekday').order('start_time')) as Slot[];
export const saveSlot = async (slot: Omit<Slot, 'id'> & { id?: string }) =>
  slot.id
    ? must(await supabase.from('timetable_slots').update(slot).eq('id', slot.id).select('id'))
    : must(await supabase.from('timetable_slots').insert(slot).select('id'));
export const deleteSlot = async (id: string) =>
  must(await supabase.from('timetable_slots').update({ active: false }).eq('id', id).select('id'));
export const generateSessions = async (weeks = 4) => must(await supabase.rpc('generate_sessions', { p_weeks: weeks })) as number;

export const getClassTypes = async () => must(await supabase.from('class_types').select('*').order('name')) as ClassType[];
export const saveClassType = async (c: Omit<ClassType, 'id'> & { id?: string }) =>
  c.id
    ? must(await supabase.from('class_types').update(c).eq('id', c.id).select('id'))
    : must(await supabase.from('class_types').insert(c).select('id'));
export const getTrainers = async () => must(await supabase.from('trainers').select('*').order('name')) as Trainer[];
export const saveTrainer = async (t: Omit<Trainer, 'id'> & { id?: string }) =>
  t.id
    ? must(await supabase.from('trainers').update(t).eq('id', t.id).select('id'))
    : must(await supabase.from('trainers').insert(t).select('id'));

// a one-off class outside the weekly timetable
export const addSession = async (s: { class_type_id: string; trainer_id: string | null; starts_at: string; capacity: number; location: string }) =>
  must(await supabase.from('sessions').insert(s).select('id'));

// ---------- settings and plans ----------
export type FullSettings = Settings & { reminder_minutes: number; daily_summary?: boolean };

// no-show strikes: take one away, or keep it and cancel its credit penalty
export const removeStrike = async (id: string) => must(await supabase.rpc('admin_remove_strike', { p_strike: id }));
export const waiveStrikePenalty = async (id: string) => must(await supabase.rpc('admin_waive_strike_penalty', { p_strike: id }));
export const getFullSettings = async () => must(await supabase.from('settings').select('*').single()) as FullSettings;
export const saveSettings = async (s: Partial<FullSettings>) =>
  must(await supabase.from('settings').update(s).eq('id', true).select('id'));
export const saveTier = async (t: Partial<Tier> & { id?: string }) =>
  t.id
    ? must(await supabase.from('tiers').update(t).eq('id', t.id).select('id'))
    : must(await supabase.from('tiers').insert(t).select('id'));

// ---------- venues and closures ----------
export type Venue = { id: string; name: string; address: string; active: boolean };
export const getVenues = async () => must(await supabase.from('venues').select('*').order('name')) as Venue[];
export const saveVenue = async (v: Omit<Venue, 'id'> & { id?: string }) =>
  v.id
    ? must(await supabase.from('venues').update(v).eq('id', v.id).select('id'))
    : must(await supabase.from('venues').insert(v).select('id'));

export type Closure = { id: string; starts_on: string; ends_on: string; reason: string };
export const getClosures = async () =>
  must(await supabase.from('closures').select('id,starts_on,ends_on,reason').gte('ends_on', new Date().toISOString().slice(0, 10)).order('starts_on')) as Closure[];
export const addClosure = async (from: string, to: string, reason: string) =>
  must(await supabase.rpc('admin_add_closure', { p_from: from, p_to: to, p_reason: reason })) as number;
export const removeClosure = async (id: string) => must(await supabase.rpc('admin_remove_closure', { p_id: id })) as number;

// links Direct Debits members already pay (from before the app) to their accounts, by email
export const linkDirectDebits = () => callFunction<{ linked: string[]; unmatched: { name: string; amount_pence: number }[] }>('gocardless-link', {});

// ---------- reports ----------
export type Report = {
  classes_run: number;
  bookings: number;
  attended: number;
  no_shows: number;
  late_cancels: number;
  fill_rate: number | null;
  revenue_pence: number;
  active_members: number;
  members_by_tier: Record<string, number>;
  popular_classes: { name: string; booked: number; classes: number }[];
  busiest_times: { day: string; time: string; avg_booked: number }[];
};
export const getReport = async (from: Date, to: Date) =>
  must(await supabase.rpc('admin_report', { p_from: from.toISOString(), p_to: to.toISOString() })) as Report;

export type Payment = { id: string; provider: string; amount_pence: number; description: string; paid_at: string; member: { full_name: string } | null };
export const recentPayments = async () =>
  must(
    await supabase.from('payments').select('id,provider,amount_pence,description,paid_at,member:profiles(full_name)').order('paid_at', { ascending: false }).limit(30),
  ) as unknown as Payment[];

// members who haven't been to a class for `days` (and have nothing booked), so Fatima can check in
export type InactiveMember = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  last_seen: string;
  tier: string | null;
  membership_status: string;
  credits: number;
};
export const inactiveMembers = async (days: number) =>
  must(await supabase.rpc('admin_inactive_members', { p_days: days })) as InactiveMember[];

// how full each regular class (type, day, time) was over a period, fullest first
export type Occupancy = { class_name: string; day: string; at: string; classes: number; avg_booked: number; avg_capacity: number; fill_pct: number | null };
export const classOccupancy = async (from: Date, to: Date) =>
  must(await supabase.rpc('admin_class_occupancy', { p_from: from.toISOString(), p_to: to.toISOString() })) as Occupancy[];

// ---------- plan a month ----------
// the month's classes as they are now, with how many people are booked into each
export type PlannedClass = { id: string; starts_at: string; class_type_id: string; booked: number };
export async function monthClasses(from: Date, to: Date) {
  const rows = must(
    await supabase.from('sessions').select('id,starts_at,class_type_id').eq('cancelled', false).gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString()),
  ) as { id: string; starts_at: string; class_type_id: string }[];
  const ids = rows.map((r) => r.id);
  const bookings = ids.length
    ? (must(await supabase.from('bookings').select('session_id').in('session_id', ids).in('status', ['booked', 'waitlist'])) as { session_id: string }[])
    : [];
  const count = new Map<string, number>();
  bookings.forEach((b) => count.set(b.session_id, (count.get(b.session_id) ?? 0) + 1));
  return rows.map((r) => ({ ...r, booked: count.get(r.id) ?? 0 })) as PlannedClass[];
}
// publish the whole month as planned: adds new classes, removes ones taken off (booked ones are
// cancelled with credit back and a message)
export const publishMonth = async (from: Date, to: Date, classes: { at: string; class_type_id: string }[]) =>
  must(await supabase.rpc('admin_publish_month', { p_from: from.toISOString(), p_to: to.toISOString(), p_classes: classes })) as {
    added: number;
    removed: number;
    cancelled: number;
  };

// ---- Empower Me: the workout for a class ----
export type WorkoutExercise = import('./api').ExerciseDraft;
export const setHolidayMode = async (memberId: string, on: boolean) => must(await supabase.rpc('admin_set_holiday_mode', { p_member: memberId, p_on: on }));
export const setProgressAccess = async (memberId: string, on: boolean) =>
  must(await supabase.rpc('admin_set_progress_access', { p_member: memberId, p_on: on }));
export async function getWorkout(sessionId: string) {
  const [w, ex] = await Promise.all([
    supabase.from('class_workouts').select('notes').eq('session_id', sessionId).maybeSingle(),
    supabase.from('workout_exercises').select('id,name,target,measure,lower_is_better').eq('session_id', sessionId).order('position'),
  ]);
  return { notes: (must(w) as { notes: string } | null)?.notes ?? '', exercises: must(ex) as WorkoutExercise[], exists: w.data != null };
}
export { saveClassWorkout as saveWorkout } from './api';
export const lastWorkoutFor = async (sessionId: string) => must(await supabase.rpc('admin_last_workout', { p_session: sessionId })) as string | null;
// exercise names used before, most used first: quick picks in the editor
export async function knownExercises() {
  const rows = must(await supabase.from('workout_exercises').select('name,measure').limit(1000)) as { name: string; measure: import('./api').Measure }[];
  const m = new Map<string, { name: string; measure: import('./api').Measure; n: number }>();
  rows.forEach((r) => {
    const k = r.name.trim().toLowerCase();
    const e = m.get(k);
    if (e) e.n++;
    else m.set(k, { name: r.name.trim(), measure: r.measure, n: 1 });
  });
  return [...m.values()].sort((x, y) => y.n - x.n);
}
