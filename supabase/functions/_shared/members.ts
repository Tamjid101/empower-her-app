// Works out which member (and plan) a GoCardless subscription belongs to.
// Subscriptions set up in the app carry the member in their metadata. Ones the studio set up
// before the app (through Bookwhen or the GoCardless dashboard) are matched by the customer's
// email, then linked so it only has to be worked out once.
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { gocardless } from './gocardless.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
type Tier = { id: string; name: string; price_pence: number };

// tier is null when she's found but her plan can't be worked out (old price, no plan set in the app)
export async function memberForSubscription(db: SupabaseClient, sub: Any): Promise<{ member: string; tier: Tier | null } | null> {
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

  // remember the link (and label the subscription) for next time
  if (!sub.metadata?.member_id) {
    await db
      .from('profiles')
      .update({ gocardless_subscription_id: sub.id, ...(customerId ? { gocardless_customer_id: customerId } : {}) })
      .eq('id', member)
      .is('gocardless_subscription_id', null);
    const label = { ...(sub.metadata ?? {}), member_id: member, ...(tier ? { tier_id: tier.id } : {}) };
    await gocardless('PUT', `subscriptions/${sub.id}`, { subscriptions: { metadata: label } }).catch((e) =>
      console.warn('Could not label subscription', sub.id, e),
    );
  }
  return { member, tier };
}

// Subscriptions that are still collecting (or will again).
export const LIVE_STATUSES = ['active', 'pending_customer_approval', 'paused'];

// Direct Debits the studio already collects from this person: by her linked subscription and
// customer, and by email (members who paid before the app have a separate GoCardless customer).
export async function liveSubscriptionsFor(p: { email?: string | null; gocardless_customer_id?: string | null; gocardless_subscription_id?: string | null }): Promise<Any[]> {
  const found = new Map<string, Any>();
  const keep = (s: Any) => { if (s && LIVE_STATUSES.includes(s.status)) found.set(s.id, s); };
  if (p.gocardless_subscription_id) keep((await gocardless('GET', `subscriptions/${p.gocardless_subscription_id}`).catch(() => null))?.subscriptions);
  const customers = new Set<string>(p.gocardless_customer_id ? [p.gocardless_customer_id] : []);
  const want = String(p.email ?? '').trim().toLowerCase();
  if (want) {
    let after: string | undefined;
    do {
      const page = await gocardless('GET', `customers?limit=500${after ? `&after=${after}` : ''}`);
      for (const c of page.customers ?? []) if (String(c.email ?? '').trim().toLowerCase() === want) customers.add(c.id);
      after = page.meta?.cursors?.after ?? undefined;
    } while (after);
  }
  for (const id of customers) {
    const { subscriptions } = await gocardless('GET', `subscriptions?customer=${id}&limit=100`);
    for (const s of subscriptions ?? []) keep(s);
  }
  return [...found.values()];
}
