# Store and Fridge (release 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner app's Store and Fridge pages: shelves of things and tubs, the dial, setup, Bought,
Threw some away, Made, Empty and Refill, the weekly count, the night check, To buy and To make, editing
by holding, and a Store row on Today.

**Architecture:** One pure rules file (`lib/shelf.ts`) computes everything the pages show from three
stored lists (things, moves, tubs) and a few marks; one owner-PIN route reads and writes them; the
pages draw what the server computed and send one change at a time with an idempotency key. The look is
ported from the approved mockup, `prototype/store.html`, into React components and `app/admin/store.css`.

**Tech Stack:** Next.js 15, React 19, TypeScript strict, Supabase (server only), Vitest, Playwright.
No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-13-store-shelf-design.md`, plus the owner's word of
2026-12-13 (below, "Changes from the spec"). Mockup: `prototype/store.html` (published as artifact
version `1797199274-8e2a`). Open it in a browser to see every piece working; its script is the
reference for motion, gestures and copy.

## Changes from the spec (owner, 2026-12-13, after the spec was written)

- Fridge kinds: **Batter**; **Coconut chutney**, **Tomato chutney**, **Sambar**; **Filter coffee
  powder**, **Masala tea powder**. Fridge shelves: Batter; Chutney and sambar; Coffee and tea.
- **Podi is not in the fridge.** It goes on the store's Kitchen shelf: ghee, oil, podi.
- **Dates on a thing's card** (owner, 2026-12-13): the card shows the thing's latest entries, newest
  first, each with its date and who: "Counted 130 · Sun 13 Dec · Papa", "Bought 500 · ₹450 · Fri 11
  Dec". At most 5. A tub's card shows the day it was made the same way.
- **A wrong entry can be removed** (gap found while adding the dates): swipe an entry left on the card
  to remove it, with Undo. The view is recomputed without it.
- **Tubs are never marked "throw away" or "last day" by the app**, and kinds have no "keeps N days".
  A tub's word is only: **use first** (the oldest tub of its kind, when there are two or more),
  **made today**, or **N days old**. Emptying a tub or refilling it is done by hand, quickly: a tub's
  card has two big buttons, **Empty** and **Refill**. The night check's left swipe is **Empty**.
  "Threw it away" is not on tubs at all. Spec question 3 (days each kind keeps) is dropped.

## Rulings made while planning (each can be undone cheaply)

- **The starting things and fridge kinds live in code** (`DEFAULT_THINGS`), and the table holds only
  the owner's additions and changes by the same id, as `closing_lines` does. Costs if wrong: a seed
  migration later.
- **A fridge kind is a thing** (on a fridge shelf), so one set of maths serves both pages: a night
  check is a `count` move of the kind's total, Made is a `made` move, Empty is nothing (the next
  count sees it). Tubs are only how that total is split, with a day each.
- **"Runs out Tuesday"**, without "at lunch". The shop's service times are not in code yet.
- **Who did it** (`by`) is the name this phone uses in Closing (`benne14.closingName`), or none. The
  store never asks for a name.
- **Release 1 includes the weekly count, the night check and both lists** (they are owner-app UI and
  share the deck with setup). **Release 2 is the reminders only** (`shelfWatch`, `lib/watch.ts`, the
  notification wording). Its table, `shelf_sent`, is created now so there is one migration.
- **Release 1 reloads the shop's screens once**: it changes `lib/store/` and `lib/migrations.ts`,
  which are shop code. It goes out before noon IST or after closing.

## Global Constraints

- English only; short human wording; no emoji as icons; no pill-chip clutter (CLAUDE.md).
- Yellow `--benne` for fills and buttons; yellow text or outlines use `--benne-fg`.
- Fonts already self-hosted: Big Shoulders (figures, headings), Familjen Grotesk (body).
- Quantities are whole numbers in the smallest unit: `pc` (pieces), `g`, `ml`. Money is whole rupees.
  No floating-point arithmetic on stored amounts; the dial shows kg and litres as `g/1000` for display
  only.
- Every write carries `key` (8 to 64 of `[A-Za-z0-9_-]`); the same key twice changes nothing.
- `/api/admin/shelf` needs the owner PIN (`adminDenied`).
- The store never reads or writes Money's tables or `stock_counts`.
- Code says **shelf**; the UI says **Store** and **Fridge**.
- Gestures: the track phase is 1:1 with the finger (direct `transform` writes, no React state per
  move); release uses a spring or the iOS sheet curve `cubic-bezier(0.32, 0.72, 0, 1)` over 500 ms;
  never `@keyframes` on anything a gesture touches; hit targets at least 44 px; under
  `prefers-reduced-motion` no spin and no bounce.
- Sheets start with `<Grab close={…} />`; the page registers with `onBack` (through `Admin.tsx`'s
  `under`, as Closing does).
- Files stay under about 400 lines.
- Limits: a name 1 to 30 characters; qty 0 to 1,000,000 (in its unit); `paid` 0 to 1,000,000 rupees;
  `step` 1 to 100,000; at most 80 things of the owner's own; at most 60 tubs in the fridge.

## Review Focus

1. **A save that fails** (no internet, 503 before the migration): the dial and the picture go back to
   what was saved, and the page says "Not saved: no internet." or "The store needs database update
   0031_shelf." Pinned in Task 6 (resilience) and Task 3 (route before migration).
2. **The same save twice** (a double tap, a retry after a timeout): one move, one tub. Pinned in
   Task 2 (contract) and Task 3 (api).
3. **Two phones at once** (dad counting while brother adds a thing): each change is its own row, the
   view is recomputed from rows, nothing is overwritten wholesale. A thing hidden on one phone and
   counted on the other keeps its count. Pinned in Task 2 (contract: moves on a hidden thing are kept).
4. **A thing with no counts, one count, or only a guess**: never shows 0 or "runs out today"; shows
   outlines, the count, or "?". Pinned in Task 1.
5. **The night across midnight**: a night check at 00:20 belongs to the night before (`nightOf`), so
   "made today" and "N days old" do not jump at midnight. Pinned in Task 1.

---

### Task 1: The rules (`lib/shelf.ts`)

**Files:**
- Create: `lib/shelf.ts` (types, starting things, the maths, the view), `lib/shelf-words.ts` (Benne's
  lines, labels, the Today row's words) if `lib/shelf.ts` passes 400 lines
- Test: `tests/unit/shelf.test.ts`

**Interfaces:**
- Produces (exact names; later tasks use them):

```ts
export type Unit = 'pc' | 'g' | 'ml';
export type Area = 'store' | 'fridge';
export const SHELVES: { id: ShelfId; name: string; area: Area }[]; // in page order
// store: packaging 'Packaging', cutlery 'Cutlery and bags', kitchen 'Kitchen', dry 'Dry store', spices 'Spices'
// fridge: batter 'Batter', chutney 'Chutney and sambar', tea 'Coffee and tea'
export type ShelfId = 'packaging' | 'cutlery' | 'kitchen' | 'dry' | 'spices' | 'batter' | 'chutney' | 'tea';
export const PICS: readonly string[]; // the drawings' keys, as in the mockup's draw.js
export interface Thing { id: string; shelf: ShelfId; name: string; pic: string; unit: Unit; step: number; pos: number; hidden?: boolean; custom?: boolean }
export const DEFAULT_THINGS: Thing[];
export interface Move { key: string; thing: string; kind: 'count' | 'bought' | 'made' | 'threw'; qty: number; paid: number | null; why: 'spoiled' | 'broken' | 'spilled' | null; by: string | null; at: string }
export interface Tub { id: string; thing: string; day: string /* YYYY-MM-DD, the night it was made */; qty: number; pos: number; gone: string | null /* ISO when emptied */; by: string | null; at: string }
export type Marks = Record<string, string>; // 'done:<shelfId>' → ISO
export function allThings(stored: Thing[], all?: boolean): Thing[]; // defaults merged with stored by id, ordered by shelf then pos; hidden only when all
export function cleanThing(b: unknown, id: string, existing: Thing[]): Thing | { error: string };
export function cleanOrder(b: unknown, existing: Thing[]): Thing[] | { error: string }; // [{ shelf, ids }] → new shelf + pos
export interface ThingView { id: string; name: string; pic: string; unit: Unit; step: number; n: number | null; perDay: number | null; daysLeft: number | null; runsOut: string | null /* weekday */; guess: boolean; get: number | null /* to buy or make */; price: number | null; lastCount: string | null; recent: Recent[] }
export interface Recent { key: string; kind: Move['kind']; qty: number; paid: number | null; why: Move['why']; by: string | null; at: string }
export function entryWords(r: Recent, unit: Unit): string; // 'Counted 130 · Sun 13 Dec · Papa' (IST date; '· Papa' only with by; '· ₹450' only with paid)
export interface TubView { id: string; thing: string; day: string; qty: number; word: string /* 'use first' | 'made today' | 'N days old' */; tape: number /* 0 = Mon … 6 = Sun */ }
export interface ShelfView { id: ShelfId; name: string; area: Area; done: boolean; things: ThingView[]; tubs: TubView[] }
export interface StoreView { ready: boolean; now: string; night: string; shelves: ShelfView[]; setup: { store: boolean; fridge: boolean; next: ShelfId | null }; say: { store: Say; fridge: Say }; toBuy: string[]; toMake: string[]; weekly: string[]; nightDone: boolean; today: string }
export interface Say { lead: string; rest: string; small: string }
export function storeView(things: Thing[], moves: Move[], tubs: Tub[], marks: Marks, nowMs: number, ready: boolean): StoreView;
export const KEY_RE = /^[A-Za-z0-9_-]{8,64}$/;
export const MAX_QTY = 1_000_000, MAX_PAID = 1_000_000, MAX_STEP = 100_000, MAX_OWN = 80, MAX_TUBS = 60, MAX_NAME = 30;
```

- Consumes: `nightOf` from `lib/closing.ts` (the night a time belongs to: before 6 am is the night
  before), `addDays` from `lib/orders.ts`.

**The maths, exactly (from the spec, "How the app works out days left"):**
- Moves for one thing, oldest first. `counts` = its `count` moves.
- **On hand** = last count + `bought` and `made` since − `threw` since − round(perDay × days since the
  last count), never below 0. Days are fractional from the ISO times. No count → `n: null`.
- **perDay**: for each pair of counts in a row, `used = earlier + in − threw − later` over the days
  between (at least 0.5 day apart, else the pair is skipped). Pairs with `used < 0` are skipped. Take
  the last 4 pairs; perDay = Σused ÷ Σdays (weighted by days). Fewer than one pair → null.
- **daysLeft** = floor(n ÷ perDay) when perDay > 0, else null. **runsOut** = the weekday name of
  now + daysLeft days (IST), only when daysLeft ≤ 13.
- **guess** = the last count is older than 21 days.
- **get**: store things with daysLeft ≤ 5 or guess: enough for 14 days (`ceil(perDay × 14 − n)`),
  rounded up to the last `bought` qty (a pack) when there is one, at least one pack. Fridge kinds with
  daysLeft ≤ 1 (or n = 0 after setup): enough for 2 days, rounded up to the last `made` qty.
  Guesses with no perDay: the last pack. `price` = the last `paid` per unit × get, rounded to rupees,
  or null.
- **Fridge**: a kind's `n` after setup is the sum of its tubs that are not gone; a tub's word: the
  oldest tub of its kind when it has two or more → `use first`; `day === night` → `made today`;
  otherwise `N days old` (`1 day old`). No other words.
- **Shelf done** = `marks['done:<id>']` is set. `setup.store` = all five store shelves done;
  `setup.next` = the first shelf not done (store first, then fridge).
- **weekly** = ids of visible store things on done shelves whose last count is 7 days old or more,
  fastest-moving first (by perDay), unknown last. **nightDone** = a count move on every fridge kind with
  a tub, at a time whose `nightOf` is tonight.
- **toBuy** / **toMake** = ids with `get !== null`, store and fridge.
- **Benne** (`say`), store, first match wins:
  - setup, nothing done: `{ lead: "Let's fill the store.", rest: 'Start with Packaging.' }`;
  - setup, some done: `lead: '2 of 5 shelves.'`, `rest: 'Next: Kitchen.'`;
  - a thing with daysLeft ≤ 2: `lead: '<Name> run out on <Weekday>.'` (`runs` for a name not ending
    in s), `rest: 'Buy <get in its unit> today.'`, `small: 'Then <next two names>.'` when there are more;
  - perDay unknown everywhere: `lead: 'The store is counted.'`, `rest: "Days left show after next Sunday's count."`;
  - else `lead: 'All good.'`, `rest: 'Nothing runs out this week.'`.
  - Fridge: setup → `lead: 'Now the fridge.'`, `rest: 'Start with Batter.'` / `'Next: Coffee and tea.'`;
    the oldest batter tub with another one younger → `lead: 'Use the <colour> batter first.'`,
    `rest: 'It was made on <Weekday>.'`; a kind to make → `small: 'Make <get> <name> tonight.'`;
    else `lead: 'The fridge is good.'`.
- **Tape colours** (index 0 = Monday): red, orange, yellow, green, purple, grey, blue.
- **Display of qty** (`qtyWords(qty, unit)`): pc → `500`, g → `1.5 kg` (whole kg without a decimal,
  below 1 kg → `600 g`), ml → `8 L` / `500 ml`. Integer maths: `Math.floor(q / 1000)` and the
  remainder; never `q / 1000` stored.

**Starting things** (`DEFAULT_THINGS`; `step` in the thing's unit, ids are the lowercase words):
- packaging: bowls (pic `bowls`, pc, 10), water cups (`cups`, pc, 10), paper plates (`plates`, pc, 10),
  50 ml tubs (`tubs`, pc, 10)
- cutlery: spoons (`cutlery`, pc, 10), carry bags (`bags`, pc, 10), forks (`cutlery`, pc, 10), tissues (`stack`, pc, 100)
- kitchen: ghee (`tin`, g, 500), oil (`jerry`, ml, 1000), podi (`podi`, g, 100)
- dry: urad dal (`sack`, g, 500), chana dal (`sack`, g, 500), rice (`sack`, g, 1000), arhar dal (`sack`, g, 1000), besan (`sack`, g, 500)
- spices: red chilli, rai, imli, jeera, methi (`jar`, g, 100)
- batter: batter (`bucket`, g, 1000)
- chutney: coconut chutney (`bucket`, g, 500), tomato chutney (`bucket`, g, 500), sambar (`bucket`, ml, 1000)
- tea: filter coffee powder (`jar`, g, 100), masala tea powder (`jar`, g, 100)

Use the mockup's `KINDS`, `SH` and `FSH` for the exact picture each uses; where they differ from this
list, this list wins.

- [ ] **Step 1: Write the failing tests** in `tests/unit/shelf.test.ts`, with fixed times (IST):
  - `perDay` from 2 counts (1000 then 700 three days later → 100), from 3 counts with a buy of 500
    between (→ weighted), a negative pair skipped, two counts an hour apart skipped;
  - on hand with a buy and a throw since the last count; never below 0;
  - no counts → `n: null, daysLeft: null, guess: false`; one count → `n` set, `perDay: null`;
    a count 22 days old → `guess: true` and on `toBuy`;
  - daysLeft 2 on a Sunday → `runsOut: 'Tuesday'`, Benne `lead: 'Bowls run out on Tuesday.'`;
  - to buy rounds up to the last pack (need 430, last bought 500 → 500; need 600 → 1000);
  - `qtyWords(1500,'g') === '1.5 kg'`, `qtyWords(600,'g') === '600 g'`, `qtyWords(8000,'ml') === '8 L'`;
  - tubs: two batter tubs (Saturday, Sunday) on Sunday night → `use first`, `made today`; a tub made
    at 23:50 and seen at 00:20 is still `made today`; a three-day-old tub → `3 days old`; never
    `throw away`;
  - setup: no marks → `next: 'packaging'`, store say "Let's fill the store."; all five store marks →
    `setup.store` true, `next: 'batter'`;
  - `cleanThing`: a name of 31 characters, an unknown shelf, unit or pic, step 0 → error; podi stays
    on kitchen;
  - weekly: a thing counted 8 days ago is due, one counted today is not;
  - `recent`: newest first, at most 5; `entryWords` gives `'Counted 130 · Sun 13 Dec · Papa'` and
    `'Bought 500 · ₹450 · Fri 11 Dec'`.
- [ ] **Step 2: Run** `npx vitest run tests/unit/shelf.test.ts`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `lib/shelf.ts` (and `lib/shelf-words.ts` if needed) to the interfaces above.
- [ ] **Step 4: Run** the same command. Expected: all pass. Then `npm run check`.
- [ ] **Step 5: Commit** `git commit -m "Add the store's rules: on hand, days left, to buy, tubs, setup"`.

### Task 2: Storage and migration `0031_shelf`

**Files:**
- Create: `supabase/migrations/0031_shelf.sql`, `lib/store/memory-shelf.ts`, `lib/store/supabase/shelf.ts`
- Modify: `lib/migrations.ts` (add `'0031_shelf'`), `lib/store/index.ts` (interface),
  `lib/store/memory-money.ts` (`MemoryMoney extends MemoryShelf`), `lib/store/memory.ts` (reset),
  `lib/store/supabase/index.ts` (bind `shelf`), `tests/support/store-contract.ts`
- Test: `tests/unit/store-contract.test.ts` (runs the contract on memory); CI runs it on Postgres

**Interfaces:**
- Produces, on `Store`:

```ts
listShelfThings(): Promise<Thing[]>;            // the owner's rows only
saveShelfThings(t: Thing[]): Promise<void>;     // upsert by id, all together
shelfMoves(sinceIso: string): Promise<Move[]>;  // oldest first
addShelfMoves(m: Move[]): Promise<void>;        // a key already saved is left as it is
listTubs(sinceIso: string): Promise<Tub[]>;     // tubs not gone, and gone since then; oldest first
saveTubs(t: Tub[]): Promise<void>;              // upsert by id
shelfMarks(): Promise<Marks>;
setShelfMark(key: string, value: string): Promise<void>;
removeShelfMove(key: string): Promise<void>; // and every `${key}:…` move of the same change; nothing there is not an error
markShelfSent(day: string, kind: string): Promise<boolean>; // true only for the first (release 2 uses it)
```

- Before the migration: lists empty, marks `{}`, writes refuse with 503 and the message
  `'The store needs database update 0031_shelf. Run it in Supabase first.'`, `markShelfSent` false.

**Tables** (each `enable row level security`, `revoke all … from anon, authenticated`, then
`insert into public.schema_migrations (name) values ('0031_shelf') on conflict (name) do nothing;`,
safe to run twice, header comment like 0027's):
- `shelf_things` (id text pk `^[a-z0-9-]{2,32}$`, shelf text check in the eight ids, name 1–30,
  pic text, unit in ('pc','g','ml'), step int 1–100000, pos int 0–999, hidden bool default false,
  updated_at timestamptz default now())
- `shelf_moves` (key text pk `^[A-Za-z0-9_:-]{8,100}$` (a change's key, or `<key>:<thing>` for one
  of several moves), thing text not null, kind in ('count','bought','made','threw'),
  qty bigint 0–1000000, paid int null 0–1000000, why text null in ('spoiled','broken','spilled'),
  by text null ≤ 24, at timestamptz default now()); index on (at)
- `shelf_tubs` (id text pk same key pattern, thing text, day date, qty bigint 0–1000000,
  pos int 0–999, gone timestamptz null, by text null, at timestamptz default now()); index on (gone)
- `shelf_marks` (key text pk ≤ 40, value text ≤ 40, at timestamptz default now())
- `shelf_sent` (day date, kind text ≤ 24, at timestamptz default now(), primary key (day, kind))

- [ ] **Step 1: Write the failing contract test** in `tests/support/store-contract.ts`:
  `it('keeps the store: things, moves once per key, tubs, marks')` — save a thing, rename it (one row);
  add two moves, add the first again (still two); moves on a hidden thing are still listed; a tub
  saved, then saved with `gone` (listed with `listTubs` since before, not since after); a mark set
  twice keeps the last value; `removeShelfMove` takes a change's moves away (both `k` and `k:a`); `markShelfSent` true then false.
- [ ] **Step 2: Run** `npx vitest run tests/unit/store-contract.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the memory store (`MemoryShelf extends MemoryClosing`, with
  `resetShelf()` called where the others reset), the Supabase file (`missing()` from `./shared` for
  the before-migration answers, upserts with `ignoreDuplicates: true` for moves), the SQL, and the
  migrations list.
