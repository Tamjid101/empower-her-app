// Daily summary email for the studio admin (8am UK): today's classes, and yesterday's bookings,
// waiting-list joins, cancellations, new members, new Direct Debits and payments.
// Called by the database scheduler (with NOTIFY_SECRET) at 7:02 and 8:02 GMT; it only sends when
// it's 8am in the UK, once a day, and only if the summary is switched on in Admin → Settings.
// POST { "force": true } (with the service role key) sends now, for testing.
// POST { "preview": true } returns the email without sending it.
import { admin, env, json, safeEqual } from '../_shared/util.ts';

type Row = { who: string; class?: string; when?: string; late?: boolean; referred?: boolean; plan?: string | null };
type Today = { at: string; class: string; booked: number; capacity: number; waiting: number };
type Summary = { today: Today[]; booked: Row[]; waitlist: Row[]; cancelled: Row[]; new_members: Row[]; new_dd: Row[]; payments: { count: number; pence: number } };

const esc = (s: string) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const ukNow = () => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date())
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
};
const pounds = (p: number) => `£${(p / 100).toFixed(2).replace(/\.00$/, '')}`;

function section(title: string, rows: string[], empty?: string) {
  if (!rows.length && !empty) return '';
  return `<h2 style="font-size:15px;letter-spacing:1px;text-transform:uppercase;color:#FF56B4;margin:28px 0 8px">${esc(title)}</h2>` +
    (rows.length
      ? `<table style="width:100%;border-collapse:collapse;font-size:15px;line-height:22px">${rows.join('')}</table>`
      : `<p style="font-size:15px;color:#B8AEC2;margin:0">${esc(empty!)}</p>`);
}
const tr = (left: string, right = '') =>
  `<tr><td style="padding:7px 0;border-bottom:1px solid #2A2530;color:#F7F2F6">${left}</td><td style="padding:7px 0;border-bottom:1px solid #2A2530;color:#B8AEC2;text-align:right;white-space:nowrap">${right}</td></tr>`;

function render(s: Summary, dayLabel: string) {
  const counts = [
    s.booked.length && `${s.booked.length} booking${s.booked.length === 1 ? '' : 's'}`,
    s.cancelled.length && `${s.cancelled.length} cancellation${s.cancelled.length === 1 ? '' : 's'}`,
    s.new_members.length && `${s.new_members.length} new member${s.new_members.length === 1 ? '' : 's'}`,
    s.new_dd.length && `${s.new_dd.length} new Direct Debit${s.new_dd.length === 1 ? '' : 's'}`,
  ].filter(Boolean) as string[];
  const headline = counts.length ? counts.join(' · ') : 'A quiet day yesterday';
  const html = `<!doctype html><html><body style="margin:0;background:#0C0A10;font-family:Helvetica,Arial,sans-serif">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;color:#F7F2F6">
<div style="font-weight:800;font-size:13px;letter-spacing:2px;color:#FF56B4">EMPOWER HER CLUB · DAILY SUMMARY</div>
<h1 style="font-size:24px;line-height:30px;margin:14px 0 4px">${esc(headline)}</h1>
<p style="font-size:15px;color:#B8AEC2;margin:0">${esc(dayLabel)}</p>
${section('Today’s classes', s.today.map((c) => tr(`${esc(c.at)} · ${esc(c.class)}`, `${c.booked}/${c.capacity} booked${c.waiting ? ` · ${c.waiting} waiting` : ''}`)), 'No classes today.')}
${section('New bookings yesterday', s.booked.map((r) => tr(esc(r.who), `${esc(r.class!)} · ${esc(r.when!)}`)))}
${section('Joined a waiting list', s.waitlist.map((r) => tr(esc(r.who), `${esc(r.class!)} · ${esc(r.when!)}`)))}
${section('Cancellations', s.cancelled.map((r) => tr(`${esc(r.who)}${r.late ? ' <span style="color:#FFD166">(late)</span>' : ''}`, `${esc(r.class!)} · ${esc(r.when!)}`)))}
${section('New members', s.new_members.map((r) => tr(esc(r.who), r.referred ? 'invited by a friend' : '')))}
${section('New Direct Debits', s.new_dd.map((r) => tr(esc(r.who), esc(r.plan ?? ''))))}
${s.payments.count ? section('Payments received', [tr(`${s.payments.count} payment${s.payments.count === 1 ? '' : 's'}`, pounds(s.payments.pence))]) : ''}
<p style="font-size:13px;line-height:20px;color:#7E7490;margin-top:32px">Full details in the app: Profile → Studio dashboard.<br>
Turn this email off in Studio dashboard → Settings → Daily summary.</p></div></body></html>`;
  const text = [
    `Empower Her Club: daily summary, ${dayLabel}`, headline, '',
    'Today’s classes:', ...(s.today.length ? s.today.map((c) => `  ${c.at} ${c.class}: ${c.booked}/${c.capacity}${c.waiting ? `, ${c.waiting} waiting` : ''}`) : ['  none']),
    ...(s.booked.length ? ['', 'New bookings:', ...s.booked.map((r) => `  ${r.who}: ${r.class}, ${r.when}`)] : []),
    ...(s.cancelled.length ? ['', 'Cancellations:', ...s.cancelled.map((r) => `  ${r.who}${r.late ? ' (late)' : ''}: ${r.class}, ${r.when}`)] : []),
    ...(s.new_members.length ? ['', 'New members:', ...s.new_members.map((r) => `  ${r.who}`)] : []),
    ...(s.new_dd.length ? ['', 'New Direct Debits:', ...s.new_dd.map((r) => `  ${r.who}${r.plan ? ` (${r.plan})` : ''}`)] : []),
  ].join('\n');
  return { subject: `Empower Her: ${headline}`, html, text };
}

