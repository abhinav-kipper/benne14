# Money tab: adding costs fast, and counting food when it is used

Design, 2026-12-05. Built on 2026-12-05; how it works now is `docs/money.md`. Approved mockups are described in "Screens"; the pictures were shown to the owner in the session that wrote this.

## Why

Two problems the owner's family hit in the first week of entering costs (seen in the live `spends` rows on 2026-12-04):

1. **Entering is slow.** A bill of 11 things bought on 13 November went in as 11 separate purchases, one a minute, each back-dated by hand. The day buttons sit at the bottom of the first item's screen, below the fold. The price box starts empty. Two items were created twice ("Besan" / "Besann", two washbasin tissues) because fixing a unit meant making a new item. Daily things (dad's "Quick ration" every night, vegetables, Blinkit) are one amount with no quantity, and still take the full item flow.
2. **A month's figure is wrong.** The tab subtracts what was *bought* in the period. About ₹43,600 of rice, dal, oil and ghee was bought in November for a shop that opened on the 28th, and is being cooked in December. The owner's brother worked around it with an item called "Approx food cost left last month" (₹9,000 on 1 December), which counts that money twice.

## Goals

- A nightly single amount takes: open, type the rupees, save.
- A bill with many lines is entered on one screen and saved as one bill.
- The day is the first thing on the sheet, with a real calendar.
- Everything that can be known from last time is filled in.
- The Money tab shows food **used** in a period, worked out by the app with no extra input, and corrected by a rough count when the owner gives one.
- A first-time user understands each screen from its words alone.

## Not in this work

- Reading a bill from a photo or PDF (stage two; it will fill the same bill slip).
- Vendors. The owner said they do not care who it was bought from.
- Counting stock item by item (kg of rice left). One rupee figure only.
- Spreading packaging, cleaning and other kinds over time. They count on the day bought, as now.
- Changing monthly costs. Two questions about them are listed at the end for the owner's brother.

## What would make it a failure

- A pre-filled figure saved without anyone looking at it.
- A saved bill, or a month's "kept", changing in a way the owner cannot trace on screen.
- More taps than today for any case.

## Approaches considered

Entering:
- **A. Keep the three steps, move the day up and pre-fill the price.** Small, but a bill is still one screen per item. Rejected: does not fix the 11-purchases case.
- **B. One sheet: day, quick amounts, and a bill slip edited in place.** Chosen.
- **C. Photo first.** Deferred by the owner: typing must be fast on its own, and a photo needs this same slip to land in.

Counting food:
- **A. Owner enters stock left at each month end.** Standard, exact, but nothing works until someone does it.
- **B. The app spreads each stock purchase over the days it lasts.** No input, but a guess.
- **C. Both: B by default, A overrides it for the day it is given.** Chosen; the owner asked for exactly this.

## Screens

All in the owner app (`app/admin`), using the existing sheet and `i-`/`mn-` pieces. English only. One yellow Save button per sheet, at the bottom.

### 1. The add sheet as it opens

Title: **What did you buy?** (no line above it).

- **Day**, first on the sheet: three segments, `Today / Sat 5 Dec`, `Yesterday / Fri 4 Dec`, `Another day / open the calendar`. Opened from "Nothing added for Friday", it starts on that day.
- **Another day** opens a month calendar inside the sheet (our own small component; no dependency). Days up to today and back `MAX_DAYS_BACK`. A black dot under a day with something added; a red ring under a day the shop had orders and nothing was added and it is not marked "nothing bought". Key under the grid: "Something added" / "Shop was open, nothing added". Picking a day closes the calendar and the third segment reads that day, "tap to change".
- **Bought most days**: up to three rows, chosen by the app: items with no unit that were bought on 3 or more of the last 7 days that had any purchase. Each row: name, "Last: ₹690 on Fri 4 Dec · Papa · Cash", and an empty rupee box. Typing an amount makes the bottom button read "Save Quick ration · ₹720". The amount box is deliberately not pre-filled: it differs every night.
- **Anything else**: a box "Type a name, or pick below", then tiles, most bought first. A line above the tiles: "Figures are from last time." A tile reads "Ghee / 3 kg · ₹2,363", or just the amount for an item with no unit.
- **A big bill**: one dashed row "Repeat the bill of 13 Nov / 8 items, ₹18,240. Opens filled in; change what is different." Shown for the latest saved bill with 4 or more lines.
- Bottom button until something is entered: "Nothing added yet" (disabled).

### 2. The bill slip

Tapping a tile, or "Repeat the bill", turns the middle of the sheet into a paper slip (the existing `mn-tripslip` look). The day stays on top.

