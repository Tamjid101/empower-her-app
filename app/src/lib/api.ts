import { supabase } from './supabase';

export type BookingStatus = 'booked' | 'waitlist' | 'cancelled' | 'attended' | 'no_show';

export type ClassItem = {
  session_id: string;
  starts_at: string;
  capacity: number;
  location: string;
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
};

export type Tier = {
  id: string;
  name: string;
  monthly_credits: number;
  price_pence: number;
  stripe_price_id: string | null;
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
  membership_status: 'none' | 'active' | 'past_due' | 'cancelled';
  credits: number;
  stripe_customer_id: string | null;
  gocardless_customer_id: string | null;
  pending_penalty: number;
  email_opt_in: boolean;
  health_notes_consent: boolean;
  created_at: string;
};

export type Settings = {
  cancel_window_hours: number;
  checkin_opens_minutes: number;
  default_capacity: number;
  studio_name: string;
  studio_address: string;
  credits_roll_over: boolean;
};

// what members see when the database refuses something
const MESSAGES: Record<string, string> = {
  not_signed_in: 'Please sign in again.',
  class_not_found: 'That class no longer exists.',
  class_cancelled: 'This class has been cancelled.',
  class_started: 'This class has already started.',
  already_booked: "You're already booked into this class.",
  not_enough_credits: "You don't have enough credits left. They top up when your membership renews.",
  booking_not_found: "We couldn't find that booking.",
  not_allowed: "You don't have permission to do that.",
  not_cancellable: 'This booking can no longer be cancelled.',
  not_booked: "You're not booked into this class.",
  checkin_not_open: 'Check-in opens an hour before class.',
  class_finished: 'This class has finished.',
  cannot_remove_own_admin: "You can't remove your own admin access.",
  plan_not_ready: "This plan isn't ready for online payment yet. Please message the studio.",
  already_subscribed: 'You already have a membership. Use “Payment details” to change it, or message the studio.',
  no_card_membership: 'Card payment details are only available for card memberships.',
  checkout_failed: "We couldn't open the payment page. Please try again.",
  signup_failed: "We couldn't open the Direct Debit page. Please try again.",
  portal_failed: "We couldn't open your payment details. Please try again.",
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

export async function startMembershipCheckout(tierId: string, provider: 'stripe' | 'gocardless') {
  const fn = provider === 'stripe' ? 'create-checkout' : 'gocardless-signup';
  return (await callFunction<{ url: string }>(fn, { tier_id: tierId })).url;
}

export async function openBillingPortal() {
  return (await callFunction<{ url: string }>('billing-portal', {})).url;
}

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

// plain words for ledger reasons
export function creditReason(r: string) {
  if (r === 'booking') return 'Booked a class';
  if (r === 'refund') return 'Refund for a cancelled booking';
  if (r === 'monthly_allocation') return 'Monthly credits';
  if (r === 'expired') return 'Unused credits expired';
  if (r === 'no_show_penalty') return 'Missed class without notice';
  if (r.startsWith('admin_adjustment')) return r.includes(': ') ? `Studio adjustment: ${r.split(': ').slice(1).join(': ')}` : 'Studio adjustment';
  return r;
}
