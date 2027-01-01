# How the app works

One Next.js 15 app (App Router, TypeScript strict) on Vercel. Screens are client components that talk
to route handlers under `app/api`; the handlers are the only code that touches the database.

## Layout

```
app/kiosk/Kiosk.tsx + screens/      kiosk: cart + screen switching; one file per screen
app/kitchen/Kitchen.tsx + parts     kitchen display: Chit, Pass (the ready shelf), Tray, History, hooks, icons
app/board/Board.tsx                 TV order board (the shop has two)
app/r/[id]/Receipt.tsx              phone bill + live status
app/admin/Admin.tsx + screens/      owner dashboard: PIN gate + tabs; one file per tab
app/api/...                         route handlers (below)
components/                         Fit (fixed-size design scaled to the device), PinGate, Catalog (menu state)
lib/menu.ts                         the dishes, extras and notes, in code + merge with the owner's changes
lib/pricing.ts                      prices a cart: extras, GST to the paisa (2.5% + 2.5%), total rounded to the rupee
lib/orders.ts                       order model, status rules, IST day helpers
lib/reports.ts                      dashboard numbers and CSV, pure functions over orders
lib/store/                          storage: memory.ts (dev, tests) and supabase/ (production: orders, menu, events, offers, system), one interface
lib/client/                         browser side: http, api (screens), admin (owner app), poll, screen (self-care), watch
lib/server.ts, lib/admin.ts         request helpers: JSON bodies, the two PINs + lockout, input cleaning
lib/kioskkey.ts                     the signed key a set-up kiosk tablet sends with every order
lib/instacollect.ts, lib/gateway.ts UPI through Easebuzz InstaCollect; settle() is the one place a payment is confirmed
lib/easebuzz.ts                     the spare Easebuzz payment page (not run by the shop) + pieces InstaCollect shares
lib/system.ts, watch.ts, push.ts    what is wrong right now, the check that runs it, phone notifications
components/Recover.tsx              "One moment" and a reload when a screen crashes
scripts/                            serve-local.sh, stop-server.sh (local runs that never touch the real database)
supabase/migrations/                SQL, run by hand in order; logged in schema_migrations
```

## Data

- `orders`: one row per order. `lines` is a JSON snapshot of what was bought (names, prices, extras,
  notes at order time), so later menu changes never alter a past bill or report. Totals, GST, payment
  method, status, timestamps, refund fields.
- `token_counters`: last order number per IST day. `place_order()` is the only way orders are created:
  it is idempotent on the checkout key and hands out 1, 2, 3… per day.
