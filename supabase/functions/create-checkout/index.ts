// Starts a card membership: returns a Stripe Checkout link for the chosen plan.
import { stripe } from '../_shared/stripe.ts';
import { admin, caller, cors, json, returnUrl } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const { tier_id } = await req.json();
    const db = admin();

    const { data: tier } = await db.from('tiers').select('*').eq('id', tier_id).eq('active', true).maybeSingle();
    if (!tier?.stripe_price_id) return json({ error: 'plan_not_ready' }, 400);
    const { data: p } = await db.from('profiles').select('*').eq('id', user.id).single();

    let customer = p.stripe_customer_id as string | null;
    if (customer) {
      // one card membership at a time: plan changes go through the billing portal
      const subs = await stripe('GET', 'subscriptions', { customer, status: 'all', limit: 10 });
      // deno-lint-ignore no-explicit-any
      if (subs.data.some((s: any) => ['active', 'past_due', 'trialing', 'unpaid'].includes(s.status)))
        return json({ error: 'already_subscribed' }, 409);
    } else {
      const c = await stripe('POST', 'customers', { email: p.email ?? user.email, name: p.full_name, metadata: { member_id: user.id } }, `customer-${user.id}`);
      customer = c.id as string;
      await db.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
    }

    const session = await stripe('POST', 'checkout/sessions', {
      mode: 'subscription',
      customer,
      client_reference_id: user.id,
      line_items: [{ price: tier.stripe_price_id, quantity: 1 }],
      subscription_data: { metadata: { member_id: user.id, tier_id: tier.id } },
      metadata: { member_id: user.id, tier_id: tier.id },
      success_url: returnUrl('success'),
      cancel_url: returnUrl('cancelled'),
    });
    return json({ url: session.url });
  } catch (e) {
    console.error(e);
    return json({ error: 'checkout_failed' }, 500);
  }
});
