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
- When a spot opens, the first person on the waiting list is offered it and notified. Nobody is booked in automatically: the space is held for her (2 hours by default, a setting, or until class starts) to accept with a credit or pay for. If she doesn't answer in time she's told, and it's offered to the next person.
- Each paid month adds the plan's credits (Bronze 4 / £46, Silver 8 / £80, Gold 12 / £90) as a batch that lasts until the end of the following month (`credit_valid_months`, default 2). The batch expiring first is used first, a credit can't be used for a class after it expires, refunds go back to the batch they came from, and members are warned 3 days before credits expire.
- Pausing a membership (studio only) pauses the Direct Debit and stops credits counting down; restarting carries on where they stopped.
- Pay as you go (£13, a setting): the member pays by card on Stripe's page while her space is held for 31 minutes; the payment adds a credit and books the class. If the class filled meanwhile she keeps the credit and joins the waiting list.
- Holiday closures cancel every class in the dates (credits back, members told) and the weekly timetable skips them.
- Cancelling a whole class refunds everyone and notifies them.
- A no-show (marked by the studio) uses the class credit and is a strike. The first strike is a warning; each one after that also takes a credit off next month's allocation (all settings, as is an optional strike expiry). The member is told each time. The studio can remove a strike or cancel its penalty, which gives back any credit already taken.
- Direct Debit (GoCardless) payments top up credits when each monthly payment arrives. Direct Debits set up before the app are matched to members by email. Repeated webhooks are ignored.
- Every credit change is recorded in `credit_ledger`.

Plans, prices, class descriptions and the usual weekly timetable in `supabase/seed.sql` are the studio's, taken from Fatima's Bookwhen page (December 2026). Her days shift a little week to week, so she adjusts them in the dashboard.

## The app

Members: sign in with an emailed code, see the next class with a countdown and check-in, browse and book classes, join waiting lists, cancel or move bookings, add classes to their calendar, see their credits, messages and stats, choose, change or cancel a Direct Debit membership (GoCardless), and pay as you go by card (Stripe).

Studio admins (Profile → Studio dashboard, or `/admin` on the web): class rosters with no-show marking, no-show strikes, cancel or message a class, change spaces, members (plan, status, pause, credits, private health notes with consent, linking existing Direct Debits), the weekly timetable, one-off classes and holiday closures, plans and prices, booking rules, class types, coaches, venues, messages to everyone, and reports.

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
