---
name: Empower Her Club
description: Class booking for a women-only strength and boxing studio. Fight-night poster energy, weight-plate graphics, wide bold lettering.
colors:
  ink: "#0E0D0F"
  ink-raised: "#141216"
  card: "#1A181C"
  card-pressed: "#232026"
  plum: "#2A2530"
  chalk: "#F4EFEA"
  chalk-muted: "#ABA3AE"
  chalk-faint: "#8C8590"
  plate-empty: "#3A353D"
  barbell-steel: "#6E6772"
  fight-pink: "#E41F90"
  hot-pink: "#FF56B4"
  checked-green: "#8EF0B8"
  warning-red: "#FF8A8A"
  reminder-citrus: "#FFD166"
  waitlist-lilac: "#B69CFF"
typography:
  poster:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "84px"
    fontWeight: 900
    lineHeight: 0.95
    letterSpacing: "-0.01em"
  display:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 900
    lineHeight: 1.05
    letterSpacing: "0em"
  title:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 800
    lineHeight: 1.2
    letterSpacing: "-0.4px"
  label-caps:
    fontFamily: "Archivo, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 800
    lineHeight: 1.4
  body:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.47
  body-strong:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 600
    lineHeight: 1.4
  small:
    fontFamily: "Plus Jakarta Sans, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.38
rounded:
  card: "12px"
  pill: "13px"
  sheet: "24px"
  button: "27px"
spacing:
  xs: "6px"
  sm: "10px"
  md: "16px"
  lg: "20px"
  xl: "28px"
components:
  button-primary:
    backgroundColor: "{colors.fight-pink}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    height: "54px"
    padding: "0 18px"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.chalk}"
    rounded: "{rounded.button}"
    height: "54px"
  card:
    backgroundColor: "{colors.card}"
    rounded: "{rounded.card}"
    padding: "16px"
  input:
    backgroundColor: "{colors.card}"
    textColor: "{colors.chalk}"
    rounded: "{rounded.card}"
    height: "54px"
    padding: "0 16px"
  chip:
    backgroundColor: "transparent"
    textColor: "{colors.chalk}"
    rounded: "20px"
    height: "40px"
  chip-selected:
    backgroundColor: "{colors.fight-pink}"
    textColor: "{colors.ink}"
  pass-block:
    backgroundColor: "{colors.fight-pink}"
    textColor: "{colors.ink}"
    padding: "18px 20px"
---

# Design System: Empower Her Club

## Overview

**Creative North Star: "Fight Night at the Weight Rack"**

The app looks like a fight-night poster pinned up in a women's gym: black walls, one hot pink, and headlines you can read across the room. The graphics come from the gym floor, not from a UI kit. Credits are weight plates loaded on a barbell, free spaces are plates left on the rack, and the class figures are a deadlift and a jab drawn in the brand pink.

Members open it between other things: on the bus, in the changing room, five minutes before class. So the poster energy lives in a few big moments (the next-class hero, the "You're in." confirmation, the credit balance, the profile pass), while lists, forms and rules stay calm, legible and quick to scan.

The owner rejected a condensed poster face as "too squishy". Lettering is heavy and wide, never compressed. That is a client decision, not a taste call.

**Key Characteristics:**
- Near-black canvas with a single loud pink; no gradients, no glow.
- Wide, heavy Archivo for headlines; Plus Jakarta Sans for everything you read.
- Weight-plate graphics carry real data: seat bars, credit plates.
- Full-bleed pink blocks with ink text for the moments that matter.
- Flat surfaces separated by tone and hairlines, not shadows.

## Colors

One black, one pink, and warm chalk-white text. Everything else is a supporting signal.

