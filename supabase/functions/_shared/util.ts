// Shared helpers for the server functions (Supabase Edge Functions, Deno).
import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export const env = (name: string): string => {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`Missing secret ${name}`);
  return v;
};

// full access: only ever used inside these functions
export const admin = (): SupabaseClient =>
  createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

// the signed-in member who called the function, or null
export async function caller(req: Request) {
  const auth = req.headers.get('Authorization');
  if (!auth) return null;
  const client = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false },
  });
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// where the payment pages send people back to (this project's payment-return function)
// where Stripe and GoCardless send members afterwards. `back` is a page of the web app (the
// installable version); without it, payment-return opens the phone app instead.
export const returnUrl = (status: string, back?: string) =>
  `${env('SUPABASE_URL')}/functions/v1/payment-return?status=${status}` +
  (back && /^\/[A-Za-z0-9/_-]*$/.test(back) ? `&back=${encodeURIComponent(back)}` : '');

// constant-time comparison for webhook signatures
export function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacHex(secret: string, message: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
