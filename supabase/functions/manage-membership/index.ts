// Changes a Direct Debit membership from the app.
//   members: change_plan (from the next payment), cancel (one month's notice: the next Direct Debit is
//   the final one, then it stops), keep (changed her mind before the final payment)
//   studio admins: also pause and resume, for any member
// Members without a Direct Debit (cash, or not linked yet) are changed in the app only.
import { gocardless, nextChargeDate } from '../_shared/gocardless.ts';
import { admin, caller, cors, json } from '../_shared/util.ts';

type Action = 'pause' | 'resume' | 'cancel' | 'keep' | 'change_plan';

const nice = (ymd: string) =>
  new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const body = (await req.json()) as { action: Action; member_id?: string; tier_id?: string };
    const db = admin();

    const { data: me } = await db.from('profiles').select('role').eq('id', user.id).single();
    const isAdmin = me?.role === 'admin';
    const memberId = body.member_id ?? user.id;
    if (!['pause', 'resume', 'cancel', 'keep', 'change_plan'].includes(body.action)) return json({ error: 'not_allowed' }, 400);
    if (memberId !== user.id && !isAdmin) return json({ error: 'not_allowed' }, 403);
    if ((body.action === 'pause' || body.action === 'resume') && !isAdmin) return json({ error: 'not_allowed' }, 403);

    const { data: p } = await db.from('profiles').select('*').eq('id', memberId).single();
    if (!p) return json({ error: 'member_not_found' }, 404);
    const sub = p.gocardless_subscription_id as string | null;
    if (!sub && !isAdmin) return json({ error: 'no_direct_debit' }, 409);

    const check = (r: { error: { message: string } | null }) => {
      if (r.error) throw new Error(r.error.message);
    };

    if (body.action === 'pause' || body.action === 'resume') {
      if (sub) await gocardless('POST', `subscriptions/${sub}/actions/${body.action}`, { data: {} });
      check(await db.rpc('_set_paused', { p_member: memberId, p_paused: body.action === 'pause' }));
    } else if (body.action === 'keep') {
      // changed her mind before the final payment: carry on as normal
      if (p.cancel_requested_at) {
        check(await db.from('profiles').update({ cancel_requested_at: null, final_payment_date: null }).eq('id', memberId));
        await db.from('notifications').insert({ member_id: memberId, title: 'Membership continuing', body: 'Great to have you staying! Your membership carries on as normal.' });
      }
    } else if (body.action === 'cancel') {
      // one month's notice: her next Direct Debit is collected as normal and is the final one; the
      // GoCardless webhook stops the Direct Debit once it's in
      const final = sub && !p.cancel_requested_at ? await nextChargeDate(sub).catch(() => null) : null;
      if (p.cancel_requested_at) return json({ ok: true, final_payment_date: p.final_payment_date });
      if (final) {
        check(await db.from('profiles').update({ cancel_requested_at: new Date().toISOString(), final_payment_date: final }).eq('id', memberId));
        await db.from('notifications').insert({
          member_id: memberId,
          title: 'Cancellation confirmed',
          body: `Your final Direct Debit will be collected on ${nice(final)}, and you keep your class credits for that final month. Changed your mind? Tap Keep my membership on the Membership page.`,
        });
        return json({ ok: true, final_payment_date: final });
      }
      // no Direct Debit due (or none at all): it ends now
      if (sub) {
        await gocardless('POST', `subscriptions/${sub}/actions/cancel`, { data: {} });
        check(await db.from('profiles').update({ gocardless_subscription_id: null }).eq('id', memberId));
      }
      check(await db.rpc('set_membership_status', { p_member: memberId, p_status: 'cancelled' }));
    } else {
      const { data: tier } = await db.from('tiers').select('*').eq('id', body.tier_id ?? '').eq('active', true).maybeSingle();
      if (!tier || tier.price_pence <= 0) return json({ error: 'plan_not_ready' }, 400);
      if (sub) {
        await gocardless('PUT', `subscriptions/${sub}`, {
          subscriptions: { amount: tier.price_pence, name: `Empower Her ${tier.name}`, metadata: { member_id: memberId, tier_id: tier.id } },
        });
      }
      check(await db.from('profiles').update({ tier_id: tier.id }).eq('id', memberId));
      await db.from('notifications').insert({
        member_id: memberId,
        title: 'Plan changed',
        body: `You're moving to ${tier.name}: ${tier.monthly_credits} classes for £${(tier.price_pence / 100).toFixed(2)} a month, from your next payment.`,
      });
    }
    return json({ ok: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'membership_change_failed' }, 500);
  }
});
