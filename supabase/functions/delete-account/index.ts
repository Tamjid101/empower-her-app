// A member deletes her account from the app (required by Apple and Google).
// Stops any card or Direct Debit payments first, then removes her login; her profile,
// bookings, credits and notes go with it. Payment records are kept, without her name, for the accounts.
import { gocardless } from '../_shared/gocardless.ts';
import { stripe } from '../_shared/stripe.ts';
import { admin, caller, cors, json } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const db = admin();
    const { data: p } = await db.from('profiles').select('stripe_customer_id,gocardless_customer_id').eq('id', user.id).single();

    if (p?.stripe_customer_id && Deno.env.get('STRIPE_SECRET_KEY')) {
      const subs = await stripe('GET', 'subscriptions', { customer: p.stripe_customer_id, status: 'all', limit: 20 });
      for (const s of subs.data) if (!['canceled', 'incomplete_expired'].includes(s.status)) await stripe('DELETE', `subscriptions/${s.id}`);
    }
    if (p?.gocardless_customer_id && Deno.env.get('GOCARDLESS_ACCESS_TOKEN')) {
      const { subscriptions } = await gocardless('GET', `subscriptions?customer=${p.gocardless_customer_id}&limit=20`);
      for (const s of subscriptions)
        if (['active', 'pending_customer_approval', 'paused'].includes(s.status)) await gocardless('POST', `subscriptions/${s.id}/actions/cancel`, {});
    }

    const { error } = await db.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return json({ deleted: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'delete_failed' }, 500);
  }
});
