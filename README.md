# Empower Her Club app

Class booking app for Empower Her Club: members book classes, manage credits and join waiting lists; the studio manages the timetable, memberships and members from an admin dashboard.

Going live: see [SETUP.md](SETUP.md).

## What's in here

| Folder | What it is |
|---|---|
| `app/` | The member app (iPhone, Android) and the studio dashboard (also works in a web browser), built with Expo |
| `supabase/` | The database, booking rules and server functions (Supabase): payments, push and email messages, account deletion |
| `prototype/` | The original clickable design prototype |

## Booking rules

All bookings and credits change only through database functions, so the rules hold whatever the app does:

- Booking a class uses its credit cost (1 by default). A full class puts you on the waiting list instead, without taking a credit.
- Cancelling more than 24 hours before class refunds the credit; later than that, it doesn't. The window is a setting.
- When a spot opens, the first person on the waiting list with enough credits is booked in and notified. Anyone without credits is skipped and told why.
- Each paid billing period sets credits to the member's tier amount (Bronze/Silver/Gold). Unused credits don't roll over unless the setting is switched on.
- Cancelling a whole class refunds everyone and notifies them.
- A no-show (marked by the studio) takes 1 credit off next month's allocation. The member is told straight away.
- Card (Stripe) and Direct Debit (GoCardless) payments top up credits when each monthly payment arrives. Repeated webhooks are ignored.
- Every credit change is recorded in `credit_ledger`.

Tier credits and prices in `supabase/seed.sql` are placeholders.

## The app

Members: sign in with an emailed code, see the next class with a countdown and check-in, browse and book classes, join waiting lists, cancel or move bookings, add classes to their calendar, see their credits, messages and stats, and choose a membership (card via Stripe or Direct Debit via GoCardless).

Studio admins (Profile → Studio dashboard, or `/admin` on the web): class rosters with no-show marking, cancel or message a class, change spaces, members (plan, status, credits, private health notes with consent), the weekly timetable and one-off classes, plans and prices, booking rules, class types, coaches, messages to everyone, and reports.

```bash
cd app
cp .env.example .env      # fill in the Supabase URL and anon key
npm install
npx expo start            # scan the QR code with a development build, or press w for web
npx tsc --noEmit && npx expo lint
```

## Testing the booking rules

Needs a local Postgres. The tests act as real members and an admin:

```bash
PGHOST=localhost PGUSER=postgres supabase/tests/run.sh
```
