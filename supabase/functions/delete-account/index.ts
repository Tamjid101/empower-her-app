// A member deletes her account from the app (required by Apple and Google).
// Stops her Direct Debit first, then removes her login; her profile,
// bookings, credits and notes go with it. Payment records are kept, without her name, for the accounts.
import { gocardless } from '../_shared/gocardless.ts';
import { admin, caller, cors, json } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const db = admin();
    const { data: p } = await db.from('profiles').select('gocardless_customer_id').eq('id', user.id).single();

    if (p?.gocardless_customer_id && Deno.env.get('GOCARDLESS_ACCESS_TOKEN')) {
      const { subscriptions } = await gocardless('GET', `subscriptions?customer=${p.gocardless_customer_id}&limit=20`);
      for (const s of subscriptions)
        if (['active', 'pending_customer_approval', 'paused'].includes(s.status)) await gocardless('POST', `subscriptions/${s.id}/actions/cancel`, { data: {} });
    }

    const { error } = await db.auth.admin.deleteUser(user.id);
    if (error) throw error;
    return json({ deleted: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'delete_failed' }, 500);
  }
});
