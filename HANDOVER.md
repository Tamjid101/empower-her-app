# Handover: Empower Her Club app (29 December 2026)

Everything here is live. This file is for whoever looks after the app next: what runs by itself,
what Fatima does, where things live, and what's still open. See README.md (how the code is laid
out, booking rules), SETUP.md (accounts and keys) and PRIVACY.md (privacy policy).

## Where things live

| What | Where |
|---|---|
| The app (web app, installable) | https://empower-her.clubapp.workers.dev, hosted on Cloudflare Workers. Every push to `main` deploys it automatically. |
| Database, sign-in, server functions, scheduled jobs | Supabase project `bwjtlcmushgbchvfwkra` (EU). Database changes are in `supabase/migrations`, functions in `supabase/functions`. |
| Memberships (Direct Debit) | GoCardless. Pay as you go (card): Stripe. Emails: Resend (sends from the studio domain). Whiteboard photo reading: Anthropic (Claude). |
| Website | empowerherclub.co.uk: WordPress (LiteSpeed hosting), with the design in the `empowerher-child` theme. Not part of this repository. |

Secrets (API keys) are never in this repository. They're in Supabase → Edge Functions → Secrets,
and the scheduler's secrets are in the Supabase vault.

## What runs by itself

| Job | When |
|---|---|
| send-notifications | Every minute: push and email for confirmations, reminders and messages |
| release-holds | Every few minutes: frees waiting-list spaces nobody accepted |
| queue-reminders | Every 5 minutes: 48-hour and class reminders |
| close-finished-classes | Every 15 minutes: marks attendance after a class |
| expire-credits | Hourly: removes expired credits, warns 7 days before |
| nudge-inactive | Daily: "We haven't seen you" messages |
| daily-summary | 8am UK: email to admins with today's classes and yesterday's activity |
| generate-sessions | Nightly: weekly repeating classes (currently all switched off; Fatima uses Plan a month) |

Check they're healthy in Supabase → Integrations → Cron (or `cron.job_run_details`).

## Launch steps (Fatima, in the app: Profile → Studio dashboard)

1. **30 December, evening: Link Direct Debits.** Links everyone who has signed up to their GoCardless
   subscription (by email). Safe to press again any time.
2. **Then Starting credits → Give starting credits.** Each linked member gets her share of her plan's
   credits until her first in-app payment's credits arrive, plus one month in advance, so everyone can
   book the whole month at once. Monthly payments then keep members a month ahead. It's given once per member, so it's
   safe to run again for people who sign up later.
3. Members listed as "active, but no Direct Debit linked" pay another way: add their credits on
   their member page (Adjust credits).
4. **31 December, 00:00 UK:** booking opens by itself.

## Still open

- **Resend plan:** the free plan allows 100 emails a day. Booking day can send more (every booking
  sends a confirmation). Check the plan at resend.com and upgrade if it's Free.
- **Website wording:** Fatima's new wording for the WordPress site is ready: a replacement
  `assets/js/site.js` and four find-and-replace edits in `template-home.php` in the
  `empowerher-child` theme, then LiteSpeed Cache → Purge All. WordPress's app connection
  (Application Passwords) is blocked by the host; to allow it, add this at the top of `.htaccess`:
  `SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1`.
- **Website "Book" buttons** still go to Bookwhen. Point them at the app once booking opens.
- **Whiteboard photo scan:** the Anthropic key is saved but hasn't been tried with a real photo yet
  (Admin → tap a class → Workout → Scan the whiteboard).
- **Store apps (Google Play / App Store):** not started. They need developer accounts and a D-U-N-S
  number for Empower Her Club Ltd.

## Tidying up access

- The Supabase **personal access token** used to build and maintain this can be revoked in Supabase →
  Account → Access Tokens once no developer needs it. The app keeps working without it.
- The WordPress **Application Password** created on 27 December ("Website update") isn't used.
  Delete it in WordPress → Users → Profile → Application Passwords.

## Making changes

- App: `cd app && npm install && npx expo start`. Check with `npx tsc --noEmit` and `npx expo lint`.
- Database: add a new file in `supabase/migrations`. The booking rules have 215 tests in
  `supabase/tests/booking_test.sql`; run them against a test copy, never on live member data.
- Functions: `npx supabase functions deploy <name> --project-ref bwjtlcmushgbchvfwkra`.
  Webhook functions (stripe-webhook, gocardless-webhook, payment-return, send-notifications,
  daily-summary, starting-credits, calendar-feed, class-calendar) must keep `verify_jwt = false`
  (see `supabase/config.toml`).
