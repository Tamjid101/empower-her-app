# Product

<!-- impeccable:product-schema 1 -->

## Platform

adaptive

One Expo (React Native) app for iPhone and Android with the same brand on both, following each platform's own conventions (navigation, sheets, controls). The studio dashboard (`/admin`) also runs in a web browser.

## Users

**Members:** women of all ages and fitness levels, from beginners and mums getting back into training to regulars, at Empower Her Club in Woodford (IG8). They use the app on their phone to see the week's classes, book or cancel, join waiting lists, accept a space when one opens, check in at the studio door, and keep track of their credits and membership.

**Fatima** (owner and, for now, the only coach) runs the studio from the admin dashboard on her phone or a computer. She uses it to take the register, mark no-shows, manage strikes, plan the timetable and closures, manage memberships, credits and venues, and message members.

## Product Purpose

The app replaces Bookwhen for booking Empower Her Club classes (Strength & Conditioning and Boxing & Endurance), with membership billing kept on GoCardless and pay-as-you-go on Stripe. It works if members can book in a few taps and always know where they stand (next class, credits, waiting-list position, strikes), and if Fatima spends less time on admin and chasing no-shows.

## Positioning

The booking app for one small, coach-run women's strength and boxing studio, built around Fatima's own rules (monthly credits that roll over once, a 24-hour cancellation window, a strike for the first late cancellation each month, then a credit off next month, waiting-list offers that members accept). It isn't a generic gym-booking template.

## Operating Context

- Members book on the go, often for the coming week, and open the app at the studio to check in.
- Classes run at Private Studio Gym, Woodford IG8 0AX, with more venues (including outdoor sessions) planned.
- Memberships: Bronze £46 for 4 classes a month, Silver £80 for 8, Gold £90 for 12, paid by GoCardless Direct Debit. Pay as you go is £13 a class by card (Stripe).
- Notifications reach members by push and email: confirmations, reminders, waiting-list offers and strike notices.

## Capabilities and Constraints

- Member features:
  - the timetable;
  - booking with credits or paying per class;
  - a booking-terms pop-up that members must agree to;
  - cancelling, rescheduling and the waiting list;
  - adding classes to the phone calendar;
  - credit history with expiry dates;
  - membership plan changes;
  - messages;
  - optional private health notes (with GDPR consent);
  - deleting the account.
- Admin features:
  - class rosters and attendance;
  - late cancellations and no-shows, with an Excuse option;
  - members, including pausing memberships and adjusting credits;
  - the timetable, one-off classes and closures;
  - plans, prices and rules;
  - class types, coaches and venues;
  - announcements and reports.
- Backend: Supabase (Postgres with row-level security, Edge Functions).
- Terminology: credits, late cancellation, strike (her word, for late cancellations), no-show, waiting list, "a space is yours if you want it", pay as you go, Direct Debit, plans Bronze / Silver / Gold.
- Timetable: Fatima's usual week is seeded from her Bookwhen timetable (Dec 2026): Strength & Conditioning most weekday mornings at 09:00 plus some 12:00 and 19:30 slots, Boxing & Endurance Thursday 12:00 and Saturday 09:00. Classes run 60 minutes. She can change the week, add one-off classes and new class types herself in the admin.
- Decided by Fatima (Dec 2026):
  - spaces: Boxing & Endurance (she calls it "Boxfit") 20, Strength & Conditioning 7; she changes these per class type in the dashboard;
  - payments from day one: GoCardless Direct Debit for memberships, Stripe for pay as you go (she has both accounts);
  - prices: Bronze £46 / 4 classes, Silver £80 / 8, Gold £90 / 12 a month, pay as you go £13 a class;
  - unused membership credits roll over for one month only;
  - booking terms (her wording, Dec 2026, shown before every booking): cancel 24h+ before and the credit comes back; a late cancellation loses the credit, the first each calendar month is recorded as a strike, and each further one that month takes 1 credit off next month (coach's discretion: she can excuse it); a no-show loses that class's credit only; members can move a booking up to 24h before, later moves are up to the coach;
  - members: she'll export the current list from Bookwhen to import;
  - distribution: an installable web app (PWA) sent by link, not the app stores, to avoid store fees.

## Brand Commitments

- Name: Empower Her Club ("Empower Her" in the app).
- Colour scheme must be kept: black with brand pink `#E41F90`, matching the Empower Her Club website.
- Logo assets: Fatima's original high-resolution logo files (kettlebell "EH" mark with the EMPOWER HER wordmark, in colour, white and black, plus the "Inspire, Empower, Strengthen through movement" slogan). App copies: `app/assets/brand/logo.png`, `app/assets/brand/mark.png`, and the app icons in `app/assets/`, all made from those originals.
- Lettering (binding, from Fatima, Dec 2026): headlines must not look squashed or condensed. She rejected a condensed poster face as "too squishy"; bold, wide, readable lettering is fine.
- Direction from the owner of the project: keep the Empower Her theme and colours, but make the app feel more like a gym and less like a generic template.
- Voice: warm and supportive in general, short and punchy at key moments (booking, check-in, class reminders). It should sound like Fatima, a coach who is also a mate.

## Evidence on Hand

- Real prices, rules, class names, venue and coach as listed above.
- No member testimonials, class photos or statistics yet. Do not invent them. Class photos would have to come from Fatima.

## Product Principles

1. Booking is a few taps from opening the app: the next class and the book button lead.
2. Members always know where they stand: credits, expiry, waiting-list position, strikes and what a cancellation will cost, before they act.
3. Fatima's rules are enforced by the app, explained plainly to members, and adjustable by her.
4. Welcoming to a beginner, credible to a regular: confident and strong, never intimidating.
5. Fatima's admin is fast and practical, built for use between classes.

## Accessibility & Inclusion

Members span all ages and fitness levels. Text must stay readable at larger system font sizes, tap targets must be generous, and contrast must hold on the black background. No specific standard has been set beyond this.
