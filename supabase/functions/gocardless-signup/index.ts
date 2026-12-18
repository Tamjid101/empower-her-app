// Starts a Direct Debit membership: returns a GoCardless page where the member sets up her mandate.
// Once it's set up, gocardless-webhook starts the monthly subscription.
import { gocardless } from '../_shared/gocardless.ts';
import { liveSubscriptionsFor, memberForSubscription } from '../_shared/members.ts';
import { admin, caller, cors, json, returnUrl } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const { tier_id, web } = await req.json();
    const db = admin();
    const { data: tier } = await db.from('tiers').select('*').eq('id', tier_id).eq('active', true).maybeSingle();
    if (!tier || tier.price_pence <= 0) return json({ error: 'plan_not_ready' }, 400);
    const { data: p } = await db.from('profiles').select('*').eq('id', user.id).single();
    if (p.gocardless_subscription_id) return json({ error: 'already_subscribed' }, 409);
    // already paying the studio by Direct Debit (e.g. set up before the app): link it instead of
    // starting a second one, so she isn't charged twice
    const live = await liveSubscriptionsFor({ email: p.email ?? user.email, gocardless_customer_id: p.gocardless_customer_id });
    if (live.length) {
      for (const s of live) {
        const found = await memberForSubscription(db, s);
        if (found?.tier && ['none', 'cancelled'].includes(p.membership_status)) {
          await db.from('profiles').update({ tier_id: found.tier.id, membership_status: 'active' }).eq('id', user.id);
        }
      }
      return json({ error: 'already_subscribed' }, 409);
    }

    const { billing_requests: br } = await gocardless('POST', 'billing_requests', {
      billing_requests: {
        mandate_request: { scheme: 'bacs' },
        metadata: { member_id: user.id, tier_id: tier.id },
        ...(p.gocardless_customer_id ? { links: { customer: p.gocardless_customer_id } } : {}),
      },
    });
    const [given, ...rest] = String(p.full_name ?? '').trim().split(/\s+/);
    const { billing_request_flows: flow } = await gocardless('POST', 'billing_request_flows', {
      billing_request_flows: {
        redirect_uri: returnUrl('success', web ? '/membership' : undefined),
        exit_uri: returnUrl('cancelled', web ? '/membership' : undefined),
        links: { billing_request: br.id },
        prefilled_customer: { email: p.email ?? user.email, given_name: given || undefined, family_name: rest.join(' ') || undefined },
      },
    });
    return json({ url: flow.authorisation_url });
  } catch (e) {
    console.error(e);
    return json({ error: 'signup_failed' }, 500);
  }
});