- [ ] **Step 4: Run** the contract and `npm run check`. Expected: pass.
- [ ] **Step 5: Commit** `git commit -m "Store the shelf: things, moves, tubs and marks (migration 0031)"`.

### Task 3: The route `/api/admin/shelf`

**Files:**
- Create: `app/api/admin/shelf/route.ts`, `lib/shelf-load.ts` (`shelfView(store, now)`)
- Modify: `lib/client/admin.ts` (`shelf`, `shelfChange`, the `ShelfChange` type), `lib/notscreens.ts`
  (add `'lib/shelf.ts'`, `'lib/shelf-words.ts'`, `'lib/shelf-load.ts'`: only the owner app's route
  reads them), `tests/e2e/api.spec.ts`
- Test: `tests/e2e/api.spec.ts`

**Interfaces:**
- `shelfView(store: Store, now?: number): Promise<StoreView>` reads things, moves since 120 days,
  tubs since 1 day, marks, `appliedMigrations()`; `ready` = memory store or `'0031_shelf'` applied.
- GET → `StoreView`. POST bodies (each answers with the new `StoreView`; every one but `thing`,
  `hide` and `order` needs `key`; `by` optional, cleaned with `cleanBy` from `lib/closing.ts`):

```ts
type ShelfChange =
  | { key: string; by?: string; count: { thing: string; qty: number }[] }      // a deck or a dial fix; 1–80 entries; each move keyed `${key}:${thing}`
  | { key: string; by?: string; bought: { thing: string; qty: number; paid?: number | null } }
  | { key: string; by?: string; threw: { thing: string; qty: number; why: 'spoiled' | 'broken' | 'spilled' } }
  | { key: string; by?: string; made: { thing: string; day: string; qty: number } } // a tub with id = key, and a 'made' move (key `${key}:made`)
  | { key: string; by?: string; tub: { id: string; qty: number } }               // fix one tub; writes a count of the kind's new total
  | { key: string; by?: string; empty: string }                                  // tub id: gone now; writes a count of the kind's new total
  | { key: string; by?: string; refill: { id: string; qty: number } }            // empty that tub and make a new one today (id = key)
  | { key: string; by?: string; night: { tub: string; qty: number | null }[] }   // null = Empty; a count per kind
  | { key: string; done: ShelfId }
  | { unmove: string }                                                          // remove a wrong entry (its key); 400 when unknown                                               // a shelf's setup deck finished
  | { thing: { id?: string; shelf: ShelfId; name: string; pic: string; unit: Unit; step?: number } }
  | { hide: string; on?: boolean }
  | { order: { shelf: ShelfId; ids: string[] }[] };
```