- `menu_dishes`, `menu_layout` (0009): dishes the owner added from the dashboard (drafts until published), which dishes are hidden, and the order of the menu. `mergeCatalog()` merges them with the dishes in code; hidden dishes and drafts are left out of the catalog the kiosk and the server price from. Photos go to the Supabase Storage bucket `dish-photos` through `/api/admin/photo`.
- `menu_layout.sections` (0010): the owner's own sections, new names, the order of sections and which are hidden, as one JSON value. `mergeSections()` turns it into `catalog.cats`; a dish in a hidden section is left out of the menu like a hidden dish.
- `push_subs`, `alerts`, `app_keys` (0013): phones that switched notifications on, the problems announced (one open row per problem, so each is announced once), and the VAPID key pair the app makes for itself. `lib/watch.ts` runs the check (triggered by `GET /api/orders` and `/api/admin/system` at most once a minute per server, and by the uptime job through `/api/watch`); `lib/push.ts` sends through `web-push`; `public/sw.js` shows the notification. Push endpoints are limited to the real push services.
- The owner's own photo of a dish that came with the app is `extras.photos` in the menu layout row (next to `dishSets`, the other per-dish change for those dishes); `mergeCatalog()` puts it on the dish and `photoFor()` falls back to the photo in `/food`.
- `orders.invoice_no`, `invoice_counters` (0015): the GST invoice number, given by a trigger in the same transaction as the payment, one unbroken run per financial year; fixed once given. The shop's legal details printed with it are in `lib/shop.ts`; the rules are in `docs/tax-invoice.md`.
- `timings` (0014): how long placing an order, a kitchen tap and each Easebuzz call took (`timed()` in `lib/server.ts`, written after the answer has gone out; polling is recorded only when slow or failed; the newest 5,000 are kept). `db_stats()` gives the database's size. `lib/tech.ts` turns these, the error log and today's orders into the owner app's technical page (`/api/admin/tech`) and its "Copy report" text.
- `devices`, `error_log` (0012): which screens are alive (each posts to `/api/beat` every 30 s through `useWatch`) and what went wrong (`/api/log` from screens, `fail()` on the server). `lib/system.ts` turns them into the owner app's System page (`/api/admin/system`). Both endpoints are open (the kiosk has no PIN): short clipped fields, a per-address brake, and capped tables.
- `page_opens` (0028): one row each time a phone opens the customers' menu (`/menu`, from the table card) for the first time that day: when, and which link. `lib/seen.ts` turns a week of them into owner app → System → Table cards. Open endpoint `/api/seen`: one validated word, a per-address brake, a capped table.
- `kiosk_visits` (0029): one row per kiosk visit: screens, a few known kinds of tap, the wait for the QR, how it ended, the ids of its orders. No customer details and no link to `orders`. Rules and the reason for each in `docs/visits.md`.
- `menu_layout.extras` (0011): the owner's own extras, sets of extras and kitchen notes, new names, what is switched off, and which set each dish offers (`ExtrasLayout` in `lib/menu.ts`; changed through `/api/admin/extras`). `mergeCatalog()` builds `catalog.groups` and `catalog.notes` from it; `notesFor(item, catalog)` says which notes a dish takes. Extras and notes are switched off, not deleted: the kitchen loads the full catalog so old chits keep their colours.
- `menu_overrides`, `option_overrides`: the owner's changes on top of `lib/menu.ts` (price, name,
  description, sold out today; extras' prices). `save_menu_edit()` writes an edit and its history in one transaction.
- `admin_events`: change history (menu edits, refunds). `schema_migrations`: which SQL files ran.
- Row-level security is on with no policies: only the server (secret key) reads or writes.

## Order life

`pending_payment` (UPI QR showing) → `awaiting_cash` (customer says paid / card / cash at counter) →
`new` → `cooking` → `ready` → `handed_over`; `cancelled` from the unpaid states. Allowed moves are the
`NEXT` table in `lib/orders.ts`. Card and cash orders leave `awaiting_cash` from the owner app or the
staff's counter app (`docs/counter.md`), and the order records which (`confirmed_by`). Every staff move carries the status the tablet last saw, and the server
refuses it (409) if the order moved on, so two tablets can't undo each other.

## Rules that keep it correct

- **The server prices every order** from `mergeCatalog(store.getOverrides())`. The kiosk sends dish ids
  and choices only. A sold-out dish is refused.
- **Checkout is idempotent** (one key per checkout): retries and double taps make one order.
- **Screens poll** (kitchen and TV every 3 s while an order is open; every 5 s and 15 s when none is; sooner after a missed answer) through `usePoll`: paused while hidden, backing off
  after failures, with a visible offline state. No Realtime.
- **Unfinished orders stay live for 6 hours** regardless of date; history and reports are per IST day.
- **Open screens reload themselves after a deploy** (`/api/version` vs the build they loaded); the kiosk
  only on its start screen.
