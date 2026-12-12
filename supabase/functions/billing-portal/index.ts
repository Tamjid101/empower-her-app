// Opens Stripe's page where a card member updates her card, sees invoices, or changes/cancels her plan.
import { stripe } from '../_shared/stripe.ts';
import { admin, caller, cors, json, returnUrl } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const { data: p } = await admin().from('profiles').select('stripe_customer_id').eq('id', user.id).single();
    if (!p?.stripe_customer_id) return json({ error: 'no_card_membership' }, 400);
    const s = await stripe('POST', 'billing_portal/sessions', { customer: p.stripe_customer_id, return_url: returnUrl('portal') });
    return json({ url: s.url });
  } catch (e) {
    console.error(e);
    return json({ error: 'portal_failed' }, 500);
  }
});