- One row per item: name, a quantity box with its unit, a rupee box. Under the name, the unit price as typed ("₹145 a kg"), and how it compares with last time when it differs by ₹1 or more, as `Per` does today.
- A row arrives with last time's quantity, unit and amount in grey, and "From last time. Tap to change." under the name. Touching either box, or tapping the row, makes it black (confirmed).
- An item with no unit is one row with only a rupee box and "just the amount".
- Tapping a unit switches kg/g or litre/ml as `HowMuch` does. Tapping the name opens the existing change-item form (rename, kind, unit, take off the list), so a wrong unit is fixed on the item instead of by making another.
- A cross on each row removes it. Running total at the foot of the slip.
- Below the slip: "Add the next item" (same search box and tiles, minus what is already on the slip).
- One line above the button: "Paid by UPI · Aditya bought it" and "Change", which opens the existing paid-with and buyer chips. Defaults: for a single item, what was used the last time that item was bought; for a bill, what this phone used last.
- Button: "Save bill · ₹19,730". If any row is still grey, saving asks once: "3 rows still have last time's figures. Save them as they are?" with "Save" and "Let me check".
- Saved as one trip (the existing trip key, idempotent retry and `replaces` rules stay exactly as they are). Up to `MAX_LINES` rows.

### 3. Something new, in one go

Typing a name nobody has used shows one row: "New: Curd / Food · just the amount" with a rupee box, and under it "Curd is new. It is added to your list when you save." Saving creates the item (kind food, no unit) and the purchase. Similar existing names appear under "Did you mean" (case-insensitive; same letters after dropping doubled letters and spaces, or one starts with the other), so "Besann" offers Besan.

### 4. After saving

The sheet closes. The Money tab's message reads as today ("Saved: Quick ration ₹720 for Sat 5 Dec") with one more button, "Add more", which reopens the sheet on the same day.

### 5. The Money tab

- The row "Food & gas" becomes **Food & gas used**, with "Counted as it is used up. Tap to see how." under it. Tapping opens a small slip:
  - In the store on 1 Dec … ₹34,000
  - Bought 1 to 5 Dec … + ₹5,153
  - In the store now … − ₹27,100
  - Used … ₹12,053
  - and one line: "The store figures are the app's estimate." or "…are your count of 30 Nov and the app's estimate since."
- A new row under the card: **Food in the store now** / "About ₹27,100. The app worked this out. Tap if you have counted." It opens screen 6.
- "Kept", the ₹100 split and "needed a day" all use food used.
- "Biggest spends" is renamed **Biggest purchases** (it stays a list of what was bought).
- A saved bill is one row in "What was bought", as a trip is today; the label "Shopping trip · 8 items" becomes "Bill · 8 items".
- The yellow add button no longer covers the last row: the page gets bottom space equal to the button.
- Once, the first time the tab is opened after this release, a card at the top: "**Food now counts when it is used.** Rice bought in November and cooked in December counts in December. Figures for past months have changed because of this." with "OK". Dismissal is remembered on the phone.

### 6. Food left in the store (optional)

Title: **Food left in the store**. Line above: "Only if you want to".

- "About how much food was in the store on the night of Mon 30 Nov?" and a large rupee box holding the app's estimate (or the saved count), selected when tapped so typing replaces it. The button reads "Save ₹34,000".
- "₹34,000 is the app's estimate, from what was bought and how fast each thing runs out. Change it if you know better. A rough figure is fine."
- A slip showing the effect, as the server works it out for the figure typed (a dry run of the count, nothing saved): Bought in November ₹43,600 / Still in the store on 30 Nov − ₹34,000 / Food used in November ₹9,600. "This ₹34,000 is counted in December, as it gets used."
- The day defaults to the last day of last month during the first 7 days of a month, otherwise to today; it can be changed with the same calendar.
- Saving stores the count. A saved count can be changed or removed from the same sheet.
- On days 1 to 7 of a month, if no count exists for the last day of the previous month, the Money tab shows one quiet line (same style as "Nothing added for Friday"): "Know roughly what food was left on 30 Nov? The app guessed ₹34,000." with "Count" and "Leave it". "Leave it" is remembered for that month end.

## How food used is worked out

Pure functions in `lib/stock.ts`, called by `summarize` in `lib/money.ts`; whole rupees, integer maths, unit-tested. `summarize` gets what it needs as arguments.

**Stock lines** are purchases of kind food or gas that have a quantity. Everything else is used on the day it is bought.

**Opening day** is the first day with an order that counts (`counts()`); nothing is used before it. A stock line dated earlier is treated as bought on opening day.

**A lot** is all stock lines of one item on one (adjusted) day. A lot is used evenly over its span:
- from its day to the day before the next lot of the same item;
- for an item's newest lot: the same number of days as the lot before it took; if there is none, 30 days;
- a span is at least 1 day.

`estimate(d)` is the rupees of every lot not yet used at the end of day `d`.

**A count** is `{ day, amount }` entered by the owner: the store's food at the end of that day. It may not be more than the stock at the count before it (or 0) plus the stock bought since, on the days as moved to opening day: the sheet says "That is more than everything bought since the last count. Check the figure."

