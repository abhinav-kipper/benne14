# Counter app: staff confirm card and cash payments

Owner's request, 2026-12-28. Mockup approved: `docs/drafts/counter/mockup.png`.

## Why

Card and cash orders wait at the counter until someone confirms the money. Today only the owner
app can (`/api/orders/[id]/status`, owner PIN), so customers wait while the owner's phone is in a
pocket. The staff at the counter are the kitchen staff. They get one small app for this one job,
and every confirmation is marked as theirs so the owner can tally it against the cash drawer and
the card machine.

## Goals

- `/counter`: its own home-screen app, opened with the kitchen (staff) PIN, remembered on the phone.
- One list: card and cash orders waiting at the counter (`awaiting_cash`, pay method card or cash).
  Each shows the order number, name, items count, when it was ordered, a slip saying Cash or Card
  with the amount, and one button: "Got ₹420 cash" / "Card paid ₹180".
- The button opens a check ("Got ₹420 in cash?" → "Yes, ₹420 received" / "Not yet"). Yes moves the
  order to the kitchen.
- "Customer left without paying" under each order: asks, then cancels it.
- New orders appear by themselves; a short sound when one arrives (after the first tap, browsers
  allow sound only then).
- The owner's phone gets a notification for each confirmation and each cancellation.
- Each such order records who confirmed it: `confirmedBy` = `counter` or `owner` (column
  `orders.confirmed_by`, migration 0032). The order's history line says "Counter app" or "Owner app".
- Owner app: card and cash orders show "Counter app" / "Owner app"; Reports → How people paid adds
  card and cash split by who confirmed them.

## Non-goals and anti-goals

- No menu, prices of dishes, order history, takings, reports or settings in the counter app. Its
  route answers with only what the list needs.
- Nothing about the kitchen, the kiosk or the TV changes. The kitchen tablet still cannot mark an
  order paid (the rule in the status route stays): only the counter app and the owner app can.
- UPI stays confirmed by Easebuzz; the counter app never shows UPI orders.
- No per-worker names (one shared kitchen PIN; the owner chose that).

## Constraints

- Every money confirmation goes through the store's conditional update (two taps on two phones
  cannot both win; the second gets "already done").
- The confirm request carries the amount the worker saw; a mismatch is refused, so a stale screen
  cannot confirm a different amount.
- Wrong PINs count towards the same lockout as the kitchen's.
- Without migration 0032 the counter app still works; the order is simply not marked (and the
  System page lists the missing migration, as for any other).

## Approaches considered

1. **A new page and its own two routes** (picked): `/counter` + `GET /api/counter` (the waiting
   list, slimmed) + `POST /api/counter/[id]` (confirm or customer left). The page sees nothing it
   doesn't need, and the routes are easy to audit.
2. Reuse the kitchen's live list and the status route with a new flag: less code, but the page
   would download every order with prices and dishes, which the owner asked to keep away.
3. A mode inside the owner app with a different PIN: mixes the two apps and their access.

## Release

The change touches the order model and the store, which the shop screens run, so the screens'
version changes: release before noon IST or after closing, then run migration 0032.

## Left to the builder

Exact file split, styling within the approved mockup, test details.
