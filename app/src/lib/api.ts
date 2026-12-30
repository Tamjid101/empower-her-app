import { Platform } from 'react-native';
import { supabase } from './supabase';

export type BookingStatus = 'booked' | 'waitlist' | 'cancelled' | 'attended' | 'no_show';

export type ClassItem = {
  session_id: string;
  starts_at: string;
  capacity: number;
  location: string;
  venue_address: string | null;
  cancelled: boolean;
  class_type_id: string;
  class_name: string;
  description: string;
  colour: string;
  duration_min: number;
  credits_cost: number;
  trainer_name: string | null;
  seats_taken: number;
  waitlist_count: number;
  my_booking_id: string | null;
  my_status: BookingStatus | null;
  my_waitlist_position: number | null;
  my_checked_in: boolean;
  my_hold_until: string | null; // a space held for her to pay for
  my_usable_credits: number; // her credits still valid on the class date
};

export type Tier = {
  id: string;
  name: string;
  monthly_credits: number;
  price_pence: number;
  gocardless_ref: string | null;
  sort_order: number;
  active: boolean;
};

export type Profile = {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  role: 'member' | 'admin';
  tier_id: string | null;
  membership_status: 'none' | 'active' | 'past_due' | 'paused' | 'cancelled';
  paused_at: string | null;
  credits: number;
  stripe_customer_id: string | null;
  gocardless_customer_id: string | null;
  gocardless_subscription_id: string | null;
  pending_penalty: number;
  email_opt_in: boolean;
  health_notes_consent: boolean;
  created_at: string;
  review_prompt_done_at?: string | null; // closed the "leave a Google review" card
  referred_by?: string | null; // joined through a friend's link
  messages_seen_at?: string; // when she last opened Messages (newer ones are unread)
  share_progress?: boolean; // Empower Me: lets her coach see her numbers
  progress_early_access?: boolean; // Empower Me switched on for her before everyone
  holiday_mode?: boolean; // the studio lets her use next month's credits early
  cancel_requested_at?: string | null; // she has given notice: her membership ends after her final Direct Debit
  final_payment_date?: string | null;
};

export type Settings = {
  cancel_window_hours: number;
  checkin_opens_minutes: number;
  default_capacity: number;
  studio_name: string;
  studio_address: string;
  credit_valid_months: number;
  payg_price_pence: number;
  noshow_credit_penalty: number;
  noshow_free_strikes: number;
  strike_expiry_months: number;
  late_cancel_free_per_month: number;
  late_cancel_credit_penalty: number;
  waitlist_offer_minutes: number;
  google_review_url?: string | null; // Fatima's Google review link; the review card only shows once it's set
  bookings_open_at?: string | null; // launch: members can't book before this (admins can)
  progress_enabled?: boolean; // Empower Me is switched on for members
};

