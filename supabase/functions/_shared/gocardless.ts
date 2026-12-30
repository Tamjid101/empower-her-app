// Minimal GoCardless API client using fetch.
import { env, hmacHex, safeEqual } from './util.ts';

// GOCARDLESS_API_BASE is only set by local tests (to a stand-in server)
const base = () =>
  Deno.env.get('GOCARDLESS_API_BASE') ?? (Deno.env.get('GOCARDLESS_ENVIRONMENT') === 'live' ? 'https://api.gocardless.com' : 'https://api-sandbox.gocardless.com');

// deno-lint-ignore no-explicit-any
export async function gocardless(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown, idempotencyKey?: string): Promise<any> {
  const res = await fetch(`${base()}/${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env('GOCARDLESS_ACCESS_TOKEN')}`,
      'GoCardless-Version': '2015-07-06',
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`GoCardless ${path}: ${data?.error?.message ?? res.status}`);
  return data;
}

// the date of a subscription's next Direct Debit: one already created but not yet collected counts
// (it's no longer in upcoming_payments), else the first upcoming one. null if there's none.
export async function nextChargeDate(subscriptionId: string): Promise<string | null> {
  const { subscriptions: sub } = await gocardless('GET', `subscriptions/${subscriptionId}`);
  if (sub.status !== 'active') return null;
  let next: string | null = (sub.upcoming_payments ?? [])[0]?.charge_date ?? null;
  const since = new Date(Date.now() - 45 * 86400000).toISOString();
  const { payments } = await gocardless('GET', `payments?subscription=${subscriptionId}&created_at[gte]=${encodeURIComponent(since)}&limit=50`);
  for (const p of payments ?? []) {
    if (['pending_customer_approval', 'pending_submission', 'submitted'].includes(p.status) && (!next || p.charge_date < next)) next = p.charge_date;
  }
  return next;
}

// Webhook-Signature is the hex HMAC-SHA256 of the raw body with the endpoint secret.
export async function verifyGoCardless(raw: string, header: string | null) {
  if (!header) return false;
  return safeEqual(header, await hmacHex(env('GOCARDLESS_WEBHOOK_SECRET'), raw));
}
