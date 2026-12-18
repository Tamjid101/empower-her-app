// Stripe tells us about pay-as-you-go card payments here. Point a Stripe webhook at this
// function with the events: checkout.session.completed, checkout.session.async_payment_succeeded,
// checkout.session.expired
import { verifyStripe } from '../_shared/stripe.ts';
import { admin, json } from '../_shared/util.ts';

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await verifyStripe(raw, req.headers.get('Stripe-Signature')))) return json({ error: 'bad_signature' }, 400);
  const event = JSON.parse(raw);
  const db = admin();
  const obj = event.data?.object ?? {};
  const meta = obj.metadata ?? {};
  if (meta.kind !== 'payg' || !meta.member_id || !meta.session_id) return json({ ignored: true });

  try {
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)) {
      if (obj.payment_status !== 'paid') return json({ waiting: 'payment not cleared yet' });
      const { data, error } = await db.rpc('record_payg_payment', {
        p_event: `stripe:${event.id}`,
        p_member: meta.member_id,
        p_session: meta.session_id,
        p_ref: obj.payment_intent ?? obj.id, // one payment, whichever event reports it
        p_amount: obj.amount_total ?? 0,
      });
      if (error) throw error;
      return json({ result: data });
    }
    if (event.type === 'checkout.session.expired') {
      // only if the space was held for this page; a newer checkout she opened keeps it
      const until = obj.expires_at ? new Date(obj.expires_at * 1000).toISOString() : null;
      const { error } = await db.rpc('release_payment_hold', { p_member: meta.member_id, p_session: meta.session_id, p_until: until });
      if (error) throw error;
    }
    return json({ received: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'failed' }, 500); // Stripe retries; record_payg_payment ignores repeats
  }
});
