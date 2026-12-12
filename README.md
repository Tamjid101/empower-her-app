# Empower Her Club app

Class booking app for Empower Her Club: members book classes, manage credits and join waiting lists; the studio manages the timetable, memberships and members from an admin dashboard.

## What's in here

| Folder | What it is |
|---|---|
| `supabase/` | The database, booking rules and server functions (Supabase) |
| `prototype/` | The original clickable design prototype |

## Booking rules

All bookings and credits change only through database functions, so the rules hold whatever the app does:

- Booking a class uses its credit cost (1 by default). A full class puts you on the waiting list instead, without taking a credit.
- Cancelling more than 24 hours before class refunds the credit; later than that, it doesn't. The window is a setting.
- When a spot opens, the first person on the waiting list with enough credits is booked in and notified. Anyone without credits is skipped and told why.
- Each paid billing period sets credits to the member's tier amount (Bronze/Silver/Gold). Unused credits don't roll over unless the setting is switched on.
- Cancelling a whole class refunds everyone and notifies them.
- Every credit change is recorded in `credit_ledger`.

Tier credits and prices in `supabase/seed.sql` are placeholders.

## Testing the booking rules

Needs a local Postgres. The tests act as real members and an admin:

```bash
PGHOST=localhost PGUSER=postgres supabase/tests/run.sh
```
