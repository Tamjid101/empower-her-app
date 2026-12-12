// Stripe and GoCardless send members here when they finish (or leave) a payment page.
// It hands them straight back to the app, which closes the payment window.
Deno.serve((req) => {
  const status = new URL(req.url).searchParams.get('status') ?? 'done';
  const safe = ['success', 'cancelled', 'portal'].includes(status) ? status : 'done';
  return new Response(null, { status: 302, headers: { Location: `empowerher://membership?payment=${safe}` } });
});