// what members see when the database refuses something
const MESSAGES: Record<string, string> = {
  check_record: 'Check the exercise name, the number and the date (it can’t be in the future).',
  too_many_scans: 'That’s a lot of photos today! Type the workout in instead, or try again tomorrow.',
  scan_unreadable: 'We couldn’t read a workout in that photo. Try again closer to the board, with the whole board in view and no glare.',
  scan_not_set_up: 'Scanning the board isn’t switched on yet. Type the exercises in instead.',
  scan_busy: 'Lots of people are scanning right now. Please try again in a minute.',
  scan_failed: 'Something went wrong reading the photo. Please try again, or type the workout in.',
  photo_too_big: 'That photo is too big. Please try another.',
  photo_type: 'Please choose a photo (JPEG or PNG).',
  scan_web_only: 'Scanning works in the web app for now. Type the exercises in instead.',
  exercise_has_logs: 'Someone has already recorded that exercise, so it can’t be removed. You can rename it instead.',
  exercise_not_found: 'That exercise has changed. Please reopen the workout.',
  bookings_not_open: 'Booking isn’t open yet. Check the countdown on the Home screen for when it opens!',
  not_signed_in: 'Please sign in again.',
  class_not_found: 'That class no longer exists.',
  class_cancelled: 'This class has been cancelled.',
  class_started: 'This class has already started.',
  already_booked: "You're already booked into this class.",
  not_enough_credits: "You don't have a credit for this class. Pay as you go, or choose a membership.",
  credits_expire_before_class: 'Your credits expire before this class, so they can’t be used for it. Pay as you go, or choose a class sooner.',
  credits_next_month: 'Your next month’s credits can be used for classes from your next payment date. Going away next month? Ask the studio about Holiday Mode.',
  class_full: 'This class has just filled up. Join the waiting list and we’ll let you know if a space opens.',
  booking_not_found: "We couldn't find that booking.",
  not_allowed: "You don't have permission to do that.",
  not_cancellable: 'This booking can no longer be cancelled.',
  reschedule_too_late: 'Bookings can only be moved up to 24 hours before the class. Please message the studio to ask about moving it.',
  not_booked: "You're not booked into this class.",
  checkin_not_open: 'Check-in opens an hour before class.',
  class_finished: 'This class has finished.',
  cannot_remove_own_admin: "You can't remove your own admin access.",
  plan_not_ready: "This plan isn't ready for online payment yet. Please message the studio.",
  already_subscribed: 'You already have a Direct Debit membership. Change your plan below.',
  no_direct_debit: 'Your membership isn’t paid by Direct Debit through the app. Please message the studio to change it.',
  membership_change_failed: "We couldn't change your membership. Please try again or message the studio.",
  use_pause_button: 'Use the Pause button to pause a membership, so the Direct Debit pauses too.',
  link_failed: "We couldn't reach GoCardless. Check the GoCardless settings and try again.",
  bad_dates: 'The end date must be on or after the start date.',
  member_not_found: "We couldn't find that member.",
  checkout_failed: "We couldn't open the payment page. Please try again.",
  signup_failed: "We couldn't open the Direct Debit page. Please try again.",
  delete_failed: "We couldn't delete your account. Please message the studio.",
};

export function friendlyError(e: unknown): string {
  const msg = typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e);
  for (const key of Object.keys(MESSAGES)) if (msg.includes(key)) return MESSAGES[key];
  if (/network|fetch/i.test(msg)) return "Can't reach Empower Her right now. Check your connection and try again.";
  return 'Something went wrong. Please try again.';
}

// the signed-in member's id
export async function myId() {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('not_signed_in');
  return id;
}

export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}

// ---------- members ----------

export async function listClasses(from: Date, to: Date) {
  return must(
    await supabase.rpc('list_classes', { p_from: from.toISOString(), p_to: to.toISOString() }),
  ) as ClassItem[];
}

export const bookClass = async (sessionId: string) =>
  must(await supabase.rpc('book_class', { p_session: sessionId })) as { id: string; status: BookingStatus };

export const cancelBooking = async (bookingId: string) =>
  must(await supabase.rpc('cancel_booking', { p_booking: bookingId })) as {
    id: string;
    status: BookingStatus;
    credit_refunded: boolean;
  };

export const checkIn = async (bookingId: string) => must(await supabase.rpc('check_in', { p_booking: bookingId }));

export async function myProfile(): Promise<Profile | null> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return null;
  return must(await supabase.from('profiles').select('*').eq('id', u.user.id).single()) as Profile;
}

export async function updateMyProfile(fields: Partial<Pick<Profile, 'full_name' | 'phone' | 'email_opt_in' | 'health_notes_consent'>>) {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error('not_signed_in');
  must(await supabase.from('profiles').update(fields).eq('id', u.user.id).select('id'));
}

export const getTiers = async () =>
  must(await supabase.from('tiers').select('*').order('sort_order')) as Tier[];

export const getSettings = async () =>
  must(await supabase.from('settings').select('*').single()) as Settings;

export type LedgerRow = { id: number; delta: number; balance: number; reason: string; created_at: string };
export const myCreditHistory = async () =>
  must(
    await supabase.from('credit_ledger').select('id,delta,balance,reason,created_at').eq('member_id', await myId()).order('created_at', { ascending: false }).limit(50),
  ) as LedgerRow[];

// past classes with their details (for the history tab and stats)
export type MyBooking = {
  id: string;
  status: BookingStatus;
  credit_refunded: boolean;
  checked_in_at: string | null;
  session: {
    id: string;
    starts_at: string;
    location: string;
    cancelled: boolean;
    class_type: { name: string; colour: string; duration_min: number };
    trainer: { name: string } | null;
  };
};
export const myBookings = async () =>
  must(
    await supabase
      .from('bookings')
      .select(
        'id,status,credit_refunded,checked_in_at,session:sessions(id,starts_at,location,cancelled,class_type:class_types(name,colour,duration_min),trainer:trainers(name))',
      )
      .eq('member_id', await myId())
      .order('created_at', { ascending: false })
      .limit(200),
  ) as unknown as MyBooking[];