- Refusals (400 with `{ error }`): unknown thing, a thing on the wrong area (a tub for a store thing,
  `bought` for a fridge kind, `made` for a store thing), qty not a whole number in 0–1,000,000, paid
  outside 0–1,000,000, an unknown `why`, a `day` not `YYYY-MM-DD` or more than 30 days before tonight
  or after it, a bad key, more than 60 tubs, more than 80 own things, nothing to do. 503 before the
  migration for every write. 401 without the PIN.

- [ ] **Step 1: Write the failing tests** in `tests/e2e/api.spec.ts`, `test.describe('shelf')`:
  no PIN → 401; `count` with qty −1 → 400; `threw` with why `'lost'` → 400; `thing` with a 31-letter
  name → 400; the same `bought` key twice → on hand rises once; `made` for `bowls` → 400; `night` for
  an unknown tub → 400.
- [ ] **Step 2: Run** `rm -rf .next && PW_CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npm run e2e -- --trace off --project=admin -g shelf`.
  Expected: FAIL (404).
- [ ] **Step 3: Implement** the route (pattern of `app/api/admin/closing/route.ts`), `shelfView`, and
  the client calls (pattern of `admin.closing` / `admin.closingChange`).
- [ ] **Step 4: Run** the same. Expected: pass. Then `npm run check`.
- [ ] **Step 5: Commit** `git commit -m "Add the store's route: read the shelves and save one change"`.

