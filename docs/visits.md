# Kiosk visits

What a customer did at the kiosk between "Tap to order" and the kiosk going back to its start. Built 2026-12-10 (owner asked) to answer four questions the order data could not:

1. Why are orders cancelled at the QR and placed again seconds later? (17% of orders were cancelled in the first two weeks; two refunds were "Paid twice".)
2. How many customers start and leave without ordering, and from which screen?
3. Do the suggestion rows (the open offer's row, "Anything else?") add dishes?
4. Which screen is slow when there is a queue?

Four numbers to watch: cancelled orders, visits that end in a paid order, orders that reach the offer, and seconds from first tap to the order number.

## The rule

Watching the kiosk must never change what the kiosk does. `app/kiosk/visit.ts` is built around it: no React state (a note never redraws a screen), every function a screen calls is wrapped so it cannot throw, sending is never waited for and does not use the kiosk's usual request code (so a failure is not counted as "the server is down"), and the server route answers "not kept" for anything that goes wrong. The table has no link to `orders`. `tests/e2e/resilience.spec.ts` orders and pays with the diary's address unreachable, failing, hanging and answering rubbish, and with the tablet's storage refusing it.

## What is kept

One row per visit (`kiosk_visits`, migration 0029): when it started, how long it lasted, how it ended (`paid`, `over` for Start over, `idle` for nobody answering "Still there?", `cancel` for leaving the payment screen, `reload` for a kiosk that reloaded mid-visit), the furthest screen, the ids of the orders it placed, the order's value and dish count at the end, and its steps. A step is a kind, a value from a fixed list, and seconds into the visit. The kinds and their values are the `WORDS` table in `lib/visit.ts`: screens, a dish added (from the menu, "Anything else?" or the offer's row), a row shown or swiped, the offer reached, the way to pay, a refused order, the wait for the QR, and how the payment screen was left.

Never kept: a name, a phone number, anything typed, which dishes. `cleanVisit` on the server drops every step and field that is not on the list, whatever a kiosk sends.

Not recorded at all: the owner's test run, and Vercel previews (they share the shop's database).

## How it travels

The kiosk writes the visit under way to its own storage (`benne14.visit`) and sends it once, when the visit ends: one request per customer. A visit that could not be sent waits in a short outbox (`benne14.visits`, 20 at most) and goes with the next one. The same goes for a moment when the database cannot take it: the server answers 503 and the kiosk keeps it. A visit cut short by a reload is sent when the kiosk starts again, marked `reload`, and is not counted as a customer leaving. `POST /api/visit` needs the kiosk key. Sending the same visit twice keeps one. Visits older than 90 days are cleared.

## Reading it

`GET /api/admin/visits?day=2026-12-10` (owner PIN): the day's visits and `road`, the day's numbers from `lib/visitroad.ts`. Whether a visit was paid is read from its orders, so a customer who walked away from the QR and paid a minute later is a paid visit. The other way round too: an order number shown for money that never came is not one. Add `&days=7` for that day and the six before it. The answer also lists `paid`, the orders among these visits' that were paid.

The owner app draws it at System → Kiosk (`app/admin/screens/KioskPage.tsx`, drawings in `KioskCharts.tsx`, one visit's sheet in `KioskVisit.tsx`, the words and shapes in `lib/visitview.ts`): how many visits ended in an order, how far the rest got, the day by the hour, every QR's wait as a dot, time on each screen, the two suggestion rows, and each visit as a coloured line that opens into its steps. It is the owner app's one page of charts and is dark on purpose (owner's call, 2026-12-11; styles in `app/admin/kiosk.css`). One colour stands for one kiosk screen everywhere on the page, yellow only for paid and red only for left or slow. Visits made before migration 0029 was run (2026-12-11, 3:11 pm) were not kept.