// ---------- payments (handled by server functions, see supabase/functions) ----------

// calls a server function; its { error: code } reply becomes a thrown Error(code) for friendlyError
export async function callFunction<T>(name: string, body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    const res = (error as { context?: Response }).context;
    const code = res && typeof res.json === 'function' ? await res.json().then((b: { error?: string }) => b.error).catch(() => null) : null;
    throw new Error(code ?? error.message);
  }
  return data as T;
}

// membership: a GoCardless page to set up the Direct Debit
export async function startDirectDebit(tierId: string) {
  return (await callFunction<{ url: string }>('gocardless-signup', { tier_id: tierId, web: Platform.OS === 'web' })).url;
}

// change plan (from the next payment) or cancel; studio admins can also pause and resume
export const manageMembership = (action: 'change_plan' | 'cancel' | 'keep' | 'pause' | 'resume', opts: { tier_id?: string; member_id?: string } = {}) =>
  callFunction<{ ok: true; final_payment_date?: string | null }>('manage-membership', { action, ...opts });

// pay as you go: holds a space and returns a Stripe page to pay for it
export async function payForClass(sessionId: string) {
  return (await callFunction<{ url: string; hold_until: string }>('payg-checkout', { session_id: sessionId, web: Platform.OS === 'web' })).url;
}

// open a payment page. In the phone app it opens on top and comes back when done (true).
// In the web app the page itself goes to Stripe or GoCardless and returns with ?payment= (false).
export async function openPaymentPage(url: string) {
  if (Platform.OS === 'web') {
    window.location.assign(url);
    return false;
  }
  const WebBrowser = await import('expo-web-browser');
  await WebBrowser.openAuthSessionAsync(url, 'empowerher://');
  return true;
}

// a space is being held for her (a waiting-list offer, or while she pays) and she isn't booked yet
export const heldFor = (c: Pick<ClassItem, 'my_status' | 'my_hold_until'>, now = Date.now()) =>
  c.my_status !== 'booked' && c.my_hold_until != null && new Date(c.my_hold_until).getTime() > now;

// turn down a space held for you
export const releaseHold = async (sessionId: string) => must(await supabase.rpc('release_my_hold', { p_session: sessionId }));

// credits still to use, with when they expire (oldest first)
// usable_from: next month's credits (bought a month ahead) can be used for classes from this date
export type CreditLot = { id: string; remaining: number; expires_at: string | null; source: string; granted_at?: string; usable_from?: string | null };
export const myCreditLots = async () =>
  must(
    await supabase
      .from('credit_lots')
      .select('id,remaining,expires_at,source,granted_at,usable_from')
      .eq('member_id', await myId())
      .gt('remaining', 0)
      .order('expires_at', { ascending: true, nullsFirst: false }),
  ) as CreditLot[];

// her most recent monthly credits that have started (even if they're all used): tells "this month's"
// from rolled over. Next month's (not started yet) are shown on their own.
export const myLatestMembershipGrant = async () => {
  const rows = must(
    await supabase
      .from('credit_lots')
      .select('granted_at,usable_from')
      .eq('member_id', await myId())
      .eq('source', 'membership')
      .or(`usable_from.is.null,usable_from.lte.${new Date().toISOString()}`)
      .order('usable_from', { ascending: false, nullsFirst: false })
      .order('granted_at', { ascending: false })
      .limit(1),
  ) as { granted_at: string; usable_from: string | null }[];
  return rows[0] ?? null;
};

// next month's credits, not usable yet: how many, and from when
export function nextMonthCredits(lots: CreditLot[] | null, now = Date.now()) {
  const later = (lots ?? []).filter((l) => l.usable_from && new Date(l.usable_from).getTime() > now);
  if (!later.length) return null;
  const from = later.map((l) => l.usable_from!).sort()[0];
  return { n: later.reduce((t, l) => t + l.remaining, 0), from };
}

// classes she has attended, counted the same way as the milestone messages
export const myAttendedCount = async () => {
  const { count, error } = await supabase.from('bookings').select('id', { count: 'exact', head: true }).eq('member_id', await myId()).eq('status', 'attended');
  if (error) throw error;
  return count ?? 0;
};

