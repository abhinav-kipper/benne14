# Money tab

What the owner app's Money tab counts, how a cost goes in, and how the app works out the food used.
The screens and the reasons behind them are in the design,
`superpowers/specs/2026-12-05-money-add-and-food-used-design.md`. Code: `lib/money.ts` (the tab's
figures), `lib/stock.ts` (food used), `lib/money-add.ts` (what the add sheet suggests),
`app/admin/screens/Money*.tsx`, `app/api/admin/money`.

## What it counts

For the days picked (a day, a week, a month): **takings** (what customers paid less GST, by `counts()`
in `lib/orders.ts`), less **food & gas used**, less the **monthly costs** for those days (rent, staff,
bills, each month's share by its days, at today's amounts), less **other purchases** (packaging,
cleaning, repairs, other) on the day they were bought. What is left is **Kept**. The ₹100 split and
"needed a day" use the same figures. "What was bought" and "Biggest purchases" are purchases as
bought, not as used.

## Adding a cost

One sheet, "What did you buy?". The day comes first (today, yesterday, or a calendar). An everyday
amount (vegetables, the nightly ration) is typed into its row under "Bought most days" and saved. A
bill is a paper slip: tap a tile or "Repeat the bill of …", and each row arrives with last time's
quantity and price in grey until it is touched; Save asks once about rows still grey. A name nobody
has used becomes a new item (food, just an amount) as the bill is saved. One bill is one purchase,
saved with the same key and retry rules as before. Monthly costs are entered under "Every month".

## Food used: the app's estimate

- **Stock** is food or gas bought with a quantity (kg, litre, pieces). Anything bought as just an
  amount, and every other kind, counts on the day it was bought.
- **Opening day** is the shop's first day with an order that counts. Stock bought before it is taken
  as bought on opening day (nothing was cooked before), and so is food or gas bought as just an
  amount.
- Purchases of one item on one day are one **lot**. A lot is used evenly, a little each day, from the
  day it was bought until the day before the same item is bought again. The newest lot of an item is
  expected to last as long as the one before it; the first ever lasts 30 days.
- **In the store** on a night is what is left of every lot. **Food used** in a period is: in the store
  the night before it starts, plus stock bought in it, less in the store on its last night, plus food
  and gas bought as just an amount in it. Periods next to each other add up exactly.

**Example** (worked out by `lib/stock.ts`). The shop opened on 28 Nov. Urad dal for ₹3,000 was bought
on 13 Nov, and again for ₹3,300 on 8 Dec. Vegetables for ₹250 (just an amount) on 2 Dec.

- The ₹3,000 counts as bought on 28 Nov and lasts until 7 Dec: 10 days, ₹300 a day. The ₹3,300 of
  8 Dec is the newest, so it also gets 10 days (₹330 a day).
- November: in the store on 1 Nov ₹0, bought ₹3,000, in the store on 30 Nov ₹2,100. Used ₹900.
- 1 to 5 Dec: in the store ₹2,100, bought ₹250, in the store on 5 Dec ₹600. Used ₹1,750.

## A count

The owner may say roughly what the food in the store was worth at the end of a night (Money tab →
"Food in the store now", or the quiet question in a month's first 7 days about the last night of the
month before). The box starts with the app's estimate; Save reads "Save ₹X". A count:

- replaces the estimate for that night;
- reshapes the days back to the count before it (or to when each lot was bought): each lot goes down
  evenly from what it had then to its share of the count, so food used is never negative in any
  period, short or long. A count below the estimate is shared over the lots in proportion to what
  each had left; above it, the extra goes back to the lots the app thought most used;
- after it, each lot goes on down evenly to nothing over what was left of its span;
- cannot be more than the count before it (or ₹0) plus the stock bought since. The sheet says "That
  is more than everything bought since the last count. Check the figure."

In the example, a count of ₹1,500 on 30 Nov (the most it could be is ₹3,000) makes the dal go from
₹3,000 to ₹1,500 over 28 to 30 Nov, so November used ₹1,500; then ₹1,500 over the 7 days to 7 Dec,
so 1 to 5 Dec used ₹1,321 (₹1,500 + ₹250 − ₹429).

The slip under the box is a dry run: the sheet asks the server for the tab's figures with that count
(`GET /api/admin/money?countDay&countAmount`, the same code as the tab, nothing written). A count can
be changed or removed from the same sheet. Counts are kept in `stock_counts`, migration
`0026_stock_counts.sql`; before it is run the tab shows estimates only and the sheet says a database
update is needed.

## Past months can move

A lot's span is a guess until its item is bought again, and a purchase added late for an earlier day
reshapes the lots around it. So a finished month's "Food & gas used" and "Kept" can change a little
later, until there is a count at each end of it (owner's decision, 2026-12-05). The tab's "Food & gas
used" row opens the three figures it is made of and says which are counts, so a change can be traced.

## Limits and known gaps

- One rupee figure for the whole store; nothing is counted item by item.
- Gas stays a monthly cost under "Every month" for now (owner, 2026-12-05). A "Gas cylinder" bought on
  the add sheet with a quantity would be spread like food.
- Food bought as just an amount (vegetables, the nightly ration, a new name typed in) counts on the day
  it was bought, even if it lasts a few days. A new item is stock only once it is given a unit.
- A saved count that later becomes more than all there was (a purchase removed) is taken as all there
  was.
- The tab works the figures out from every purchase ever, each time it loads.
- The ₹9,000 purchase "Approx food cost left last month" (1 Dec) is to become the count for 30 Nov and
  then be removed: by hand at release, on the owner's word.