### Task 4: Drawings, Benne and the dial

**Files:**
- Create: `app/admin/screens/StoreArt.tsx` (every drawing from the mockup's `draw.js` and `DEFS`, as
  JSX: `<Art pic n max label tape />`; `<Benne mood />`; `<TubArt kind day fill />`),
  `app/admin/screens/StoreDial.tsx` (`<Dial value step max unit onChange onSettle />`),
  `app/admin/store.css` (root class `.st`, imported in `app/admin/page.tsx`)
- Test: `tests/unit/shelf-dial.test.ts` (the dial's pure parts, exported from `StoreDial.tsx` as
  `snapTo(value, step)`, `project(v)`, `rubber(over, size)`)

**Interfaces:**
- `Dial` props: `value: number; step: number; max: number; unit: Unit; onChange(v: number): void` (live,
  while dragging, for the picture) and `onSettle(v: number): void` (once it stops). Ruler 16 px a mark,
  1:1 while the finger is down (pointer events with capture, `touch-action: none` on the dial only),
  release projects `v * 1000 * 0.12` px then a critically damped spring to the nearest mark, rubber
  band past 0 and `max`, `navigator.vibrate?.(4)` per mark, Arrow Up and Down move one mark, role
  `slider` with `aria-valuenow` / `aria-valuetext` (`qtyWords`). Reduced motion: stop where let go.
