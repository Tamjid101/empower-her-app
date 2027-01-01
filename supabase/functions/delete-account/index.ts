// A member deletes her account from the app (required by Apple and Google), or a studio admin
// deletes a member's account ({ member_id }); admins' own accounts can't be deleted this way.
// Stops her Direct Debit first, then removes her login; her profile,
// bookings, credits and notes go with it. Payment records are kept, without her name, for the accounts.
import { gocardless } from '../_shared/gocardless.ts';
import { liveSubscriptionsFor } from '../_shared/members.ts';
import { admin, caller, cors, json } from '../_shared/util.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    const user = await caller(req);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const db = admin();
    const body = (await req.json().catch(() => ({}))) as { member_id?: string };
    let target = { id: user.id, email: user.email as string | undefined };
    if (body.member_id && body.member_id !== user.id) {
      const { data: me } = await db.from('profiles').select('role').eq('id', user.id).single();
      if (me?.role !== 'admin') return json({ error: 'not_allowed' }, 403);
      const { data: them } = await db.from('profiles').select('id, role, email').eq('id', body.member_id).maybeSingle();
      if (!them) return json({ error: 'member_not_found' }, 404);
      if (them.role === 'admin') return json({ error: 'not_allowed' }, 403); // remove their admin access first
      target = { id: them.id, email: them.email };
    }
    const { data: p } = await db.from('profiles').select('email,gocardless_customer_id,gocardless_subscription_id').eq('id', target.id).single();

    // stop every Direct Debit she pays the studio (linked to the app or set up before it, found by
    // email) before her account goes. If that can't be checked, don't delete: she'd keep paying.
    if (Deno.env.get('GOCARDLESS_ACCESS_TOKEN')) {
      for (const s of await liveSubscriptionsFor({ ...p, email: p?.email ?? target.email })) {
        await gocardless('POST', `subscriptions/${s.id}/actions/cancel`, { data: {} });
      }
    } else if (p?.gocardless_customer_id || p?.gocardless_subscription_id) {
      return json({ error: 'delete_failed' }, 500);
    }

    const { error } = await db.auth.admin.deleteUser(target.id);
    if (error) throw error;
    return json({ deleted: true });
  } catch (e) {
    console.error(e);
    return json({ error: 'delete_failed' }, 500);
  }
});
