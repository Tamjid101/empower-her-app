// Sends queued messages (confirmations, reminders, waiting-list news, announcements) by push and email.
// Runs every minute from the database scheduler; only the service role key may call it.
// Email uses Resend (resend.com): set RESEND_API_KEY and EMAIL_FROM, e.g. "Empower Her Club <bookings@empowerherclub.co.uk>".
import { admin, env, json, safeEqual } from '../_shared/util.ts';

type Note = { id: number; member_id: string | null; title: string; body: string; kind: string; send_email: boolean; session_id: string | null };
type Person = { id: string; email: string | null; full_name: string; expo_push_token: string | null; email_opt_in: boolean };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const emailHtml = (n: Note, name: string) => `<!doctype html><html><body style="margin:0;background:#0C0A10;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:520px;margin:0 auto;padding:32px 24px;color:#F7F2F6">
<div style="font-weight:800;font-size:13px;letter-spacing:2px;color:#FF56B4">EMPOWER HER CLUB</div>
<h1 style="font-size:24px;margin:16px 0 8px">${esc(n.title)}</h1>
<p style="font-size:16px;line-height:24px;color:#B8AEC2">Hi ${esc(name || 'there')},</p>
<p style="font-size:16px;line-height:24px;color:#F7F2F6">${esc(n.body)}</p>
<p style="font-size:13px;line-height:20px;color:#7E7490;margin-top:32px">Private Studio Gym, Woodford IG8 0AX · 07960 405088<br>
You can turn these emails off in the app under Profile → Booking emails.</p></div></body></html>`;

Deno.serve(async (req) => {
  if (!safeEqual(req.headers.get('Authorization') ?? '', `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`)) return json({ error: 'forbidden' }, 403);
  const db = admin();
  const { data: notes, error } = await db.rpc('claim_notifications', { p_limit: 100 });
  if (error) return json({ error: error.message }, 500);
  if (!notes?.length) return json({ sent: 0 });

  // everyone who needs a message in this batch
  const needAll = (notes as Note[]).some((n) => !n.member_id);
  const ids = [...new Set((notes as Note[]).map((n) => n.member_id).filter(Boolean))] as string[];
  const cols = 'id,email,full_name,expo_push_token,email_opt_in';
  const { data: people } = needAll
    ? await db.from('profiles').select(cols)
    : await db.from('profiles').select(cols).in('id', ids);
  const byId = new Map((people as Person[] ?? []).map((p) => [p.id, p]));
  const resend = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM');

  let sent = 0;
  for (const n of notes as Note[]) {
    const to = n.member_id ? [byId.get(n.member_id)].filter(Boolean) as Person[] : (people as Person[]);
    const errors: string[] = [];

    // push, 100 at a time
    const push = to.filter((p) => p.expo_push_token);
    for (let i = 0; i < push.length; i += 100) {
      const chunk = push.slice(i, i + 100);
      try {
        const res = await fetch('https://exp.host/--/api/v2/push/send', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(chunk.map((p) => ({ to: p.expo_push_token, title: n.title, body: n.body, sound: 'default', data: { kind: n.kind, session_id: n.session_id } }))),
        });
        const out = await res.json();
        // forget phones that uninstalled the app
        (out.data ?? []).forEach((t: { status: string; details?: { error?: string } }, j: number) => {
          if (t.details?.error === 'DeviceNotRegistered') db.from('profiles').update({ expo_push_token: null }).eq('id', chunk[j].id).then(() => {});
        });
        if (!res.ok) errors.push(`push ${res.status}`);
      } catch (e) {
        errors.push(`push ${e}`);
      }
    }

    // email, 100 at a time
    if (n.send_email && resend && from) {
      const mail = to.filter((p) => p.email && p.email_opt_in);
      for (let i = 0; i < mail.length; i += 100) {
        try {
          const res = await fetch('https://api.resend.com/emails/batch', {
            method: 'POST',
            headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
            body: JSON.stringify(mail.slice(i, i + 100).map((p) => ({ from, to: [p.email], subject: n.title, html: emailHtml(n, p.full_name), text: `${n.body}\n\nEmpower Her Club` }))),
          });
          if (!res.ok) errors.push(`email ${res.status} ${await res.text()}`);
        } catch (e) {
          errors.push(`email ${e}`);
        }
      }
    }

    await db
      .from('notifications')
      .update({ email_sent_at: n.send_email ? new Date().toISOString() : null, error: errors.length ? errors.join('; ').slice(0, 1000) : null })
      .eq('id', n.id);
    sent++;
  }
  return json({ sent });
});
