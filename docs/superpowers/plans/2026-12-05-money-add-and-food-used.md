# Money: adding costs fast, and food counted when used. Implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the three-step "add what you bought" sheet with one sheet (day first, quick amounts, a bill slip), and make the Money tab subtract food used instead of food bought.

**Architecture:** The stock maths is a new pure module, `lib/stock.ts`, called by `summarize` in `lib/money.ts`. One new table holds the owner's counts. The sheet is rebuilt from small components under `app/admin/screens/`; the trip save contract does not change.

**Tech stack:** Next.js 15, TypeScript strict, Supabase (server only), Vitest, Playwright. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-05-money-add-and-food-used-design.md`. Read it first; this plan does not repeat the screens' wording, which is fixed there.

## Global constraints

- Read `CLAUDE.md`. Money is whole rupees in integer maths. English only. Owner-app UI uses the `i-` and `mn-` pieces; no gradients, no emoji, no new one-off styles where a piece exists.
- Files stay about one thing and under about 400 lines. `lib/money.ts` (434) and `MoneyAdd.tsx` (423) are at the limit: new logic goes in new files.
- The trip save contract (`key`, idempotent retry, `replaces`) is not touched.
- Every on-screen string is copied from the spec exactly.
- Existing `data-testid`s that survive keep their names: `money-add`, `money-sheet`, `mn-find`, `mn-tile-<id>`, `mn-amount` (the rupee box of the row in focus), `mn-err`, `mn-pickday`, `mn-arrange`, `mn-hidden`, `mn-item-hide`, `mn-new-save`, `mn-trip-total`.
- Commit after each task. Never commit while an e2e run is building or running.
- Local server: `scripts/serve-local.sh <port>`; stop with `scripts/stop-server.sh <port>` in its own command.
- This release changes shop code (`lib/`), so it is merged before noon IST or after closing, never during shop hours.

## Review focus

1. A back-dated purchase or a removed bill changes earlier lots: every figure must recompute from the rows, with nothing cached between requests.
2. Two phones saving a count for the same day: the later one wins, with no error.
3. The count sheet opened before migration 0026 is run: it says a database update is needed and the rest of the tab works on estimates.
4. A bill with 30 rows, some grey: the slip scrolls inside the sheet and the Save button stays reachable above the phone's keyboard.
5. An item taken off the list that is on the bill being repeated: its row still comes back (as a correction does today) and saves.

Each has a test in the task that owns it (1: Task 2; 2 and 3: Task 3; 4 and 5: Task 6).

## Files

| File | Responsibility |
|---|---|
| `lib/stock.ts` (new) | Lots, spans, estimate, counts, food used. Pure. |
| `lib/money-add.ts` (new) | What the sheet offers: usual rows, the bill to repeat, similar names. Pure. |
| `lib/money.ts` | `summarize` uses `lib/stock.ts`; `tilesFor` carries last paid-with and buyer; `cleanCount`. |
| `supabase/migrations/0026_stock_counts.sql` (new), `lib/migrations.ts` | The table. |
| `lib/store/index.ts`, `memory-money.ts`, `supabase/money.ts`, `tests/support/store-contract.ts` | `stockCounts`, `saveStockCount`, `removeStockCount`, `firstOrderDay`. |
| `app/api/admin/money/route.ts` | Wider reads, `count` / `uncount`, new fields. |
| `app/api/admin/money/days/route.ts` (new) | Calendar marks for one month. |
| `lib/client/admin.ts` | Types and calls. |
| `app/admin/screens/MoneyAdd.tsx` | Sheet state and saving only. |
| `app/admin/screens/MoneyDay.tsx` (new) | Day segments and calendar. |
| `app/admin/screens/MoneyPick.tsx` (new) | Usual rows, search, tiles, new item, repeat a bill. |
| `app/admin/screens/MoneySlip.tsx` (new) | The bill slip and its rows. |
| `app/admin/screens/MoneyStock.tsx` (new) | "Used" slip, count sheet, month-start line. |
| `app/admin/screens/Money.tsx`, `MoneySections.tsx`, `MoneyAddParts.tsx`, `app/admin/admin.css` | Tab changes; `PaidBy` loses its day buttons. |
| `docs/money.md` (new), `docs/README.md`, `docs/state.md` | How the estimates work; the Done log. |

---

### Task 1: Lots and the estimate (`lib/stock.ts`)

**Files:** Create `lib/stock.ts`, `tests/unit/stock.test.ts`.

**Interfaces, produces:**

```ts
export interface StockCount { day: string; amount: number }
export interface Lot { itemId: string; day: string; amount: number; span: number } // span in days, >= 1
export const DEFAULT_SPAN = 30;
export const isStock = (s: Pick<Spend, 'kind' | 'qty' | 'unit'>) => boolean; // food or gas, with a quantity
export function lotsOf(spends: Spend[], openingDay: string | null): Lot[];
export function leftOf(lot: Lot, day: string): number; // rupees of the lot unused at the end of `day`
export function estimate(lots: Lot[], day: string): number;
```

- [ ] **Step 1: failing tests** in `tests/unit/stock.test.ts`, using a helper `buy(itemId, day, amount, qty = 1)`:
  - `lotsOf`: rice ₹3,000 on 2026-12-01 and again on 2026-12-11 gives spans 10 and 10 (newest takes the previous span); a single ghee lot gets span 30; two lines of one item on one day are one lot with the amounts added.
  - opening day 2026-11-28: lots dated 11-13 and 11-22 of the same item become one lot on 11-28; with `openingDay` null nothing moves.
  - a line with no quantity, or of kind `packaging`, makes no lot.
  - `leftOf({ day: '2026-12-01', amount: 3000, span: 10 }, d)`: 3000 on 11-30, 2700 on 12-01, 0 on 12-10 and after. `leftOf` of a ₹100 lot over 3 days is 67, 34, 0 (floor of amount × days left ÷ span, half-up).
  - `estimate` adds `leftOf` over lots.
- [ ] **Step 2:** `npx vitest run tests/unit/stock.test.ts` fails (module missing).
- [ ] **Step 3: implement.** Day `d` of a lot is used at the end of day `d`: days used by `day` = `daysBetween(lot.day, day)` clamped to 0..span (check `daysBetween`'s inclusive counting in `lib/orders.ts` and match the test values). `leftOf` = `amount − floor((2 × amount × used + span) / (2 × span))`.
- [ ] **Step 4:** tests pass. **Step 5:** commit "Work out what food is still in the store from what was bought".

### Task 2: Counts and food used

**Files:** Modify `lib/stock.ts`, `lib/money.ts`; tests in `tests/unit/stock.test.ts`, `tests/unit/money-out.test.ts`.

**Interfaces, produces:**

```ts
// lib/stock.ts
export function stockOn(lots: Lot[], counts: StockCount[], day: string): { amount: number; counted: boolean };
export function maxCount(lots: Lot[], counts: StockCount[], spends: Spend[], day: string): number;
export function foodUsed(spends: Spend[], counts: StockCount[], openingDay: string | null, from: string, to: string):
  { used: number; bought: number; start: number; end: number; startCounted: boolean; endCounted: boolean };