- **Three locks.** The staff PIN (`x-staff-pin`, 4 digits) guards kitchen actions; the owner PIN
  (6 digits, same header) guards `/api/admin/*` and also works wherever the staff PIN does; a kiosk key
  (`x-kiosk-key`, given once to a tablet in exchange for the staff PIN) is needed to place an order.
  Wrong PINs lock an address out after 30 tries in 10 minutes. Each wrong PIN is also written to the
  database (`pin_failures`, migration 0030: a time and a scramble of the address), so the lock holds
  on every copy of the server and across restarts, and 20 in ten minutes from anywhere tells the
  owner's phone once an hour at most (logged as a note, "many wrong PINs"). A device a PIN was typed
  on gets a key (`x-staff-key`) that lets it through a locked address with the staff PIN, exactly
  right, and nothing else (never the owner's PIN, so the key is no way to try PINs): the kitchen
  shares the shop's Wi-Fi address with every customer, and their guessing must not blank it.
- **An order's id is a secret between the order's own screens.** It opens the phone bill, so it is
  never in anything open: the TV's lists carry a stand-in. `/kiosk` on a device that was never the
  kiosk says "Page not found" on a phone-size screen; a tablet-size screen (600 px or more on its
  short side) is always offered the staff PIN pad, so staff never need a special address, and a phone
  is set up at `/kiosk?setup` (`mayBeKiosk` in `lib/client/api.ts`). A TV still running the code from
  before 2026-12-12 asks for the plain list from `/board`; it is answered with the wall's list.

## API

| Route | Who | What |
|---|---|---|
| `POST /api/orders` | kiosk key | place an order (120 a minute per tablet) |
| `GET /api/orders` (`?view=today`) | staff PIN (the owner's works) | live orders / today's history, in full: for the kitchen and the owner app. A request with no PIN is refused without counting as a wrong PIN |
| `GET /api/orders?view=board`, `?view=collected` | open | the TV's lists: only what the wall shows (`lib/wall.ts`): number, name, status, dish names, a stand-in id; no real ids, prices or payment details |
| `GET /api/orders/[id]`, `/upi` | open (needs the order id) | one order; its UPI QR while unpaid |
| `POST /api/orders/[id]/gateway` | kiosk key to start; open with the order id to ask | start a payment (the kiosk alone), or ask whether it is paid |
| `POST /api/orders/[id]/claim` | kiosk key | "I've paid" or cancel, only while unpaid |
| `POST /api/orders/[id]/pay` | mock payments only | "Simulate payment" in tests and demos |
| `POST /api/orders/[id]/status`, `/given` | staff PIN | move an order; tick dishes as given |
| `GET /api/kiosk`, `POST /api/kiosk` | open / staff PIN | kiosk switches; set a tablet up as the kiosk |
| `GET`/`POST /api/staff` | open, rate-limited | PIN lengths; check a typed PIN (a right one is answered with a key for that device) |
| `GET /api/menu`, `/api/popular` | open | the owner's menu changes (no drafts); best-seller ids |
| `POST /api/discounts/check` | open, rate-limited | does this code work (for display only) |
| `/api/admin/*` | owner PIN | reports, CSV, menu, dishes, extras, photos, offers, customers, refunds, system page, notifications |
| `POST /api/beat`, `/api/log` | open, rate-limited | a screen says "I'm here"; a screen reports an error |
| `POST /api/seen` | open, rate-limited | a customer's phone says "a menu was opened" (one word, nothing about the phone) |
| `POST /api/visit` | kiosk key | the kiosk hands over the diaries of visits that have ended; never fails the kiosk |
| `GET /api/admin/visits` | owner PIN | one day of kiosk visits and the day's numbers |
| `GET /api/watch` | open, rate-limited | run the system check now (the uptime job) |
| `/api/payments/easebuzz/webhook`, `/return`, `/api/payments/instacollect/webhook` | Easebuzz | payment messages; never trusted on their own |
| `GET /api/health`, `/api/version`, `/api/ping`, `/api/qr` | open | setup check (no secrets); running build; is the server up; QR for a bill link |

Known gaps in who may call what are tracked in `docs/audit.md` section A.

## Payments

Production runs `PAYMENTS=instacollect`: each UPI order gets a QR from Easebuzz InstaCollect, drawn
by the kiosk and confirmed by asking Easebuzz (section "UPI through Easebuzz" below). If Easebuzz
does not answer, the kiosk offers card and cash where the owner has switched them on, otherwise
"Please ask at the counter". Card and cash are confirmed by the owner in the owner app, never by the
kitchen. `PAYMENTS=easebuzz` is a spare the shop does not run: Easebuzz's payment page.
`PAYMENTS=mock` swaps in a fake payee for tests. With no gateway configured the kiosk falls back to
the shop's own QR with "I've paid" and a 5-minute timer; customers never see it in production and it
is due for removal. Details: `docs/payments.md`.

## Tests and delivery

`docs/testing.md`. Every push runs typecheck, lint, format check, unit + database tests, the store
contract on a real Postgres, and the browser suites; every push to `main` is smoke-checked on the live
site after Vercel deploys it; an uptime check runs during shop hours.

## Discount codes and phone numbers

- **Codes** live in `discount_codes` (owner makes them in the dashboard's Offers tab). A code is a
  percentage or a flat amount, with an optional minimum order, cap and last day. It comes off the item
  total **before GST**; `orders.savings` holds the amount, `orders.discount_code` the code, and
  `orders.subtotal` is the taxable value after the discount (so reports and the GST export stay right).
- The kiosk asks `/api/discounts/check` whether a code works, only to show it; the order is priced again
  at checkout (`priceOrder(lines, catalog, rule)`). A code that stopped working, or an order under the
  code's minimum, is refused with a message rather than charged in full. Ten wrong codes from one
  address in ten minutes are cut off.
- **Phone numbers** are optional and only taken next to a line saying they are for offers from Benne 14,
  so a stored number carries consent (the first order's date is the consent date). The number is stored on
  the order row but is **not part of the `Order` object**: orders are read by the TV, the phone bill and
  public endpoints. Only `Store.listCustomers()` (the `customers` view, paid orders only) reads it, behind
  the PIN. The app sends no messages; the list downloads as CSV.
- **Switches**: `kiosk_settings` (one row) says whether the kiosk shows the code box and the phone box.
  `/api/kiosk` tells the kiosk on every start screen; the code box also needs one usable code. With a
  switch off the server ignores a number and refuses a code, whatever the client sends.
- Before migration 0005 is run, the Supabase store answers "no codes, both switches off" and orders
  still go through.

## Order integrity (what keeps the numbers right)

- **One place decides each thing.** Prices and GST: `lib/pricing.ts` (integer maths). What counts as
  takings: `counts()` in `lib/orders.ts`. Which status moves exist: `NEXT` in `lib/orders.ts`.
- **Checkout** is idempotent on `<kiosk key>:<fingerprint of the request>`. A retry returns the saved
  order; a changed request under the same key withdraws the earlier unpaid order. The kiosk sends the
  total it showed (`expectTotal`) and the server refuses if its own differs.
- **The database guards itself** (migration 0006): CHECK constraints (the bill adds up), a trigger
  that makes a saved bill read-only and allows only `NEXT`'s moves (`order_move_ok` mirrors it; a test
  compares every pair), and `order_events`, a log written by trigger in the same transaction.
- **Tests that hold it together:** `tests/unit/money.test.ts` (GST exhaustively against a BigInt
  reference; dashboard = bills CSV = GST CSV = dish CSV over random orders), `tests/unit/db.test.ts`
  (the SQL rules in PGlite), `tests/support/store-contract.ts` (both stores, incl. 30 orders at once).

## UPI through Easebuzz

**What the shop runs: InstaCollect** (`PAYMENTS=instacollect` with `EASEBUZZ_WIRE_KEY` and
`EASEBUZZ_WIRE_SALT`; `lib/instacollect.ts`). One order is one InstaCollect order (a dynamic QR)
whose unique request number is the order id without dashes, so nothing extra is stored to match a
payment to its order. The kiosk's UPI screen asks `POST /api/orders/[id]/gateway` how to show the
payment (`start`: a QR the server draws) and whether it is paid (`check`, every 3 s); Easebuzz can
also call `/api/payments/instacollect/webhook`, and the kitchen's and TV's polling re-checks orders
still waiting. Every path ends in `settle()` in `lib/gateway.ts`, which asks Easebuzz directly and
only then calls `Store.confirmPayment` (one conditional update: paid, with Easebuzz's reference;
migration 0007 keeps it on the order and in `order_events`). A message alone, even a correctly
signed one, never marks an order paid.

**Spare, not what the shop runs: the Easebuzz payment page** (`PAYMENTS=easebuzz` with
`EASEBUZZ_KEY` and `EASEBUZZ_SALT`; `lib/easebuzz.ts`). Same route, same `settle()`; the kiosk shows
Easebuzz's page in a frame, one order is one gateway transaction, and Easebuzz calls
`/api/payments/easebuzz/webhook`. Kept working and tested; switch only on purpose
(`docs/payments.md`).
