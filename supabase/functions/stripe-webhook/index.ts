// Stripe tells us about payments here. Point a Stripe webhook at this function with the events:
// invoice.paid, invoice.payment_failed, customer.subscription.deleted
import { stripe, verifyStripe } from '../_shared/stripe.ts';
import { admin, json } from '../_shared/util.ts';

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await verifyStripe(raw, req.headers.get('Stripe-Signature')))) return json({ error: 'bad_signature' }, 400);
  const event = JSON.parse(raw);
  const db = admin();

  // which member and plan a subscription belongs to (plan from its current price, so portal plan changes count)
  async function fromSubscription(subId: string) {
    const sub = await stripe('GET', `subscriptions/${subId}`);
    const price = sub.items?.data?.[0]?.price?.id;
    const { data: tier } = await db.from('tiers').select('id,name').eq('stripe_price_id', price).maybeSingle();
    let member = sub.metadata?.member_id as string | undefined;
    if (!member) {
      const { data: p } = await db.from('profiles').select('id').eq('stripe_customer_id', sub.customer).maybeSingle();
      member = p?.id;
    }
    return { member, tier };
  }
  const subIdOf = (invoice: Any): string | undefined =>
    invoice.subscription ?? invoice.parent?.subscription_details?.subscription ?? undefined;

  // status-only events: handle each once (the mark is removed again if handling fails, so a retry works)
  let marked = false;
  async function firstTime() {
    const { error } = await db.from('processed_events').insert({ id: `stripe:${event.id}` });
    marked = !error;
    return marked;
  }

  try {
    const obj = event.data.object;
    if (event.type === 'invoice.paid') {
      const subId = subIdOf(obj);
      if (!subId) return json({ ignored: 'not a subscription invoice' });
      const { member, tier } = await fromSubscription(subId);
      if (!member || !tier) throw new Error(`Unknown member or plan for subscription ${subId}`);
      const { error } = await db.rpc('record_period_payment', {
        p_event: `stripe:${event.id}`,
        p_member: member,
        p_tier: tier.id,
        p_provider: 'stripe',
        p_ref: obj.id,
        p_amount: obj.amount_paid,
        p_description: `${tier.name} membership`,
      });
      if (error) throw error;
    } else if (event.type === 'invoice.payment_failed') {
      const subId = subIdOf(obj);
      if (subId && (await firstTime())) {
        const { member } = await fromSubscription(subId);
        if (member) await db.rpc('set_membership_status', { p_member: member, p_status: 'past_due' });
      }
    } else if (event.type === 'customer.subscription.deleted') {
      if (await firstTime()) {
        const member = obj.metadata?.member_id ?? (await db.from('profiles').select('id').eq('stripe_customer_id', obj.customer).maybeSingle()).data?.id;
        if (member) await db.rpc('set_membership_status', { p_member: member, p_status: 'cancelled' });
      }
    }
    return json({ received: true });
  } catch (e) {
    console.error(e);
    if (marked) await db.from('processed_events').delete().eq('id', `stripe:${event.id}`);
    return json({ error: 'failed' }, 500); // Stripe retries
  }
});
