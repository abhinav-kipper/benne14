# Accuracy audit: money, order numbers, reports

Date: 2026-11-14, on `main` at `867de31`. Scope: everything that decides what a customer is charged,
which order number they get, what state an order is in, and what the owner's dashboard and CSVs say.
Method: read the pricing, order, store, report and API code and the SQL migrations; ran probes
(every whole-rupee total up to ₹2,00,000 through the GST and discount maths; a paid order cancelled;
1,001 orders summed). Nothing was changed. Security and hosting are in `docs/audit.md`.

Legend: `[ ]` open · `[x]` done · `[-]` decided not to do. **High** = can produce a wrong charge, a
wrong order or a wrong report today. **Medium** = correct today, but nothing stops it going wrong.
**Decide** = a business or accountant's call, not a bug.

## What is already tight (verified)

- The server prices every order from its own menu; the client's prices are ignored (tested).
- GST and discount rounding: the float formulas give the same answer as exact integer maths for every
  item total from ₹1 to ₹2,00,000 and every percentage 1–90 (probe: 0 mismatches).
- Bills add up: taxable + CGST + SGST = total, in whole rupees, for 2,000 random carts (existing test)
  and across 1,001 summed orders (probe). Dishes + extras − discounts = taxable value (probe).
- Order numbers come from one database counter per day, in the same transaction as the order.
- A retried checkout with the same key returns the same order (tested in both stores).
- A stale tablet cannot undo another tablet's tap (tested). Refunds are recorded once (tested).
- Order lines are a snapshot, so later menu changes never alter an old bill (tested).
- The memory store and the Supabase store pass the same contract tests; migrations run in CI.

## A. Can go wrong today (High)

- [x] **A1 An edited cart can be saved as the old order.** The kiosk keeps one checkout key per
  customer (`app/kiosk/Kiosk.tsx`) and only renews it on reset or "Other ways to pay". If a checkout
  reaches the server but the reply is lost, and the customer then goes back, changes the order (or
  picks cash instead of UPI) and pays again, the server sees the same key and returns the **first**
  order: old dishes, old total, old payment type. The kitchen cooks the old cart.
  Fix: the server stores a fingerprint of the request with the key and refuses (409) a different
  request under the same key; the kiosk takes a new key whenever the cart, type, code or payment
  method changes.
- [x] **A2 A paid order can be cancelled and simply vanishes from the takings.** The state machine
  allows `new → cancelled` (`lib/orders.ts` `NEXT`). The screens don't offer it, but the API accepts
  it with the staff PIN. Probe: takings ₹219 → ₹0, no refund recorded, not in the bills CSV.
  Fix: once paid, an order can only be refunded, never cancelled. Remove the move; test every pair.
