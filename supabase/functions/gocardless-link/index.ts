// Studio admins: links the Direct Debits members already pay (set up before the app) to their
// app accounts by email, so nobody has to sign a new mandate. Safe to run more than once.
import { gocardless } from '../_shared/gocardless.ts';
import { memberForSubscription } from '../_shared/members.ts';
import { admin, caller, cors, json } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const db = admin();
    const { data: me } = await db.from('profiles').select('role').eq('id', user.id).single();
    if (me?.role !== 'admin') return json({ error: 'not_allowed' }, 403);

    const linked: string[] = [];
    const unmatched: { name: string; amount_pence: number }[] = [];
    let after: string | undefined;
    do {
      const page = await gocardless('GET', `subscriptions?status=active&limit=200${after ? `&after=${after}` : ''}`);
      for (const sub of page.subscriptions) {
        const found = await memberForSubscription(db, sub);
        if (!found) {
          unmatched.push({ name: sub.name ?? sub.id, amount_pence: sub.amount });
          continue;
        }
        const { data: p } = await db.from('profiles').select('full_name,membership_status').eq('id', found.member).single();
        await db
          .from('profiles')
          .update({ tier_id: found.tier.id, ...(p?.membership_status === 'paused' ? {} : { membership_status: 'active' }) })
          .eq('id', found.member);
        linked.push(`${p?.full_name || 'Member'} (${found.tier.name})`);
      }
      after = page.meta?.cursors?.after ?? undefined;
    } while (after);
    return json({ linked, unmatched });
  } catch (e) {
    console.error(e);
    return json({ error: 'link_failed' }, 500);
  }
});