// lib/money.ts
export function cleanCount(b: unknown, today: string): StockCount | { error: string };
// summarize gains a last argument: stock: { counts: StockCount[]; openingDay: string | null } = { counts: [], openingDay: null }
// MoneySummary gains: bought: { food: number }; stock: { start: number; end: number; startCounted: boolean; endCounted: boolean }
// MoneySummary.out.food becomes food used.
```

- [ ] **Step 1: failing tests.**
  - A count of ₹9,000 on 11-30 where the estimate there is ₹18,000 across two lots (₹12,000 and ₹6,000 left): `stockOn` 11-30 is `{ 9000, true }`; the day after, each lot's remainder is half of what the plain estimate gives, to the rupee, and the two add up exactly to the scaled total (largest remainder).
  - A count where every lot has ended: the count is one lot of span 30 starting the next day.
  - Two counts: the second scales what the first left.
  - `foodUsed` over November and over December add up to `foodUsed` over both, for a data set with a count on 11-30 and one without.
  - Non-stock food (no quantity) is all used on its day, and on opening day when bought before it.
  - Review focus 1: removing a lot and calling `foodUsed` again gives the figures of a data set that never had it.
  - `maxCount` = stock at the latest earlier count (or 0) + stock purchases after it up to `day`.
  - `cleanCount`: `{ day, amount }` with a day up to today and an amount 0..1,00,00,000 whole rupees; otherwise `{ error: 'Pick a day up to today' }` / `{ error: 'The amount is whole rupees' }`.
  - `summarize`: with the default last argument and no stock lines, every existing assertion in `money-out.test.ts` still holds unchanged; with stock lines, `out.food` is `foodUsed(...).used` and `kept` follows it.
- [ ] **Step 2:** run, fail. **Step 3:** implement. Used = `start + stock bought in period − end + non-stock food and gas in period`, where `start = stockOn(from − 1)`. **Step 4:** `npx vitest run tests/unit` passes. **Step 5:** commit "Count food when it is used, and let a count correct the estimate".

### Task 3: Storage and API

**Files:** Create `supabase/migrations/0026_stock_counts.sql`, `app/api/admin/money/days/route.ts`. Modify `lib/migrations.ts`, `lib/store/index.ts`, `lib/store/memory-money.ts`, `lib/store/supabase/money.ts`, `tests/support/store-contract.ts`, `app/api/admin/money/route.ts`, `lib/client/admin.ts`, `tests/e2e/api.spec.ts`, `tests/e2e/money.spec.ts`.

**Interfaces, produces:**

```ts
// Store
stockCounts(): Promise<StockCount[]>;                       // oldest first; [] before 0026
saveStockCount(c: StockCount): Promise<void>;               // creates or replaces by day; 503 before 0026
removeStockCount(day: string): Promise<void>;               // no error if there is none
firstOrderDay(): Promise<string | null>;                    // IST day of the earliest order that counts()
// POST /api/admin/money
{ count: { day, amount } } -> { count }        // 400 with the spec's "more than everything bought" line when amount > maxCount
{ uncount: day } -> { uncounted: day }
// GET /api/admin/money adds
counts: StockCount[]; stockReady: boolean; usual: Usual[]; repeat: Trip | null   // usual and repeat come in Task 4; send [] and null here
// GET /api/admin/money/days?month=YYYY-MM  (owner PIN)
{ added: string[]; missed: string[] }          // days with a purchase; days with orders, no purchase, not marked quiet, before today
// lib/client/admin.ts
admin.moneyDays(pin, month): Promise<{ added: string[]; missed: string[] }>
MoneyChange |= { count: StockCount } | { uncount: string }
```

- [ ] **Step 1: migration.** Table as in the spec ("Storage and API"), modelled on `spend_quiet_days` in `0021_money.sql` (RLS on, revoke from anon and authenticated, records itself in `schema_migrations`). Add `'0026_stock_counts'` to `lib/migrations.ts`.
- [ ] **Step 2: contract tests first** in `tests/support/store-contract.ts`: save, replace, list oldest first, remove, remove again without error; `firstOrderDay` is null with no orders and the earliest counting order's day otherwise (an unpaid order does not count). Run `npx vitest run tests/unit` and see them fail for the memory store.
- [ ] **Step 3: implement** both stores. Supabase `firstOrderDay`: earliest `token_day` among orders whose status is one `counts()` accepts; read `counts()` in `lib/orders.ts` and mirror it in the filter. Before 0026 is applied the Supabase reads return `[]` the way the other money reads do before 0021.
- [ ] **Step 4: route.** `GET` reads all purchases up to `max(to, today)` (replace the `LOOK_BACK` window for `summarize`; keep it for `tiles` and `buyers`), the counts and `firstOrderDay`, and passes `{ counts, openingDay }` to `summarize`. `stockReady` = memory store or `0026_stock_counts` applied. Add `count` and `uncount` branches after `quiet`.
- [ ] **Step 5: e2e, API level** (`tests/e2e/money.spec.ts`, extend "the Money API…" test; bad input in `tests/e2e/api.spec.ts`): count without PIN is 401; a count with `amount: 1.5`, `amount: -1`, a day tomorrow is 400 with the message; a count above `maxCount` is 400; two saves for one day leave the second (review focus 2); `GET` then shows `summary.stock.endCounted`; `/days` returns the day of a saved purchase in `added`.
- [ ] **Step 6:** `npm run check`; `rm -rf .next && PW_CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npm run e2e -- --trace off --project=admin`. The old sheet's tests still pass here. Commit "Store the owner's count of food left and serve what the new Money screens need".

### Task 4: What the sheet offers (`lib/money-add.ts`)

**Files:** Create `lib/money-add.ts`, `tests/unit/money-add.test.ts`. Modify `lib/money.ts` (`tilesFor`), the route.

**Interfaces, produces:**

```ts
// Tile['last'] gains: paidWith: PaidWith; buyer: string | null
export interface Usual { tile: Tile }                                  // an item with no unit, bought on 3+ of the last 7 days that had any purchase
export function usualOf(tiles: Tile[], spends: Spend[]): Usual[];      // at most 3, most often first
export function repeatOf(spends: Spend[]): Trip | null;                // the latest trip with 4 or more lines
export function similarTo(name: string, items: SpendItem[]): SpendItem[]; // spec screen 3 rule; never the exact same name
```

- [ ] **Step 1: failing tests:** "Quick ration" (no unit) bought on 4 of the last 7 purchase days is usual, an item with a unit bought daily is not, a fourth candidate is dropped; `repeatOf` skips a later 2-line trip; `similarTo('Besann')` finds Besan, `similarTo('rice')` finds "Rice (idli)", `similarTo('Curd')` finds nothing among the default items.
- [ ] **Step 2–4:** fail, implement, pass. The route now sends real `usual` and `repeat`. **Step 5:** commit "Work out the everyday rows, the bill to repeat and look-alike names".

### Task 5: The day control

**Files:** Create `app/admin/screens/MoneyDay.tsx`. Modify `MoneyAddParts.tsx` (`PaidBy` no longer takes or shows the day), `admin.css`, `tests/e2e/money.spec.ts`.

**Interfaces, produces:** `MoneyDay(p: Ctx & { day: string; setDay: (d: string) => void; today: string })`. Test ids: `mn-day-today`, `mn-day-yesterday`, `mn-pickday` (the third segment), `mn-cal`, `mn-cal-<YYYY-MM-DD>`, `mn-cal-prev`, `mn-cal-next`.

- [ ] **Step 1:** mount `MoneyDay` at the top of the existing sheet (all three old steps) and remove the day chips from `PaidBy`. Marks come from `admin.moneyDays` for the month shown; a failed fetch shows the grid with no marks.
- [ ] **Step 2: Playwright.** Rewrite `'"Pick a day" opens the calendar…'`: open the sheet, tap `mn-pickday`, go back one month, tap a day, see the segment read that day, save one item, and find the purchase on that day through the API. A day after today and one older than `MAX_DAYS_BACK` cannot be tapped. A day with a purchase carries the dot (`data-mark="added"`).
- [ ] **Step 3:** admin e2e passes; commit "Put the day first on the add sheet, with a calendar that shows what is missing".

### Task 6: The new sheet

**Files:** Create `MoneyPick.tsx`, `MoneySlip.tsx`. Rewrite `MoneyAdd.tsx`. Modify `MoneyAddParts.tsx`, `admin.css`, `tests/e2e/money.spec.ts`, `tests/e2e/resilience.spec.ts`.

**Interfaces:** consumes `usual`, `repeat`, `tiles`, `similarTo`. `MoneyAdd`'s props gain `usual: Usual[]` and `repeat: Trip | null`; `saved` is unchanged. A slip row is `{ tile: Tile; qty: number | null; unit: Unit | null; amount: number; fresh: boolean }` where `fresh: false` is a grey, from-last-time row. New test ids: `mn-usual-<id>` (its rupee box), `mn-repeat`, `mn-row-<n>`, `mn-row-<n>-qty`, `mn-row-<n>-amount`, `mn-row-<n>-x`, `mn-new` (the new-item row's rupee box), `mn-similar-<id>`, `mn-paid-change`, `mn-save` (the one yellow button), `mn-grey-ask`, `mn-grey-save`, `mn-grey-check`.

- [ ] **Step 1: build** the sheet as the spec's screens 1 to 4 and "What happens to the present sheet". The three old steps and `mn-another`, `mn-review`, `mn-add-more`, `mn-save-trip`, `mn-something-else` go. `MoneyAdd.tsx` keeps the key, `sent`, `tried`, `replaces` logic byte for byte.
- [ ] **Step 2: Playwright**, replacing the first two tests and updating the correction and rename tests:
  - nightly amount: open, type in `mn-usual-<id>`, tap `mn-save`: three actions, one purchase, paid-with and buyer as that item's last purchase.
  - a five-line bill on a back-dated day is one trip of five lines; the tab shows one row "Bill · 5 items".
  - repeat a bill: rows arrive grey; change one; save asks `mn-grey-ask`; `mn-grey-check` returns to the slip, `mn-grey-save` saves.
  - new item in one go: type "Curd", amount, save: the item exists (food, no unit) and so does the purchase; typing "Besann" when Besan exists shows `mn-similar-<id>`.
  - a price that went up is still said as it is typed (the `Per` line under a row).
  - review focus 4: a 30-row bill at 390×844: `mn-save` is in the viewport after scrolling the slip. Review focus 5: repeat a bill whose item was since taken off the list; it saves.
  - `tests/e2e/resilience.spec.ts`: the save fails once (route aborted), the slip keeps its rows, the retry saves one trip.
- [ ] **Step 3:** `npm run check`, admin e2e. Commit "Add costs on one sheet: a nightly amount, or a whole bill on a slip".

### Task 7: The Money tab and the count

**Files:** Create `MoneyStock.tsx`. Modify `Money.tsx`, `MoneySections.tsx`, `admin.css`, `tests/e2e/money.spec.ts`.

**Interfaces:** consumes `summary.stock`, `summary.bought`, `counts`, `stockReady`. Test ids: `money-used` (the row), `money-used-slip`, `money-store` (the row), `mn-count-sheet`, `mn-count-amount`, `mn-count-save`, `mn-count-remove`, `mn-count-ask`, `mn-count-leave`, `money-intro`, `money-intro-ok`, `money-add-more`.

- [ ] **Step 1: build** the spec's screens 5 and 6. The "used" slip ends with a heading "How the app estimates" and this text: "Rice, dal, oil and anything else bought with a quantity is counted as used a little each day, from the day it was bought until the day it is bought again. The newest purchase is expected to last as long as the one before it, or 30 days if it is the first. Things bought as just an amount count on the day they are bought. Your own count replaces the estimate for that night." Local storage keys: `benne14.moneyIntro` (card dismissed), `benne14.countLeft.<YYYY-MM>` (month-start line left).
- [ ] **Step 2: Playwright:** a stock purchase of ₹3,000 today leaves "Food & gas used" below ₹3,000 and `money-store` above ₹0; saving a count of ₹1,000 for today changes "Kept" by the difference and the slip's last line names the count; a count above everything bought shows the spec's refusal; removing the count restores the figure. Review focus 3: with `stockReady` false (mock the GET), the count sheet shows the update line and has no Save. The intro card shows once. The add button no longer overlaps the last row (bounding boxes do not intersect at the bottom of the page).
- [ ] **Step 3:** commit "Show food used on the Money tab, with a count the owner can give".

### Task 8: Words, docs, proof

- [ ] **Step 1:** write `docs/money.md`: what the Money tab counts, the estimate rules from the spec in plain words with one worked example, what a count does, and that past months can move until counted. Add its row to `docs/README.md`. Add the Done line to `docs/state.md`.
- [ ] **Step 2:** commit. Then `npm run check` and the whole e2e suite (command in `CLAUDE.md`, every project).
- [ ] **Step 3:** side by side with `main` (worktree, same seeded data, 390×844): Money tab, add sheet, a saved bill row, the Every month page. Send the owner the screenshots and list every visual difference.
- [ ] **Step 4:** an independent audit as `CLAUDE.md` requires, with the verdict per core flow; fix or explain each finding.
- [ ] **Step 5:** open the pull request only when the owner asks. In the report: migration `0026_stock_counts.sql` pasted inline to run first; the release reloads shop screens, so before noon IST; past months' "Kept" will change; ask for the go-ahead to turn the ₹9,000 row into the 30 November count.