- Labels drawn into the art come from the thing's name as JSX text (never `innerHTML`).

- [ ] **Step 1: Write the failing test**: `snapTo(437, 10) === 440`, `snapTo(-3, 10) === 0`,
  `project(0) === 0`, `project(2) === 240`, `rubber(100, 400)` between 0 and 100.
- [ ] **Step 2: Run** `npx vitest run tests/unit/shelf-dial.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** the three files, porting shapes, colours and motion from
  `prototype/store.html` (search for `function makeDial`, the drawing functions and the `:root`
  variables).
- [ ] **Step 4: Run** the test and `npm run check`. Expected: pass.
- [ ] **Step 5: Commit** `git commit -m "Draw the store's things and Benne, and add the dial"`.

### Task 5: The Store page, shelves, sheets and setup

**Files:**
- Create: `app/admin/screens/Store.tsx` (page state, load and save, tabs Store | Fridge sliding
  sideways, Benne and the bubble, the foot), `StoreShelf.tsx` (a shelf: sideways scroller, plank, tiles,
  the setup looks next / later / done, `Fill this shelf ›`, hold to move), `StoreSheets.tsx` (a thing's
  card, Bought, Threw some away, Add or edit a thing), `StoreDeck.tsx` (the card deck: setup, weekly
  count, night check), `StoreLists.tsx` (To buy and To make, rows that swipe right to open Bought or
  Made, Send list on WhatsApp), `StoreFridge.tsx` (the fridge page, tubs, Made, a tub's card with
  Empty and Refill)
- Modify: `app/admin/Admin.tsx` (tab `'store'`, `under` includes it, `/admin?open=store`),
  `app/admin/screens/shared.tsx` (`Tab` gets `'store'`), `app/admin/screens/Today.tsx` (a Store row
  above Closing: a small Benne, "Store", and the words from `todayWords(view)` in `lib/shelf.ts`:
  setup → `Fill the store`; a thing with daysLeft ≤ 2 → `Bowls run out Tuesday`; else `All good`)
- Test: `tests/e2e/shelf.spec.ts` (new Playwright project `shelf`, port 3112, its own server like
  `closing`), and the `admin` suite's existing tests must still pass

**What each piece does** is the spec's "The page", "The fridge", "First-time setup" and the mockup.
Exact copy to keep: `Fill this shelf ›`, `Counted`, `We don't keep this`, `Anything else?`,
`Add a thing`, `Add a tub`, `How many came`, `Paid, if you know`, `Looks right`, `Skip`,
`Changed from …`, `Put in the fridge`, `Empty`, `Refill`, `Right`, `To buy`, `Weekly count`,
`To make`, `Night check`, `Remove from the store`, `Undo`, `Not saved: no internet.`

