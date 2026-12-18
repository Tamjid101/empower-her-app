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
        if (!found.tier) {
          // it's her Direct Debit, but the amount doesn't match a plan: Fatima sets her plan on her profile
          unmatched.push({ name: `${p?.full_name || sub.name || sub.id}: found her, but set her plan on her profile`, amount_pence: sub.amount });
          continue;
        }
        // switch her on only if she wasn't already: a failed payment (past_due) or a pause stays as it is
        const turnOn = ['none', 'cancelled'].includes(p?.membership_status ?? 'none');
        const { error } = await db
          .from('profiles')
          .update({ tier_id: found.tier.id, ...(turnOn ? { membership_status: 'active' } : {}) })
          .eq('id', found.member);
        if (error) throw error;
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
