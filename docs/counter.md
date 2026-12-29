# The counter app

A page for the staff's own phone at the counter: `/counter`. Its one job is the card and cash
orders that wait at the counter. Nothing else is on it: no menu, no dishes, no prices, no past
orders, no takings, nothing of the owner app. Asked for by the owner on 2026-12-28; the approved
mockup is `docs/drafts/counter/mockup.png`, the design `docs/superpowers/specs/2026-12-28-counter-app-design.md`.

## What the staff see

- The kitchen PIN, once per phone (kept like the kitchen keeps its own, storage plus a cookie).
- "Waiting for payment" and a card for each card or cash order, oldest first: the order number, the
  customer's name, how many items and how long ago, then a coloured slip that says CASH (green) or
  CARD (blue), the amount in large figures, and what to do ("Take this much in cash", "Type ₹180 on
  the card machine").
- One green button per order with the amount in it: "Got ₹420 cash" or "Card paid ₹180". It asks once
  more ("Got ₹420 in cash?" → "Yes, ₹420 received" / "Not yet"), then the order goes to the kitchen.
- "Customer left without paying" under each: asks, then cancels the order (it never reaches the
  kitchen).
- A short sound when a new order arrives (after the first tap on the page: browsers allow sound only
  then). "No connection. Trying again…" while the list cannot be fetched; it comes back by itself.
- If another phone, or the owner, dealt with the order first, the staff are told and the list is
  fetched again: nothing is confirmed twice.

UPI orders never show here: Easebuzz confirms those (`settle()` in `lib/gateway.ts`).

## What the owner sees

- A notification on their phone for each one: "Order 14: ₹420 cash confirmed" / "On the counter app,
  by staff." or "Order 16 cancelled: customer left".
- In Orders, a small "Counter app" or "Owner app" mark on each card or cash order that was confirmed
  after this was released, and in the order's sheet "confirmed in the counter app". The order's
  history line says "Counter app" or "Owner app".
- In Reports → How people paid, "Card and cash, by who confirmed": cash and card takings from each,
  to tally against the cash drawer and the card machine. Refunded and cancelled orders are not
  takings, so they are not in it. Orders from before the release are in neither line.

## The rules in the code

- `GET /api/counter` and `POST /api/counter/[id]` take the staff (kitchen) PIN, the owner's choice.
  The list carries only what the page draws (`waitingAtCounter`, `lib/counter.ts`).
- The kitchen tablet still cannot mark an order paid: its status route keeps refusing the kitchen PIN
  for an unpaid order. Only the counter app's own route can, and only for card and cash at the
  counter (`isAtCounter`).
- The confirm carries the amount the staff saw; if the order's amount is different it is refused
  (409) and nothing changes.
- Who confirmed is written once, with the status change, in the same conditional update (two taps
  cannot both win): `confirmed_by` on the order, `'counter'` or `'owner'` (migration
  `0032_confirmed_by`). The database refuses to change it once set. Without the migration the app
  still works and records nobody (the server's log says the migration is missing; the owner app's
  System page lists it as not run).
- The page and its routes are listed in `lib/notscreens.ts`: a change to them alone does not reload
  the kiosk, kitchen or TV.

## Setting it up on a phone

Open `benne14.vercel.app/counter` in Chrome, type the kitchen PIN, then Chrome's menu → Add to home
screen. It opens full screen from there.