Behaviour that is not obvious from the mockup:
- Each save shows at once and is put back if it fails (keep the last good `StoreView`; reads that
  began before the latest change are dropped, as in `Closing.tsx`). Poll the view every 30 s while
  the page is open (`usePoll`).
- Each change gets a fresh key (`crypto.randomUUID()` without dashes, 32 characters); a retry of the
  same change reuses its key.
- `ready: false` → the page shows Benne saying "The store needs an update first." and nothing saves.
- Hold to move: 420 ms hold lifts the tile; letting go without moving opens the edit sheet; dragging
  moves it within or across shelves of the same area and saves `{ order }`. A hold never fires a tap.
- Refill: opens Made with the tub's kind, today, and the tub's qty; saving sends `refill`.
- The deck in setup sends one `count` with every card's figure at the end, then `done`; a card swiped
  left (`We don't keep this`) sends `hide` first. The fridge's setup cards send `made` per tub with the
  day picked, then `done`.

- [ ] **Step 1: Write the failing e2e tests** in `tests/e2e/shelf.spec.ts` (phone 390×844 with
  `hasTouch`; serial; refuse to run unless `/api/health` says memory):
  - Today shows the Store row `Fill the store`; tapping it opens the page with Benne's
    "Let's fill the store.";
  - setup Packaging: tap `Fill this shelf ›`, drag the first card's dial up by touch, swipe right
    through the cards, swipe one left (`We don't keep this`), add a thing from `Anything else?` →
    the shelf shows `Counted` and the GET view has the counts;
  - hold a thing: the edit sheet opens; rename to `Paper bowls` → the shelf shows it after a reload;
  - Bought: open a thing, `Bought more`, change `How many came` → on hand rises by that amount;
  - the card lists that entry with today's date; swipe it left → gone, `Undo` → back;
  - a pull-down closes a sheet;
  - fridge: tab `Fridge`, `Fill this shelf ›`, `Add a tub` with Saturday picked and 8 kg → the tub
    shows `SAT` and `8 KG`; tap it → `Empty` removes it; `Refill` makes a new tub `made today`;
  - night check: two tubs, fix one, swipe the other left (Empty) → both saved.