Deno.serve(async (req) => {
  const auth = req.headers.get('Authorization') ?? '';
  const secret = Deno.env.get('NOTIFY_SECRET');
  const isService = safeEqual(auth, `Bearer ${env('SUPABASE_SERVICE_ROLE_KEY')}`);
  if (!(secret && safeEqual(auth, `Bearer ${secret}`)) && !isService) return json({ error: 'forbidden' }, 403);
  const body = (await req.json().catch(() => ({}))) as { force?: boolean; preview?: boolean };
  const force = isService && body.force === true;
  const preview = body.preview === true;

  const { day, hour } = ukNow();
  if (!force && !preview && hour !== 8) return json({ skipped: 'not 8am in the UK' });
  const db = admin();
  const { data: st } = await db.from('settings').select('daily_summary, daily_summary_last').single();
  if (!force && !preview && (!st?.daily_summary || st.daily_summary_last === day)) return json({ skipped: st?.daily_summary ? 'already sent today' : 'switched off' });

  const { data: summary, error } = await db.rpc('_daily_summary', { p_day: day });
  if (error) return json({ error: error.message }, 500);
  const s = summary as Summary;
  const nothing = !s.today.length && !s.booked.length && !s.waitlist.length && !s.cancelled.length && !s.new_members.length && !s.new_dd.length && !s.payments.count;

  if (preview) {
    const label = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' });
    return json({ nothing, ...render(s, label) });
  }

  // mark the day done first, so a retry never sends twice
  if (!force) await db.from('settings').update({ daily_summary_last: day }).eq('id', true);
  if (nothing && !force) return json({ skipped: 'nothing to report' });

  const { data: admins } = await db.from('profiles').select('email').eq('role', 'admin').eq('email_opt_in', true).not('email', 'is', null);
  const to = (admins ?? []).map((a: { email: string }) => a.email);
  const resend = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM');
  if (!to.length || !resend || !from) return json({ skipped: 'no admin email or email not set up' });

  const label = new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'Europe/London', weekday: 'long', day: 'numeric', month: 'long' });
  const mail = render(s, label);
  const res = await fetch('https://api.resend.com/emails/batch', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resend}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(to.map((email) => ({ from, to: [email], subject: mail.subject, html: mail.html, text: mail.text }))),
  });
  if (!res.ok) {
    console.error('daily-summary email failed', res.status, await res.text());
    return json({ error: 'email_failed' }, 502);
  }
  return json({ sent: to.length });
});
