# Going live: setup steps

Everything here is done once. Keys marked **secret** go only into Supabase function secrets, never into the app or this repo.

## 1. Supabase (database, sign-in, server functions)

> **Done 14 Dec 2026.** Project `empower-her` (ref `bwjtlcmushgbchvfwkra`, West EU / Ireland, Free plan).
> pg_cron and pg_net on; both vault secrets set; all migrations and the seed loaded (3 plans, 2 class types,
> 10 weekly slots, 6 scheduled jobs); 6-digit codes that last 10 minutes; all 9 functions deployed; `app/.env` filled in locally.
> Custom SMTP through Resend is on, sending as `Empower Her Club <bookings@empowerherclub.co.uk>` (domain verified in Resend, Ireland;
> DNS records added at Hosterwise). The functions' `RESEND_API_KEY` (sending only, this domain only) and `EMAIL_FROM` secrets are set and both sign-in emails show the 6-digit code
> in the studio's black and pink. All 98 booking-rule tests pass on the live database (run in a transaction that's rolled back,
> so no test data is left), and all 6 scheduled jobs run without failures.
> **Still to do:** step 7 once Fatima signs in, and move to the Pro plan before launch
> (free projects pause after a week without use).

1. Create a project at supabase.com (region: London).
2. **Database → Extensions:** turn on `pg_cron` and `pg_net` first. The database setup schedules the timetable, reminders, credit expiry, held spaces and message sending only if they're on.
3. **Vault → New secret** (the message sender reads these):
   - `project_url`: `https://<project-ref>.supabase.co`
   - `service_role_key`: the service role key (**secret**)
4. Link this repo and load the database:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push            # runs everything in supabase/migrations
   psql "<connection string>" -f supabase/seed.sql   # plans, class types, Fatima, her usual weekly timetable
   ```
   Check **Integrations → Cron** lists the jobs. If you turned the extensions on after this step, run `select cron.schedule(...)` for each job from the migrations by hand.
5. **Authentication → Sign In / Providers → Email:** turn on "Email OTP", set the code length to 6. Under **Email Templates → Magic Link**, put `{{ .Token }}` in the email so members get a code.
6. **Authentication → SMTP:** use Resend's SMTP details (section 4) so sign-in emails come from the studio's address.
7. Make Fatima an admin. After she signs in once, run in **SQL editor**:
   ```sql
   update profiles set role = 'admin' where email = 'her@email';
   ```

## 2. Stripe (pay-as-you-go card payments)

Stripe is only used for pay as you go (£13 a class, set in Settings). No products or prices are needed: the app sends the price with each payment.

1. **Developers → API keys:** copy the secret key (`sk_live_…`; use `sk_test_…` first).
2. **Developers → Webhooks → Add endpoint:** `https://<project-ref>.supabase.co/functions/v1/stripe-webhook`, with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `checkout.session.expired`. Copy the signing secret.

## 3. GoCardless (memberships by Direct Debit)

1. **Developers → Create access token** (read-write). Use a sandbox account first to test.
2. **Developers → Create webhook endpoint:** `https://<project-ref>.supabase.co/functions/v1/gocardless-webhook`. Copy the secret.
3. Plan prices come from the app (Settings → Plans: Bronze £46, Silver £80, Gold £90). Nothing to create in GoCardless.
4. **Members who already pay by Direct Debit** (set up before the app): once they've signed up in the app with the same email they use with GoCardless, go to **Studio dashboard → Members → Link Direct Debits**. Their existing Direct Debit is linked to their account, so nobody signs a new mandate. It lists anyone it couldn't match. Credits start from their next payment; add this month's by hand (member → Adjust credits).
5. Turn off Bookwhen's own GoCardless collection for anyone moved over, so they aren't charged twice.

## 4. Resend (emails)

Create an account, add and verify the studio's domain (empowerherclub.co.uk), and create an API key.

## 5. Server function secrets and deploy

```bash
npx supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_… STRIPE_WEBHOOK_SECRET=whsec_… \
  GOCARDLESS_ACCESS_TOKEN=live_… GOCARDLESS_WEBHOOK_SECRET=… GOCARDLESS_ENVIRONMENT=live \
  RESEND_API_KEY=re_… EMAIL_FROM="Empower Her Club <bookings@empowerherclub.co.uk>" \
  VAPID_PUBLIC_KEY=… VAPID_PRIVATE_KEY=… VAPID_SUBJECT=mailto:bookings@empowerherclub.co.uk
npx supabase functions deploy
```
(Leave out `GOCARDLESS_ENVIRONMENT=live` to use the sandbox.)

## 6. The app

1. `cp app/.env.example app/.env` and fill in the project URL and the **anon** key (Project Settings → API).
2. Accounts: Apple Developer (£79/yr, needs the D-U-N-S number for an organisation) and Google Play Console (£20 once).
3. Build and submit with EAS (`app/eas.json` is ready: `preview` makes an Android APK to install from a link, `production` is for the stores; both carry the project URL and the public anon key only):
   ```bash
   cd app
   npx eas-cli@latest init          # adds the project ID that push notifications need
   npx eas-cli@latest build --platform all
   npx eas-cli@latest submit --platform all
   ```
4. Push notifications on iPhone: EAS asks to create the Apple push key during the first build; say yes.
5. Store listings need a privacy policy URL and a support email. A draft policy is in `PRIVACY.md`: Fatima fills in the bracketed parts, then it goes on a page of her website. They also need screenshots, which can be taken from the app.

## 7. Phone notifications in the web app (done, Dec 2026)

Members who use the web app (added to their home screen) get notifications through Web Push:

- Android: works in Chrome straight away, installed or not.
- iPhone: needs iOS 16.4 or later, and the app must be added to the Home Screen and opened from there. Safari tabs can't receive them.
- Members turn them on from the card on Home or from Profile → Phone notifications. Each phone is saved in `web_push_subscriptions`; signing out removes it, and phones that turn notifications off are removed on the next send.
- The VAPID key pair is already in the function secrets. The public key is also in `app/src/lib/webpush.ts`. If the keys are ever changed, update both, and every member has to turn notifications on again.
- Email keeps going as before, as a backup.

## 8. Hosting the web app (Cloudflare Workers)

The web app (members and the studio dashboard at `/admin`) is hosted on Cloudflare as the Worker **empower-her**, connected to this repo. Every push to `main` rebuilds and publishes it.

- Settings → Build: build command `npx expo export -p web`, deploy command `npx wrangler deploy`, root directory `app`.
- Build variables: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY` (the public anon key, never the service_role one), `NODE_VERSION=22`.
- `app/wrangler.jsonc` serves `dist/` and sends every app page to `index.html`; `app/public/_headers` keeps the service worker uncached.
- A custom domain on a Worker needs the domain's DNS on Cloudflare.

## Before launch: check list

- [ ] Plan prices and credits checked (Settings → Plans) and pay-as-you-go price (Settings → Booking rules)
- [ ] Check the weekly timetable (Timetable) matches her current week
- [ ] A test pay-as-you-go payment in Stripe test mode books the class
- [ ] A sandbox Direct Debit tops up credits after the payment confirms; pause, plan change and cancel work
- [ ] Existing Direct Debit members linked (Members → Link Direct Debits), and Bookwhen bookings moved over
- [ ] Booking confirmation and reminder arrive by push and email (try one Android phone and one iPhone with the app on the Home Screen)
- [x] App icon from a high-resolution logo (made from her original logo files, Dec 2026)