- [ ] **Step 2: Run** `rm -rf .next && PW_CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npm run e2e -- --trace off --project=shelf`.
  Expected: FAIL.
- [ ] **Step 3: Implement** the six components and the three changes.
- [ ] **Step 4: Run** the shelf project, then the `admin` and `closing` projects. Expected: pass.
  `npm run check`.
- [ ] **Step 5: Commit** in two or three commits by piece, e.g.
  `"Add the Store page: shelves, a thing's card, Bought and Threw some away"`,
  `"Add setup, the weekly count and the to-buy list"`, `"Add the fridge page: tubs, Made, Empty, Refill, the night check"`.

### Task 6: Failure cases, docs and the side-by-side check

**Files:**
- Modify: `tests/e2e/resilience.spec.ts`, `docs/README.md`, `docs/state.md`, `CLAUDE.md` (Layout line
  for `lib/shelf.ts` and the Store screens)
- Create: `docs/store.md` (how the store works for whoever maintains it: the maths in short, the
  tables, where each piece lives; the spec stays the design record)

- [ ] **Step 1: Write the failing test** in `tests/e2e/resilience.spec.ts`: with the network to
  `/api/admin/shelf` aborted, a dial change on a thing's card shows `Not saved: no internet.` and the
  figure goes back.
- [ ] **Step 2: Run** the robustness project. Expected: FAIL, then fix in `Store.tsx` if needed, PASS.
- [ ] **Step 3: Write** the docs.
- [ ] **Step 4: Full checks**: `npm run check`, then the whole e2e suite
  (`rm -rf .next && PW_CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npm run e2e -- --trace off`).
  Do not commit while it runs.
- [ ] **Step 5: Side by side**: screenshot the Store and Fridge pages (setup, filled, a sheet, the
  deck) next to the mockup at 390×844 with the same data, and Today from `main` and from the branch
  (the Store row is the only difference). List every difference for the owner.
- [ ] **Step 6: Commit** `git commit -m "Document the store and test a save without internet"`.

## After the plan

- A fresh independent audit of the branch (CLAUDE.md's list: every core flow gets a verdict; this
  release reloads the shop's screens once).
- Paste the migration SQL to the owner in the chat; it must be run before the release is used.
- Preview on the owner's phone; the owner's word; release before noon IST or after closing.
- Release 2 (reminders) gets its own plan.
