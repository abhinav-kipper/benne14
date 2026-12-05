# Closing checklist

The family's list for locking up at night (owner, 2026-12-05). Owner app → Today → **Closing**, or
tap the notification that comes near closing time. Behind the owner PIN: the owner's dad and brother
tick it on their own phones. Workers do not have the app.

Code: `lib/closing.ts` (the rules), `lib/closing-load.ts` (reads the night, sends the notifications),
`app/api/admin/closing/route.ts`, `app/admin/screens/Closing*.tsx`, `app/admin/closing.css` (the
owner app's one dark page). Tests: `tests/unit/closing.test.ts`, `tests/e2e/closing.spec.ts`.

## What is on it

The same list every night. The usual lines are in the code; the owner's changes are kept on top of
them (migration `0027_closing`), like Money's items.

**The app checks these** (no one ticks them; they cannot be deleted or moved):

- **Every order handed over**: done when no order placed that day is still waiting, on the tawa or
  ready (the same three as Today → Kitchen now).
- **Today's costs added**: done when a purchase is in Money for that day, or the day is marked
  "nothing bought". Its **Add** button opens Money's "What did you buy?" for the day; **Nothing
  bought** beside it marks the night's day that way (Money's quiet day, no question asked) and the
  line reads "Nothing bought today". A purchase added later that night shows instead.

**Kitchen**: Gas off at the cylinder · Fridges on, doors shut · Food covered and put away · Rice and
dal soaked for tomorrow · Tawa and counters cleaned.

**Shop**: Dustbins emptied and inside · Kiosk and TV off · Taps and water motor off · Lights, fans and
signboard off · Shutter down, all locks done.

## Using it

- **Tap** a line to tick it; tap again to untick. It shows who ticked it and when ("Papa · 10:52 pm").
  A phone asks "Who is ticking?" once (offering the name it uses in Money, if any) and remembers
  it; "Ticking as Papa · change" near the foot changes it.
- **Swipe left** for a red **Delete**. It asks once, and the line goes from every night's list.
  **Deleted lines** at the bottom puts one back.
- **Press and hold** a line to lift it, move it up or down (also between Kitchen and Shop), and let go.
- **+ Add to Kitchen / Shop** adds a line for every night (up to 60 letters; a name already on the
  list is refused).
- When every line is done: "All done. Good night." and a short burst of paper, once a night on each
  phone (none on a phone set to reduce motion).
- Every phone sees the same ticks; an open page asks again every 10 seconds. A change that does not
  save is taken back and the page says "Not saved: no internet."

A night is the IST day, except that the small hours belong to the night before until 6 am (a tick
at 12:10 am on a Tuesday is on Monday night's list). A page left open past midnight keeps showing
the same night until then; a tick sent from a page still showing last night after 6 am is refused,
and the page loads the new night.

## Notifications

Closing time is 10 pm Monday to Friday and 11 pm on Saturday and Sunday (`closeOn` in `lib/shop.ts`).
To the phones that switched notifications on (owner app → System):

- **15 minutes before closing**: "Closing time: 12 things before you lock up" / "Gas, fridges, locks
  and today's costs. Tap to tick them off."
- **30 minutes after closing**, if anything is still open: "Closing not finished: 2 left" and the
  open lines' names. It replaces the first one on the phone.

Each goes once a night, whichever server sends it (`closing_sent` in the database). Neither goes on a
day with no orders (the shop was shut), once the list is complete, or more than two hours after
closing. Tapping one opens the checklist.

## Limits

- The notifications ride on the regular check (`GET /api/watch`), which the uptime job calls every
  15 minutes until 00:30 IST (`.github/workflows/uptime.yml`), and which also runs while the shop's
  screens are polling. Outside the window (15 minutes before closing to two hours after) it reads
  nothing for the checklist. So "15 minutes before" means between 15 and about 30 minutes before, and
  "30 minutes after" between 30 and about 45 minutes after. GitHub's schedule can run late on a busy
  day.
- Before migration `0027_closing` is run, the page says it needs the update, nothing can be ticked
  and no notification is sent.
- The two automatic lines are worked out from orders and Money; they cannot be ticked by hand.