- [x] **A3 The amount on the pay screen can differ from what is charged.** The pay screen shows the
  kiosk's own total; the order is priced by the server. If a price, sold-out state or code changed
  in between, the customer sees one amount and the UPI QR or counter asks another, with no notice.
  Fix: the kiosk sends the total it showed; the server refuses (409, "prices changed, please check
  your order") when its own total differs, and the kiosk reloads the menu.
- [x] **A4 Two definitions of "takings".** The kitchen's Today panel counts refunded orders
  (`app/kitchen/Kitchen.tsx`), the dashboard doesn't; `app/admin/screens/Orders.tsx` has a third
  copy of the rule. After a refund the kitchen and the dashboard disagree.
  Fix: one exported rule (`counts` in `lib/reports.ts`) used by every screen.
- [x] **A5 Test orders are mixed into the real books.** (Done: test mode is off unless
  `TEST_MODE=1` since 2026-11-27, and the owner wiped orders, counters and logs that evening, before
  the first customer on 2026-11-28.) Test mode was on in production, and there was
  no way to tell a test order from a real one or to start clean. Reports, the customer list and
  order numbers would have carried the test data into launch.
  Fix: a go-live step (SQL the owner runs once) that archives or deletes test orders, plus
  `TEST_MODE=0` (`docs/audit.md` A8).

## B. Correct today, but not locked (Medium)

- [x] **B1 Money is floating-point rupees.** Results are right (probe), but by coincidence of the
  values, not by construction. Fix: do GST and discount in integer paise/rupees with explicit
  round-half-up, and keep the exhaustive comparison as a permanent test.
- [x] **B2 The database accepts a bill that doesn't add up.** `orders` has no rule that
  `subtotal + cgst + sgst + round_off = total`, that amounts are ≥ 0, or that a discount has a code.
  Fix: CHECK constraints (migration), tested with bad rows.
- [x] **B3 A saved bill can be edited.** Nothing stops an UPDATE from changing an order's lines or
  totals after it is placed. Fix: a trigger that refuses changes to the money columns, lines, order
  number and day (status, timestamps and refund fields stay editable).
- [x] **B4 No record of who changed an order's state, or when.** Only the latest `updated_at`,
  `paid_at`, `ready_at` exist. A payment dispute ("who marked 42 paid, and when?") can't be answered.
  Fix: an append-only `order_events` table written in the same statement as each status change,
  shown on the dashboard's order sheet.
- [x] **B5 A double submit can skip an order number.** Two simultaneous requests with the same key
  both take a number; one is discarded, leaving a gap (44, 46). Harmless for customers, wrong if
  numbers are ever used as invoice numbers. Fix: lock on the key before taking a number.
- [x] **B6 Order numbers under load are only tested on the in-memory store.** Fix: the same
  "30 kiosks at once" test against real Postgres in CI.
- [x] **B7 Checks happen before the idempotency lookup.** A retry of an order that was already
  saved can be refused (dish sold out or code switched off in between) although the order exists.
  Fix: look the key up first and return the saved order.
- [x] **B8 The report rules are not tested as identities.** Add property tests over random days of
  orders: summary total = sum of bills CSV = sum of GST-by-day CSV; split by payment = takings;
  dishes + extras − discounts = taxable; refunds never counted twice.
- [ ] **B9 Old rows mean something else.** Orders from before 12 Nov may carry a `savings` or
  `round_off` from the old 14% discount and round-off rules; the new bill would label that a code
  discount. Goes away with A5's clean start; otherwise needs a one-time fix-up.

## C. For the owner and the accountant (Decide)

- [x] **C1 Invoice numbers** (2026-11-16, migration 0015, `docs/tax-invoice.md`). The bill carries the daily order number (1, 2, 3… every day). A GST
  tax invoice needs a number that is unique and consecutive within the financial year, plus GSTIN
  and address (`docs/ui-audit.md` U10). Proposal: a separate invoice number given when the order is
  paid, gap-free, e.g. `B14/26-27/000123`; cancelled and unpaid orders never get one.
- [ ] **C2 A refund changes a past day.** A refund recorded today removes the order from the day
  it was placed, so yesterday's closed figures change. Alternative: the sale stays on its day and
  the refund shows as a negative on the day it was made (how a credit note works). Ask the CA.
- [ ] **C3 Which day does a sale belong to?** Reports use the day the order was placed. An order
  placed at 23:58 and paid at 00:05 counts for the first day. Fine if agreed.
- [ ] **C4 One GST rate.** Everything is charged 5%. If the shop ever sells something at another
  rate (packaged drinks), pricing needs a rate per dish.
- [ ] **C5 Cash is not reconciled.** The app knows cash takings but there is no end-of-day count
  ("drawer should hold ₹X"). A small day-close screen would catch counter mistakes.

## Suggested order

1. **A1–A4 and B1, B6–B8** in one PR: code and tests only, no database change.
2. **B2–B5** in a second PR with one migration (constraints, immutability, order events, key lock).
3. **A5** when the owner is ready to launch; **C1–C5** after talking to the accountant.

## Decisions log

(date · item · decision)

2026-11-14 · owner's choices: fix A1–A4 with B1, B6–B8 now (code and tests only); then B2–B5 with one
migration; C2 (refunds) stays as it is for now; C1 (invoice numbers) waits for the GSTIN and address.

2026-11-14 · first PR, what was done:
- A1: the stored checkout key is `<kiosk key>:<fingerprint of the request>`. A retry returns the saved
  order (looked up before any other check: B7). A changed request under the same key withdraws the
  earlier unpaid order and places the new one; if the earlier one is already paid it is refused (409).
- A2: `new → cancelled` removed. A paid order can only be refunded.
- A3: the kiosk sends the total it showed (`expectTotal`); the server refuses (409) if its own differs.
- A4: one rule, `counts` in `lib/orders.ts`, used by the kitchen, the dashboard and the reports.
- B1: GST and discounts are integer maths (`gstOn`, `discountFor`); a fractional or negative price is refused.
- B6: 30 simultaneous orders get 1…30 in both stores (the Supabase one on real Postgres in CI).
- B8: `tests/unit/money.test.ts`: GST exhaustively to ₹2,00,000 against a BigInt reference; discounts
  exhaustively; 600 random orders where the dashboard, the bills CSV, the GST CSV and the dish CSV must agree.
- Found by B8: the discount line in the dish CSV was exported as text (`'-42.00`), so a spreadsheet
  could not sum it. Fixed.

2026-11-14 · second PR (`supabase/migrations/0006_order_integrity.sql`, the owner runs it once):

- B2: CHECK constraints: the bill adds up, amounts are whole and not negative, CGST = SGST, a discount
  names its code, a refund is the whole bill. `NOT VALID`, so they bind new and changed rows without
  re-judging the old test orders (B9).
- B3: a trigger refuses any change to a saved order's dishes, amounts, number, day, type or payment
  type. It also allows only the status moves in `lib/orders.ts` (`order_move_ok`; a test compares every
  pair), fixes the payment time once set, and lets a refund be written once, for a paid order.
  Deleting orders is still possible (needed for the go-live clean-up, A5).
- B4: `order_events`, written by a trigger in the same transaction as each change. The dashboard's
  order sheet shows it. It records the time and the change, not a person: the shop shares one PIN.
- B5: `place_order` takes a lock on the checkout key first, so a double submit finds the first order
  before it would take a number.
- Before 0006 is run the app works as before: the order sheet falls back to the times on the order.