// the secret in her private calendar link (made the first time)
export const myCalendarToken = async () => must(await supabase.rpc('my_calendar_token')) as string;

// Google review card: she tapped "Leave a review" or "Not now", so don't show it again
export const reviewPromptDone = async () => must(await supabase.rpc('review_prompt_done'));

// bring a friend: her share code, using a friend's code (new members), and how many friends joined
export const myReferralCode = async () => must(await supabase.rpc('my_referral_code')) as string;
export const claimReferral = async (code: string) => must(await supabase.rpc('claim_referral', { p_code: code })) as string;
export const myReferrals = async () => (must(await supabase.rpc('my_referrals')) as { joined: number; rewarded: number }[])[0] ?? { joined: 0, rewarded: 0 };

// unread messages: anything newer than when she last opened Messages
export const myUnreadCount = async () => must(await supabase.rpc('my_unread_count')) as number;
export const markMessagesSeen = async () => must(await supabase.rpc('mark_messages_seen'));

// launch countdown: when booking opens (null = open now). Readable before signing in.
export const bookingsOpenAt = async () => must(await supabase.rpc('bookings_open_at')) as string | null;

// book several classes at once; each one's result: 'booked', 'waitlist' or why it couldn't be
export const bookClasses = async (ids: string[]) =>
  must(await supabase.rpc('book_classes', { p_sessions: ids })) as { session_id: string; result: string }[];

export const deleteMyAccount = () => callFunction<{ deleted: boolean }>('delete-account', {});

// one class with live counts and the member's status
export async function getClass(sessionId: string): Promise<ClassItem | null> {
  const s = must(await supabase.from('sessions').select('starts_at').eq('id', sessionId).maybeSingle()) as
    | { starts_at: string }
    | null;
  if (!s) return null;
  const t = new Date(s.starts_at).getTime();
  const rows = await listClasses(new Date(t - 1000), new Date(t + 1000));
  return rows.find((r) => r.session_id === sessionId) ?? null;
}

export const rescheduleBooking = async (bookingId: string, newSessionId: string) =>
  must(await supabase.rpc('reschedule_booking', { p_booking: bookingId, p_new_session: newSessionId })) as {
    id: string;
    status: BookingStatus;
  };

export type Message = { id: number; title: string; body: string; kind: string; created_at: string; member_id: string | null };
// your own messages plus studio announcements (admins can read everyone's, so filter explicitly)
export async function myMessages() {
  const id = await myId();
  return must(
    await supabase
      .from('notifications')
      .select('id,title,body,kind,created_at,member_id')
      .or(`member_id.eq.${id},member_id.is.null`)
      .order('created_at', { ascending: false })
      .limit(60),
  ) as Message[];
}

// late cancellations and no-shows on a member's record
export type Strike = {
  id: string;
  kind: 'late_cancel' | 'no_show';
  member_id: string;
  class_name: string;
  class_at: string | null;
  penalty: number;
  penalty_applied: boolean;
  waived: boolean;
  removed_at: string | null;
  created_at: string;
  credit_returned?: boolean; // a first late cancellation of the month: strike, credit given back
  excuse_refunded?: boolean; // excused by the studio, and the class credit was given back then
};

// what happened to her credit, in plain words
export function strikeOutcome(x: Strike) {
  const extra = x.penalty > 0 && !x.waived ? `, and ${x.penalty} more credit${x.penalty === 1 ? '' : 's'} ${x.penalty_applied ? 'taken' : 'off next month'}` : '';
  if (x.removed_at) return x.kind === 'late_cancel' && (x.excuse_refunded || x.credit_returned) ? 'Excused by the studio, credit returned' : 'Excused by the studio';
  if (x.kind === 'late_cancel' && x.credit_returned) return 'Strike for the month, credit returned';
  return `Class credit forfeited${extra}`;
}

