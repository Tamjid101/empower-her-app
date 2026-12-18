// Pay as you go: holds a space in the class and returns a Stripe Checkout page to pay for it.
// stripe-webhook books the class when the payment goes through.
import { stripe } from '../_shared/stripe.ts';
import { admin, caller, cors, json, returnUrl } from '../_shared/util.ts';

const KNOWN = ['class_not_found', 'class_cancelled', 'class_started', 'already_booked', 'class_full'];

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  let held: { member: string; session: string } | null = null;
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const { session_id, web } = await req.json();
    if (typeof session_id !== 'string') return json({ error: 'class_not_found' }, 400);
    const db = admin();

    // checks the class and holds a space for the member while she pays
    const { data, error } = await db.rpc('start_payg_hold', { p_member: user.id, p_session: session_id });
    if (error) {
      const code = KNOWN.find((k) => error.message.includes(k));
      if (code) return json({ error: code }, 409);
      throw error;
    }
    const hold = data[0] as { price_pence: number; class_name: string; starts_at: string; hold_until: string };
    held = { member: user.id, session: session_id };
    if (hold.price_pence <= 0) {
      await db.rpc('release_payment_hold', { p_member: user.id, p_session: session_id });
      return json({ error: 'plan_not_ready' }, 400);
    }

    const { data: p } = await db.from('profiles').select('email,full_name,stripe_customer_id').eq('id', user.id).single();
    let customer = p?.stripe_customer_id as string | null;
    if (!customer) {
      const c = await stripe('POST', 'customers', { email: p?.email ?? user.email, name: p?.full_name, metadata: { member_id: user.id } }, `customer-${user.id}`);
      customer = c.id as string;
      await db.from('profiles').update({ stripe_customer_id: customer }).eq('id', user.id);
    }

    const when = new Date(hold.starts_at).toLocaleString('en-GB', {
      timeZone: 'Europe/London', weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
    const meta = { kind: 'payg', member_id: user.id, session_id };
    const session = await stripe('POST', 'checkout/sessions', {
      mode: 'payment',
      customer,
      client_reference_id: user.id,
      line_items: [{
        quantity: 1,
        price_data: { currency: 'gbp', unit_amount: hold.price_pence, product_data: { name: `${hold.class_name}, ${when}` } },
      }],
      metadata: meta,
      payment_intent_data: { metadata: meta },
      // Stripe's shortest allowed: 30 minutes. The space is held a minute longer.
      expires_at: Math.floor(Date.now() / 1000) + 30 * 60 + 30,
      success_url: returnUrl('success', web ? `/class/${session_id}` : undefined),
      cancel_url: returnUrl('cancelled', web ? `/class/${session_id}` : undefined),
    });
    return json({ url: session.url, hold_until: hold.hold_until });
  } catch (e) {
    console.error(e);
    // the payment page couldn't be made: give the space back rather than block it for half an hour
    if (held) await admin().rpc('release_payment_hold', { p_member: held.member, p_session: held.session }).then(() => {}, () => {});
    return json({ error: 'checkout_failed' }, 500);
  }
});
