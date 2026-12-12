// Works out which member (and plan) a GoCardless subscription belongs to.
// Subscriptions set up in the app carry the member in their metadata. Ones the studio set up
// before the app (through Bookwhen or the GoCardless dashboard) are matched by the customer's
// email, then linked so it only has to be worked out once.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { gocardless } from './gocardless.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
type Tier = { id: string; name: string; price_pence: number };

export async function memberForSubscription(db: SupabaseClient, sub: Any): Promise<{ member: string; tier: Tier } | null> {
  let member: string | undefined = sub.metadata?.member_id;
  let customerId: string | undefined;

  if (!member) {
    const { data } = await db.from('profiles').select('id').eq('gocardless_subscription_id', sub.id).maybeSingle();
    member = data?.id;
  }
  if (!member && sub.links?.mandate) {
    const { mandates } = await gocardless('GET', `mandates/${sub.links.mandate}`);
    customerId = mandates.links?.customer;
    const { data: byCustomer } = await db.from('profiles').select('id').eq('gocardless_customer_id', customerId).maybeSingle();
    member = byCustomer?.id;
    if (!member && customerId) {
      const { customers } = await gocardless('GET', `customers/${customerId}`);
      const email = String(customers.email ?? '').trim();
      if (email) {
        const { data: byEmail } = await db.from('profiles').select('id').ilike('email', email.replace(/[\\%_]/g, '\\$&'));
        if (byEmail?.length === 1) member = byEmail[0].id;
      }
    }
  }
  if (!member) return null;

  let tier: Tier | null = null;
  if (sub.metadata?.tier_id) tier = (await db.from('tiers').select('id,name,price_pence').eq('id', sub.metadata.tier_id).maybeSingle()).data;
  if (!tier) {
    const { data } = await db.from('tiers').select('id,name,price_pence').eq('price_pence', sub.amount).eq('active', true);
    if (data?.length === 1) tier = data[0];
  }
  if (!tier) {
    const { data: p } = await db.from('profiles').select('tier:tiers(id,name,price_pence)').eq('id', member).single();
    tier = (p?.tier as unknown as Tier) ?? null;
  }
  if (!tier) return null;

  // remember the link (and label the subscription) for next time
  if (!sub.metadata?.member_id) {
    await db
      .from('profiles')
      .update({ gocardless_subscription_id: sub.id, ...(customerId ? { gocardless_customer_id: customerId } : {}) })
      .eq('id', member)
      .is('gocardless_subscription_id', null);
    await gocardless('PUT', `subscriptions/${sub.id}`, { subscriptions: { metadata: { ...(sub.metadata ?? {}), member_id: member, tier_id: tier.id } } }).catch((e) =>
      console.warn('Could not label subscription', sub.id, e),
    );
  }
  return { member, tier };
}
