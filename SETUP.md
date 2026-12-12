# Going live: setup steps

Everything here is done once. Keys marked **secret** go only into Supabase function secrets, never into the app or this repo.

## 1. Supabase (database, sign-in, server functions)

1. Create a project at supabase.com (region: London).
2. Link this repo and load the database:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push            # runs everything in supabase/migrations
   psql "<connection string>" -f supabase/seed.sql   # plans, class types, Fatima, sample timetable
   ```
3. **Database → Extensions:** turn on `pg_cron` and `pg_net`, then run `npx supabase db push` again. This schedules the timetable, reminders and message sending.
4. **Vault → New secret** (the message sender reads these):
   - `project_url`: `https://<project-ref>.supabase.co`
   - `service_role_key`: the service role key (**secret**)
5. **Authentication → Sign In / Providers → Email:** turn on "Email OTP", set the code length to 6. Under **Email Templates → Magic Link**, put `{{ .Token }}` in the email so members get a code.
6. **Authentication → SMTP:** use Resend's SMTP details (step 4) so sign-in emails come from the studio's address.
7. Make Fatima an admin. After she signs in once, run in **SQL editor**:
   ```sql
   update profiles set role = 'admin' where email = 'her@email';
   ```

## 2. Stripe (card payments)

1. **Products:** create one product per plan, each with a monthly recurring price. Copy each price ID (`price_…`).
2. In the app: **Profile → Studio dashboard → Settings → Plans**. Set each plan's price and paste its Stripe price ID.
3. **Developers → Webhooks → Add endpoint:** `https://<project-ref>.supabase.co/functions/v1/stripe-webhook`, with the events `invoice.paid`, `invoice.payment_failed` and `customer.subscription.deleted`. Copy the signing secret.
4. **Settings → Billing → Customer portal:** turn on "update payment method", "invoice history", "cancel subscription" and "switch plans" (add the plan products).

## 3. GoCardless (Direct Debit)

1. **Developers → Create access token** (read-write). Use a sandbox account first to test.
2. **Developers → Create webhook endpoint:** `https://<project-ref>.supabase.co/functions/v1/gocardless-webhook`. Copy the secret.

## 4. Resend (emails)

Create an account, add and verify the studio's domain (empowerherclub.co.uk), and create an API key.

## 5. Server function secrets and deploy

```bash
npx supabase secrets set \
  STRIPE_SECRET_KEY=sk_live_… STRIPE_WEBHOOK_SECRET=whsec_… \
  GOCARDLESS_ACCESS_TOKEN=live_… GOCARDLESS_WEBHOOK_SECRET=… GOCARDLESS_ENVIRONMENT=live \
  RESEND_API_KEY=re_… EMAIL_FROM="Empower Her Club <bookings@empowerherclub.co.uk>"
npx supabase functions deploy
```
(Leave out `GOCARDLESS_ENVIRONMENT=live` to use the sandbox.)

## 6. The app

1. `cp app/.env.example app/.env` and fill in the project URL and the **anon** key (Project Settings → API).
2. Accounts: Apple Developer (£79/yr, needs the D-U-N-S number for an organisation) and Google Play Console (£20 once).
3. Build and submit with EAS:
   ```bash
   cd app
   npx eas-cli@latest init          # adds the project ID that push notifications need
   npx eas-cli@latest build --platform all
   npx eas-cli@latest submit --platform all
   ```
4. Push notifications on iPhone: EAS asks to create the Apple push key during the first build; say yes.
5. Store listings need a privacy policy URL and a support email. They also need screenshots, which can be taken from the app.

## 7. The web dashboard (optional)

The studio dashboard also runs in a browser:

```bash
cd app && npx expo export -p web
```

Host the `dist/` folder anywhere static (Netlify, Vercel, or a GitHub Pages site), then open `/admin`.

## Before launch: check list

- [ ] Real plan prices and credits set (Settings → Plans)
- [ ] Real weekly timetable (Timetable), sample classes removed
- [ ] A test card payment in Stripe test mode tops up credits
- [ ] A sandbox Direct Debit tops up credits after the payment confirms
- [ ] Booking confirmation and reminder arrive by push and email
- [ ] App icon from a high-resolution logo (the current one is enlarged from the website)