A count corrects the time before it as well as after, so that food used is never negative in any period, short or long. Counts are applied oldest first. For a count `C` on day `c`, with `a` the day of the count before it (or the beginning):

- The lots that exist at `c` are those bought by `c`. For each, `v` is what it was worth at the end of day `a` (its full amount if bought after `a`), and `r` what the app has it at on `c`. `E` and `V` are the sums of `r` and `v`.
- If `C` is at most `E`, each lot is left with `r × C ÷ E`.
- If `C` is more than `E`, each lot is left with `r + (v − r) × (C − E) ÷ (V − E)`: the extra goes back to lots in proportion to what the app thought had been used, so a lot the app had finished can have some left.
- Shares are whole rupees that add up exactly to `C` (largest remainder).
- Between `a` (or the day it was bought, if later) and `c`, each lot now goes down evenly from `v` to its new figure. After `c` it goes down evenly to 0 over what is left of its span, or over its whole span again if that had ended.

Lots bought after `c` are unaffected. A later count is applied to the figures as the earlier ones left them.

With no orders at all there is no opening day and nothing is moved. Food and gas with no quantity bought before opening day is also counted on opening day.

**Past figures can move** (decided here, see the question to the owner at the end): a lot's span is a guess until the item is bought again, and a back-dated purchase reshapes earlier lots, so a month with no count at both ends can shift by a small amount later. A month with a count at each end is fixed. The slip on screen 5 always shows the three figures that make up "used", so a change can be traced.

**Used in a period** `from..to` = `stock(from − 1)` + stock purchases in the period − `stock(to)`, plus the non-stock food and gas bought in the period. Periods that touch each other add up exactly, because each one's closing stock is the next one's opening stock.

## Storage and API

- New table `stock_counts (day date primary key, amount int 0..10000000, updated_at)`, RLS on, no access for anon/authenticated, like the other money tables. Migration `0026_stock_counts.sql`, listed in `lib/migrations.ts`, recording itself in `schema_migrations`. (The parked inbox on commit `f2cb83c` also calls itself 0026; it takes the next number when it resumes.) Until the migration is run, the tab works as now with estimates only and the count sheet says a database update is needed.
- Store interface: `stockCounts()`, `saveStockCount(day, amount)`, `removeStockCount(day)` in memory and Supabase stores, covered by `tests/support/store-contract.ts`.
- `POST /api/admin/money` gains `{ count: { day, amount } }` and `{ uncount: day }` (owner PIN, as the route already requires). `GET` returns the counts and the summary with food used (`out.food`), `bought.food`, and `stock` (start, end, and whether each is a count); with `countDay` and `countAmount` it is a dry run of a count not saved. The calendar's days with purchases and with orders come from `GET /api/admin/money/days`.
- No change to `spends`, trips, items, or the trip save contract.

## Release

`lib/money.ts` and `lib/store/*` are shop code (`isShopCode`), so this release reloads the kiosk, kitchen and TV: before noon IST or after closing. The migration is run first; nothing breaks if the code arrives before it.

## Tests

Unit: lots and spans (next purchase, newest lot, single lot, pre-opening), counts (scaling, zero estimate, removal), periods adding up across a month boundary, the "bought most days" rule, the similar-name rule. Playwright (admin project): nightly amount in three actions; a five-line bill saved as one trip with a back-dated day picked from the calendar; repeat a bill and change one row; the grey-rows question; a new item in one go; the count sheet changing "Kept". Bad input for `count` in `tests/e2e/api.spec.ts`; a failed save in `tests/e2e/resilience.spec.ts`.

## What happens to the present sheet

The new sheet replaces the three steps of `MoneyAdd.tsx` (pick, item, review). Correcting a saved purchase opens the slip with its rows filled in and black, and "Save the correction". "Rename or remove items" stays as a link at the bottom of the sheet and opens the present arrange mode, with "Taken off the list" and "Put back" unchanged. The full new-item form (name, kind, how it is counted) is what opens when a name on the slip is tapped; a new item typed into the box starts as food with just an amount, and so is not stock until it is given a unit.

## Left to the builder

Component split (keep files under about 400 lines, as `MoneyAdd.tsx` is already at the limit), CSS, calendar markup, exact rounding helper names, how the client creates a new item and its purchase (two calls as today is fine).

## Answers from the owner (2026-12-05)

- A finished month's estimate may move until a count pins it. In return the app must say how it estimates: the slip on screen 5 carries a "How the app estimates" paragraph, and `docs/money.md` holds the rules.
- The ₹9,000 entered on 1 December was the brother's own estimate, made in the store, of the food left for December. It becomes the count for 30 November, and the purchase row "Approx food cost left last month" is then removed. That is a change to live data: done by hand at release, only after the owner says go.
- Gas stays a monthly cost for now. Nothing changes for the "Gas cylinder" item.
- Easebuzz's 1% is left for later.