### Primary
- **Fight Pink** (#E41F90): primary buttons, the selected day, full-bleed hero and pass blocks, rule lines under section headings, the current-month bar. Text on it is always Ink (4.5:1), never white (3.75:1).
- **Hot Pink** (#FF56B4): pink *text* on dark (links, "From the studio", status words, ghost-danger buttons), and the Booked pill.

### Neutral
- **Ink** (#0E0D0F): the canvas, and the text colour on pink.
- **Ink Raised** (#141216) / **Card** (#1A181C) / **Card Pressed** (#232026) / **Plum** (#2A2530): tonal steps for sheets, rows, the pressed state, and the selected plan.
- **Chalk** (#F4EFEA): main text. **Chalk Muted** (#ABA3AE): secondary text (7.2:1 on Card). **Chalk Faint** (#8C8590): timestamps and placeholders only (4.9:1 on Card).
- **Plate Empty** (#3A353D) and **Barbell Steel** (#6E6772): only inside the seat and barbell graphics.

### Signals
- **Checked Green** (#8EF0B8): checked in, attended, positive deltas in admin.
- **Warning Red** (#FF8A8A): missed classes, payment problems, errors.
- **Reminder Citrus** (#FFD166) and **Waitlist Lilac** (#B69CFF): message-type dots and waitlist positions only.

**The One Pink Block Rule.** Each screen has one full pink block at most: the hero, the pass, or the balance. A pink primary button may sit below it; any other pink surface becomes an outline.

**The Ink-on-Pink Rule.** Anything written on Fight Pink is Ink. White on pink fails contrast and looks like a sale banner.

## Typography

**Display font:** Archivo 900 Black / 800 ExtraBold (wide grotesque, normal width).
**Body font:** Plus Jakarta Sans 400 to 700.

Archivo carries the poster voice; Jakarta carries the reading. Uppercase is for display moments and short labels, never for sentences.

### Hierarchy
- **Poster** (Archivo 900, 84px, 0.95 line-height, uppercase): confirmation screens only ("You're in.", "On the list.").
- **Display** (Archivo 900, 38 to 56px, uppercase): the Home hero class name, the sign-in headline, the credit balance number (84px).
- **Title** (Archivo 800, 30 to 34px, sentence case): screen titles (Classes, Bookings, Profile, Credits, Membership, admin pages).
- **Label caps** (Archivo 800 to 900, 14 to 18px, uppercase): section headings with a pink rule, class names in rows, plan names, times (20px).
- **Body** (Jakarta 400, 15px/22): descriptions, rules, messages. **Body strong** (Jakarta 600 to 700): row titles, button labels (17px).
- **Small** (Jakarta 500, 13px/18): dates, helper text.

**The No-Squish Rule.** Never use a condensed or compressed family or a `wdth` below 100, and never tighten tracking beyond -0.01em on display text. When a word doesn't fit, make it smaller or split it across two lines (the hero splits "Strength / & Conditioning"); don't squeeze it.

## Layout

Single column, phone first. Screen padding is 20px (18px on some older screens); the admin dashboard caps at 900px wide for tablets and desktop. Spacing steps are 6, 10, 16, 20 and 28. Lists are hairline-separated rows (1px Chalk at 14%) at 52 to 56px minimum height, not stacks of cards. Full-bleed pink blocks break out of the padding with negative margins so they touch both edges. Primary actions sit in a fixed bottom bar on the class sheet, above the safe area.

## Elevation & Depth

Flat. No shadows anywhere. Depth comes from tone (Ink, then Card, then Card Pressed, then Plum) and from the pink border on the selected or warning item. Modals sit on an 82% Ink scrim.

## Shapes

Soft but not bubbly: 12px for cards, rows, inputs and plan tiles; 24px for sheets and the terms pop-up; fully round (27px) pill buttons and 13px pills. Borders are 1.5px when they carry meaning (selected, warning, ghost button) and 1px for hairlines. The weight plates are the one signature shape: tall rounded rectangles (11 by 44px, 3px radius) on a grey bar.

## Components

**Buttons.** Confident pills, 54px tall. *Primary*: Fight Pink with an Ink label (Jakarta 700, 17px). *Ghost*: transparent with a 1.5px border at Chalk 35%. *Danger*: transparent with a pink border and Hot Pink label. Pressed scales to 0.98; disabled drops to 50% opacity; loading swaps the label for a spinner.

**Inputs (`Field`).** The label always sits above the field (Jakarta 600, 14px, Chalk Muted), never as a vanishing placeholder. Card fill, 1.5px hairline border, 12px radius, 54px tall, 17px text, pink caret. The sign-in code field uses Archivo 30px with 10px tracking.

**Chips / segmented choices.** 40px tall, outlined at Chalk 25%; selected fills Fight Pink with Ink text. Exposed to assistive tech as radios.

**Rows.** Time in Archivo (20px member side, 17px admin), class name in label caps, status word plus seat bars on the right. Pressed rows tint to Card Pressed. Rows that open another screen end in a stroked chevron icon, never a "›" character.

**Section heading (`RuleHeading`).** Label caps followed by a 2px Fight Pink rule running to the edge.

**Note.** A warning panel: 1.5px pink border, 10% pink fill, stroked triangle icon, bold title plus one line. The calm variant is grey.

**Seat bars (signature).** One upright bar per space (scaled to 10 for big classes): Chalk = free, Plate Empty = taken. Always announced as "N of M spaces left".

**Barbell (signature).** Credits as plates on a bar: Chalk plates, pink for credits expiring within 14 days, a dashed pink plate for the one just used.

**Pass block (signature).** A full-bleed Fight Pink block with Ink text, used for the profile pass, the credit balance and the Home hero. Stats are separated by a 1.5px Ink-at-35% rule.

**Modal header.** Title on the left, a 44px round close button with a stroked X on the right. Admin pages use the same header with a back chevron.

## Do's and Don'ts

### Do:
- **Do** write on Fight Pink in Ink (#0E0D0F) only.
- **Do** keep display type in Archivo 800/900 at normal width, uppercase only for short display text.
- **Do** make every tap target at least 44 by 44px (close, back, bell, chips at 40px with spacing).
- **Do** use hairline rows for lists and save filled cards for grouped settings.
- **Do** keep the figures still when Reduce Motion is on, and pause them when the screen isn't focused.
- **Do** use Chalk Faint (#8C8590) only for timestamps and placeholders; anything that must be read is Chalk Muted or brighter.

### Don't:
- **Don't** use a condensed, compressed or narrow typeface, or squeeze tracking to make a word fit; the owner rejected that look.
- **Don't** put white text on pink, or use a second accent colour for decoration.
- **Don't** add shadows, gradients, glows or glass blur.
- **Don't** use text glyphs as icons (›, ✕, ‹); draw them as SVG strokes.
- **Don't** add eyebrow kicker labels above titles, or stock gym photography the studio hasn't supplied.
- **Don't** put more than one full pink block on a screen.