// a member's credits in groups: this month's, rolled over, and others, each with when they expire
export type CreditGroup = { label: string; n: number; expires: string | null };
// latestGrant: when her most recent monthly credits were given, used up or not. Only that batch is
// "this month's", and only if it's recent (not a membership that has since ended).
export function creditBreakdown(lots: CreditLot[], latest: { granted_at: string; usable_from: string | null } | null): CreditGroup[] {
  const started = latest ? new Date(latest.usable_from ?? latest.granted_at).getTime() : 0;
  const current = latest && Date.now() - started < 40 * 86400000 ? latest.granted_at : null;
  const name = (l: CreditLot) =>
    l.usable_from && new Date(l.usable_from).getTime() > Date.now()
      ? `Next month’s credits, for classes from ${new Date(l.usable_from).toLocaleDateString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short' })}`
      : l.source === 'membership'
        ? current && l.granted_at === current && (l.usable_from ?? null) === (latest?.usable_from ?? null) ? 'This month’s credits' : 'Rolled over'
        : l.source === 'payg' ? 'Pay as you go'
        : l.source === 'refund' ? 'Returned from cancellations'
        : 'Added by the studio';
  const out: CreditGroup[] = [];
  for (const l of lots) {
    const label = name(l);
    const g = out.find((x) => x.label === label && x.expires === l.expires_at);
    if (g) g.n += l.remaining;
    else out.push({ label, n: l.remaining, expires: l.expires_at });
  }
  // this month's first, then rolled over, then the rest by expiry
  const rank = (g: CreditGroup) => (g.label === 'This month’s credits' ? 0 : g.label === 'Rolled over' ? 1 : g.label.startsWith('Next month') ? 3 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || String(a.expires ?? '9').localeCompare(String(b.expires ?? '9')));
}
export const getStrikes = async (memberId: string) =>
  must(await supabase.from('strikes').select('*').eq('member_id', memberId).order('created_at', { ascending: false })) as Strike[];

// a strike counts unless it was removed or is older than the studio's expiry
export const strikeCounts = (st: Strike, months: number) =>
  !st.removed_at && (months === 0 || Date.now() - new Date(st.created_at).getTime() < months * 30.44 * 86400000);

// "2 hours", "90 minutes"
export const minutesText = (m: number) =>
  m % 60 === 0 ? `${m / 60} hour${m === 60 ? '' : 's'}` : `${m} minutes`;

// plain words for ledger reasons
export function creditReason(r: string) {
  if (r === 'booking') return 'Booked a class';
  if (r === 'refund') return 'Refund for a cancelled booking';
  if (r === 'payg') return 'Pay as you go class';
  if (r === 'monthly_allocation') return 'Monthly credits';
  if (r === 'starting_credits') return 'Starting credits (until your first app payment)';
  if (r === 'advance_credits') return 'Next month’s credits, in advance';
  if (r === 'expired') return 'Unused credits expired';
  if (r === 'bookwhen_import') return 'Carried over from Bookwhen';
  if (r === 'no_show_penalty') return 'Missed class without notice';
  if (r === 'informed_undone') return 'Booking restored by the studio';
  if (r === 'referral_welcome') return 'Free first class (invited by a friend)';
  if (r === 'referral') return 'Bring-a-friend reward';
  if (r === 'penalty_reversed') return 'Missed-class penalty cancelled';
  if (r.startsWith('admin_adjustment')) return r.includes(': ') ? `Studio adjustment: ${r.split(': ').slice(1).join(': ')}` : 'Studio adjustment';
  return r;
}

// ---------------------------------------------------------------------------------------------
// Empower Me: personal progress. A member's numbers are private unless she shares them.
// ---------------------------------------------------------------------------------------------
export type Measure = 'weight' | 'reps' | 'time';
export type WorkoutLine = {
  exercise_id: string;
  name: string;
  target: string;
  measure: Measure;
  lower_is_better: boolean;
  value: number | null;
  reps: number | null;
  sets: number | null;
  previous_best: number | null;
  notes: string;
};
export type LogResult = { exercise_id: string; exercise_name: string; measure: Measure; value: number; previous_best: number | null; is_pb: boolean };
export type HistoryRow = {
  id: string;
  session_id: string | null; // null: a record she added herself
  class_name: string;
  starts_at: string;
  exercise_key: string;
  exercise_name: string;
  measure: Measure;
  lower_is_better: boolean;
  value: number;
  reps: number | null;
  sets: number | null;
  is_pb: boolean;
};

export const myWorkout = async (sessionId: string) =>
  (must(await supabase.rpc('my_workout', { p_session: sessionId })) as WorkoutLine[]).map((w) => ({
    ...w,
    value: w.value == null ? null : Number(w.value),
    previous_best: w.previous_best == null ? null : Number(w.previous_best),
  }));
