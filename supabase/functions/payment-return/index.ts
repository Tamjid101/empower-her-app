// Stripe and GoCardless send members here when they finish (or leave) a payment page.
// The phone app gets a link that closes the payment window. The web app (installed from
// the browser) gets sent back to the page she came from, on the studio's own web address.
Deno.serve((req) => {
  const q = new URL(req.url).searchParams;
  const status = q.get('status') ?? 'done';
  const safe = ['success', 'cancelled', 'portal'].includes(status) ? status : 'done';
  const back = q.get('back');
  const web = Deno.env.get('APP_WEB_URL')?.replace(/\/$/, '');
  if (web && back && /^\/[A-Za-z0-9/_-]*$/.test(back)) {
    return new Response(null, { status: 302, headers: { Location: `${web}${back}?payment=${safe}` } });
  }
  return new Response(null, { status: 302, headers: { Location: `empowerher://membership?payment=${safe}` } });
});
