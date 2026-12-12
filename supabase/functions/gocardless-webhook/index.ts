// GoCardless tells us about Direct Debits here. Point a GoCardless webhook endpoint at this function.
import { gocardless, verifyGoCardless } from '../_shared/gocardless.ts';
import { admin, json } from '../_shared/util.ts';
import { memberForSubscription } from '../_shared/members.ts';

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(async (req) => {
  const raw = await req.text();
  if (!(await verifyGoCardless(raw, req.headers.get('Webhook-Signature')))) return json({ error: 'bad_signature' }, 498);
  const { events } = JSON.parse(raw) as { events: Any[] };
  const db = admin();

  const tierById = async (id: string) => (await db.from('tiers').select('*').eq('id', id).maybeSingle()).data;
  const subscription = async (id: string) => (await gocardless('GET', `subscriptions/${id}`)).subscriptions;

  for (const ev of events) {
    const key = `gocardless:${ev.id}`;
    let marked = false;
    const firstTime = async () => {
      marked = !(await db.from('processed_events').insert({ id: key })).error;
      return marked;
    };
    try {
      // mandate set up in the app: start the monthly subscription for the chosen plan
      if (ev.resource_type === 'billing_requests' && ev.action === 'fulfilled' && (await firstTime())) {
        const { billing_requests: br } = await gocardless('GET', `billing_requests/${ev.links.billing_request}`);
        const member = br.metadata?.member_id;
        const tier = await tierById(br.metadata?.tier_id);
        const mandate = br.links?.mandate_request_mandate;
        if (!member || !tier || !mandate) throw new Error(`Incomplete billing request ${br.id}`);
        const { subscriptions: sub } = await gocardless(
          'POST',
          'subscriptions',
          {
            subscriptions: {
              amount: tier.price_pence,
              currency: 'GBP',
              interval_unit: 'monthly',
              name: `Empower Her ${tier.name}`,
              metadata: { member_id: member, tier_id: tier.id },
              links: { mandate },
            },
          },
          `subscription-${br.id}`,
        );
        await db
          .from('profiles')
          .update({ gocardless_customer_id: br.links.customer, gocardless_subscription_id: sub.id, tier_id: tier.id })
          .eq('id', member);
      }

      // a monthly payment has been collected: top up credits (record_period_payment ignores repeats)
      else if (ev.resource_type === 'payments' && ev.action === 'confirmed') {
        const { payments: pay } = await gocardless('GET', `payments/${ev.links.payment}`);
        if (!pay.links?.subscription) continue; // one-off payments taken in GoCardless itself
        const sub = await subscription(pay.links.subscription);
        const found = await memberForSubscription(db, sub);
        if (!found) {
          // a Direct Debit from someone with no app account yet: keep a record so the studio sees it
          if (await firstTime()) {
            await db.from('payments').upsert(
              { member_id: null, provider: 'gocardless', provider_ref: pay.id, amount_pence: pay.amount, description: `Direct Debit not linked to a member (${sub.name ?? sub.id})` },
              { onConflict: 'provider_ref', ignoreDuplicates: true },
            );
          }
          continue;
        }
        const { error } = await db.rpc('record_period_payment', {
          p_event: key,
          p_member: found.member,
          p_tier: found.tier.id,
          p_provider: 'gocardless',
          p_ref: pay.id,
          p_amount: pay.amount,
          p_description: `${found.tier.name} membership`,
        });
        if (error) throw error;
      }

      // a payment failed or was reversed
      else if (ev.resource_type === 'payments' && ['failed', 'charged_back', 'late_failure_settled'].includes(ev.action) && (await firstTime())) {
        const { payments: pay } = await gocardless('GET', `payments/${ev.links.payment}`);
        if (pay.links?.subscription) {
          const found = await memberForSubscription(db, await subscription(pay.links.subscription));
          if (found) await db.rpc('set_membership_status', { p_member: found.member, p_status: 'past_due' });
        }
      }

      // paused or resumed (from the app or in the GoCardless dashboard)
      else if (ev.resource_type === 'subscriptions' && ['paused', 'resumed'].includes(ev.action) && (await firstTime())) {
        const found = await memberForSubscription(db, await subscription(ev.links.subscription));
        if (found) {
          const { error } = await db.rpc('_set_paused', { p_member: found.member, p_paused: ev.action === 'paused' });
          if (error) throw error;
        }
      }

      // subscription stopped (cancelled by the member, her bank, the studio, or ended)
      else if (ev.resource_type === 'subscriptions' && ['cancelled', 'finished'].includes(ev.action) && (await firstTime())) {
        const found = await memberForSubscription(db, await subscription(ev.links.subscription));
        if (found) {
          await db.from('profiles').update({ gocardless_subscription_id: null }).eq('id', found.member).eq('gocardless_subscription_id', ev.links.subscription);
          await db.rpc('set_membership_status', { p_member: found.member, p_status: 'cancelled' });
        }
      }
    } catch (e) {
      console.error(e);
      if (marked) await db.from('processed_events').delete().eq('id', key);
      return json({ error: 'failed' }, 500); // GoCardless retries the whole batch; handled events are skipped
    }
  }
  return new Response(null, { status: 204 });
});