export const logWorkout = async (sessionId: string, entries: { exercise_id: string; value: number | null; reps?: number | null; sets?: number | null }[]) =>
  (must(await supabase.rpc('log_workout', { p_session: sessionId, p_entries: entries })) as LogResult[]).map((r) => ({
    ...r,
    value: Number(r.value),
    previous_best: r.previous_best == null ? null : Number(r.previous_best),
  }));
export const myWorkoutToLog = async () =>
  ((must(await supabase.rpc('my_workout_to_log')) as { session_id: string; class_name: string; starts_at: string; exercises: number }[])[0] ?? null);
export const progressHistory = async (memberId?: string) =>
  (must(await supabase.rpc('progress_history', memberId ? { p_member: memberId } : {})) as HistoryRow[]).map((r) => ({ ...r, value: Number(r.value) }));
export const setShareProgress = async (share: boolean) => must(await supabase.rpc('set_share_progress', { p_share: share }));

// how a number reads: 42.5 kg, 12 reps, 1:05
export function formatMeasure(v: number | null | undefined, m: Measure) {
  if (v == null) return '–';
  if (m === 'time') {
    const s = Math.round(v);
    return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
  }
  const n = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, '');
  return m === 'weight' ? `${n} kg` : `${n} reps`;
}
// typed text → a number: "1:05" or "65" seconds for time, "42.5" for kg
export function parseMeasure(t: string, m: Measure): number | null {
  const x = t.trim().replace(',', '.');
  if (!x) return null;
  if (m === 'time' && x.includes(':')) {
    const [a, b] = x.split(':');
    const mm = Number(a), ss = Number(b);
    return Number.isFinite(mm) && Number.isFinite(ss) && ss < 60 ? mm * 60 + ss : NaN;
  }
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}
export const measureInput = (v: number | null, m: Measure) =>
  v == null ? '' : m === 'time' && v >= 60 ? formatMeasure(v, 'time') : String(Number.isInteger(v) ? v : Number(v.toFixed(2)));

// the workout for a class: Fatima any time; a member who was there if there isn't one yet
export type ExerciseDraft = { id?: string; name: string; target: string; measure: Measure; lower_is_better: boolean };
export const saveClassWorkout = async (sessionId: string, notes: string, exercises: ExerciseDraft[]) =>
  must(await supabase.rpc('admin_save_workout', { p_session: sessionId, p_notes: notes, p_exercises: exercises }));
// a photo of the whiteboard → a draft workout to check before saving
export const scanWorkout = (sessionId: string, photo: { base64: string; mediaType: string }) =>
  callFunction<{ exercises: ExerciseDraft[]; notes: string }>('scan-workout', { session_id: sessionId, image: photo.base64, media_type: photo.mediaType });

// a record she adds herself, without a class (Empower Me early access, or once it's on for everyone)
export const addOwnRecord = async (r: { name: string; measure: Measure; lowerIsBetter: boolean; value: number; reps?: number | null; sets?: number | null; on?: string | null }) =>
  (
    (must(
      await supabase.rpc('add_own_record', {
        p_name: r.name,
        p_measure: r.measure,
        p_lower_is_better: r.lowerIsBetter,
        p_value: r.value,
        p_reps: r.reps ?? null,
        p_sets: r.sets ?? null,
        p_on: r.on ?? null,
      }),
    ) as { exercise_name: string; measure: Measure; value: number; previous_best: number | null; is_pb: boolean }[])[0]
  );
export const deleteOwnRecord = async (id: string) => must(await supabase.rpc('delete_own_record', { p_id: id }));
// is Empower Me on for this person? (on for everyone, early access, or the studio admin)
export const progressOnFor = (p: Profile | null | undefined, s: Settings | null | undefined) =>
  !!s?.progress_enabled || !!p?.progress_early_access || p?.role === 'admin';

// launch: starting credits for members already paying by Direct Debit (preview, then give)
export type StartingRow = { member_id: string; name: string; plan: string; monthly: number; next_charge: string | null; days: number; credits: number; now?: number; status: string };
export const startingCredits = (apply: boolean) =>
  callFunction<{ from: string; rows: StartingRow[]; total: number; unlinked: string[] }>('starting-credits', { apply });
