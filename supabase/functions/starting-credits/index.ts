// Starting credits for launch: each member with a linked monthly Direct Debit gets her fair share of
// her plan's credits for the days from booking opening (or today, if later) until her first in-app
// payment's credits arrive (her next GoCardless charge date + 3 days, when payments are confirmed),
// PLUS one month's credits in advance, so everyone can book the whole month at once whatever her
// payment date. Monthly payments then work as usual, which keeps her a month ahead from then on.
//   POST { apply: false }  preview: who would get what (changes nothing)
//   POST { apply: true }   give them; members already given are skipped, so it's safe to run again
// Callers: a studio admin in the app, or the scheduler/maintenance with NOTIFY_SECRET.
import { gocardless } from '../_shared/gocardless.ts';
import { admin, caller, cors, json, safeEqual } from '../_shared/util.ts';

const CONFIRM_DAYS = 3;  // GoCardless confirms a payment (and the app adds credits) about this long after the charge date
const DAY = 86400000;

type Row = { member_id: string; name: string; plan: string; monthly: number; next_charge: string | null; days: number; credits: number; now?: number; status: string };

const ukDate = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(d); // yyyy-mm-dd
const toUtc = (ymd: string) => Date.UTC(+ymd.slice(0, 4), +ymd.slice(5, 7) - 1, +ymd.slice(8, 10));
const addMonths = (ymd: string, n: number) => {
  const d = new Date(toUtc(ymd));
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const auth = req.headers.get('Authorization') ?? '';
    const secret = Deno.env.get('NOTIFY_SECRET');
    const db = admin();
    if (!(secret && safeEqual(auth, `Bearer ${secret}`))) {
      const user = await caller(req);
      if (!user) return json({ error: 'not_signed_in' }, 401);
      const { data: me } = await db.from('profiles').select('role').eq('id', user.id).single();
      if (me?.role !== 'admin') return json({ error: 'not_allowed' }, 403);
    }
    const apply = ((await req.json().catch(() => ({}))) as { apply?: boolean }).apply === true;

    const { data: st } = await db.from('settings').select('bookings_open_at').single();
    const today = ukDate(new Date());
    const launch = st?.bookings_open_at ? ukDate(new Date(st.bookings_open_at)) : today;
    const from = launch > today ? launch : today;  // cover from booking opening, or from today if that's later

    const { data: members, error } = await db
      .from('profiles')
      .select('id, full_name, email, membership_status, gocardless_subscription_id, tier:tiers(name, monthly_credits)')
      .eq('membership_status', 'active')
      .not('gocardless_subscription_id', 'is', null);
    if (error) throw error;
    const { data: given } = await db.from('starting_credit_grants').select('member_id, credits, next_charge');
    const already = new Map((given ?? []).map((g: { member_id: string; credits: number; next_charge: string }) => [g.member_id, g]));
    // members whose monthly payment has already been collected in the app: they have this month's credits
    const { data: paid } = await db
      .from('credit_ledger')
      .select('member_id')
      .eq('reason', 'monthly_allocation')
      .gt('created_at', new Date(Date.now() - 35 * DAY).toISOString());
    const paidInApp = new Set((paid ?? []).map((r: { member_id: string }) => r.member_id));

    const rows: Row[] = [];
    for (const m of members ?? []) {
      const tier = m.tier as unknown as { name: string; monthly_credits: number } | null;
      const base = { member_id: m.id, name: m.full_name || m.email || 'Member', plan: tier?.name ?? '?', monthly: tier?.monthly_credits ?? 0 };
      const prev = already.get(m.id);
      if (prev) {
        rows.push({ ...base, next_charge: prev.next_charge, days: 0, credits: prev.credits, status: 'already given' });
        continue;
      }
      if (!tier) {
        rows.push({ ...base, next_charge: null, days: 0, credits: 0, status: 'no plan set: set her plan, then run again' });
        continue;
      }
      let next: string | null = null;
      try {
        const { subscriptions: sub } = await gocardless('GET', `subscriptions/${m.gocardless_subscription_id}`);
        if (sub.status === 'active') next = (sub.upcoming_payments ?? [])[0]?.charge_date ?? null;
      } catch (e) {
        console.error('starting-credits: GoCardless', m.id, e);
      }
      // a payment GoCardless has already created but not yet collected is no longer "upcoming", but its
      // credits are still to come (when it's confirmed): that one is her first in-app payment
      if (next) {
        try {
          const since = new Date(Date.now() - 45 * DAY).toISOString();
          const { payments } = await gocardless('GET', `payments?subscription=${m.gocardless_subscription_id}&created_at[gte]=${encodeURIComponent(since)}&limit=50`);
          for (const p of payments ?? []) {
            if (['pending_customer_approval', 'pending_submission', 'submitted'].includes(p.status) && p.charge_date < (next as string)) next = p.charge_date;
          }
        } catch (e) {
          console.error('starting-credits: GoCardless payments', m.id, e);
          next = null; // can't tell: leave her for Fatima rather than guess
        }
      }
      if (!next) {
        rows.push({ ...base, next_charge: null, days: 0, credits: 0, status: 'couldn’t find her next Direct Debit payment: run again, or add credits on her page' });
        continue;
      }
      // the days she's covered, as a share of a monthly period, of her plan's monthly credits
      const arrive = toUtc(next) + CONFIRM_DAYS * DAY;
      const days = Math.max(0, Math.round((arrive - toUtc(from)) / DAY));
      const period = Math.round((toUtc(next) - toUtc(addMonths(next, -1))) / DAY);
      const share = paidInApp.has(m.id) ? 0 : Math.min(tier.monthly_credits, Math.round((tier.monthly_credits * days) / period));
      const credits = share + tier.monthly_credits; // + next month's in advance (for classes from her next payment date)
      rows.push({ ...base, next_charge: next, days, credits, now: share, status: apply ? 'given' : 'to give' });
    }

    if (apply) {
      for (const r of rows.filter((x) => x.status === 'given')) {
        const { data: ok, error: e2 } = await db.rpc('_grant_starting_credits', { p_member: r.member_id, p_credits: r.credits, p_monthly: r.monthly, p_next: r.next_charge });
        if (e2) {
          console.error('starting-credits: grant', r.member_id, e2.message);
          r.status = 'failed: ' + e2.message;
        } else if (!ok) r.status = 'already given';
      }
    }

    // active members with no linked Direct Debit (paying another way, or not linked yet): Fatima checks these
    const { data: unlinked } = await db
      .from('profiles')
      .select('full_name, email')
      .eq('membership_status', 'active')
      .is('gocardless_subscription_id', null)
      .neq('role', 'admin');
    return json({
      from,
      rows: rows.sort((a, b) => a.name.localeCompare(b.name)),
      total: rows.filter((r) => r.status === 'to give' || r.status === 'given').reduce((n, r) => n + r.credits, 0),
      unlinked: (unlinked ?? []).map((u: { full_name: string; email: string }) => u.full_name || u.email),
    });
  } catch (e) {
    console.error('starting-credits', e);
    return json({ error: 'starting_credits_failed' }, 500);
  }
});
