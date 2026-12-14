# Store: shelves, counts and reminders (design)

Owner's ask, 2026-12-13: bowls ran out in the middle of service (the chef found out while serving, and
someone ordered from Blinkit), and the wrong batch of batter or chutney sometimes gets thrown out.
They want a warning the night before, input that is "super duper easy", and a small, pretty world
of the store that dad and brother want to open. Approved mockup:
https://claude.ai/artifact/7JQ6JwDX1cxA1CKmMUfidk (version `1797199274-8e2a`).

Owner's word after this was written (2026-12-13): the fridge holds batter, coconut chutney, tomato
chutney, sambar, filter coffee powder and masala tea powder; podi goes on the store's Kitchen shelf;
the app never marks a tub "throw away" or "last day", and a tub is emptied or refilled by hand
(**Empty** and **Refill** on its card). Where this document says otherwise, the build plan
(`docs/superpowers/plans/2026-12-13-store-shelf.md`) follows the owner's word.

## What it is

A **Store** page in the owner app, with a **Fridge** page beside it. It shows every thing the shop keeps as a drawing on a wooden
shelf, each with one clear number: days left, or the count while the app is still learning. Benne,
a butter character, says in one line what needs doing. Dad and brother use it. Workers do not have
the app.

Three jobs, in the order the owner ranked them:

1. **First-time setup**: count what is on the shelves once.
2. **Weekly count**: every Sunday at closing, a deck of cards, each already showing the app's
   figure. Swipe right if it's right, drag to fix it.
3. **Warnings**: a notification the night before something runs out, and a to-buy list.

Plus two small actions that keep the numbers honest between counts: **Bought** and **Threw some
away**.

The **Fridge** does the same three jobs for what the kitchen makes (batter, chutney, sambar, podi):
setup, a nightly check instead of a weekly count, and a to-make list instead of a to-buy list. It
works like the store; only the look is different (see "The fridge" below).

## What is not in it (decided)

- **Money stays separate** (owner, 2026-12-13). Nobody enters purchases in Money now. The store
  never writes to Money and never reads it. "Paid" on a purchase is optional and stays in the store.
  We can connect the two later, when Money is in use.
- **Camera and voice input** (a bill photo or voice note filling things in) is saved for later.
- Working out "how much batter to make tonight" **from sales** is phase 2. Until then the fridge
  learns it from the nightly checks, the way the store learns from counts.
- **Packaging from sales** (bowls used per dish sold) is phase 3. It needs the owner's numbers per
  dish. Until then, the weekly counts teach the app how fast each thing goes.
- Cold drinks: they stay in PR 102's design (parked). They can become a shelf later.

## The page

### Shelves

Five shelves, top to bottom: **Packaging** (bowls, water cups, paper plates, 50 ml tubs), **Cutlery
and bags** (spoons, carry bags, forks, tissues), **Kitchen** (ghee, oil), **Dry store** (urad dal, chana dal, rice, arhar dal, besan) and **Spices** (red chilli, rai,
imli, jeera, methi). These are the starting things, taken from what the shop has bought in the
Money tab. Setup trims the list (swipe left: "We don't keep this") and adds to it.

- Each shelf scrolls sideways. The shelf runs to the screen's edge and a slice of the fourth thing
  shows, so it reads as "there is more". The plank slides with the things. Scroll snap, no fade.
- Things stay in the order the owner put them; the app never reorders a shelf. The heading only
  says something when it matters ("2 to buy").
- **Hold a thing** (about half a second) and it lifts. Let go there and its edit sheet opens:
  rename, change shelf or unit, or **Remove from the store** (with Undo). Drag it while lifted to
  move it along its shelf or onto another shelf.
- A thing's label is one number in Big Shoulders: **red** (2 days or less), **yellow** (5 days or
  less) or **white**. A thing with a red or yellow label also glows softly underneath.
- The last tile on every shelf is a dashed **+ Add a thing**.
- Benne sits above the shelves and says the most urgent thing ("Bowls run out on Tuesday. Buy 500
  today."). Tapping Benne shows the next tip.
- At the foot: **To buy** (with a count) and **Weekly count**.
- At the top, **Store | Fridge**. Tapping either slides to that page.

### A thing's card

Tapping a thing opens a sheet that you can pull down to close. Its parts:

- The name, then days left ("3 days left", "Runs out Tuesday at lunch").
- **The dial**: a big picture of the thing and a ruler beside it. Dragging up or down anywhere on
  the picture or the ruler changes the count. This is a correction ("there are really 310"), saved
  as a count.
- Two tiles: used a day, and to buy.
- **Bought more** and **Threw some away**.

### The dial (one piece, used everywhere)

- While the finger is down, the ruler moves 1:1 with it, at 16 px a mark, so it is slow and easy to
  stop. Each mark buzzes the phone a little, if the phone can.
- Letting go with a flick spins it on (spring, seeded by the flick's speed). Letting go slowly stops
  it where it is. It always settles on a mark. Past 0 or the top, it gives with a rubber band.
- Marks are 10 pieces for bowls, cups, plates, tubs, spoons, forks and bags; 100 for tissues; 1 kg
  or 1 L for rice, arhar and oil; 0.5 kg for ghee, chana, urad and besan; 0.1 kg for spices and
  podi. This follows `stepOf` in the mockup: by how much a full stock is.
- The picture fills up as the number grows (stacks get taller, sacks fuller).
- Arrow keys move it one mark. Under reduced motion there is no spin and no bounce.

### Bought

From a to-buy row (swipe right, or tap) or from the card's **Bought more**. A sheet: "The list said
500 for about ₹450. Save if that is what came." Two figures, **How many came** and **Paid, if you
know**, already filled in. The dial changes whichever one is picked. Price follows quantity at the
last price until it is changed by hand. A changed figure turns dark yellow. **Save** adds it to the
thing; closing the sheet without saving puts the row back.

### Threw some away

Pick one of spoiled, broken or spilled, then drag to how much. It is taken off the count.

### To buy

A sheet listing every thing that is red or yellow, or that is only a guess, with a suggested
amount and price ("amounts are a suggestion"). Swiping a row right opens **Bought**. **Send list on
WhatsApp** opens WhatsApp with the list as plain text, for whoever goes shopping. When everything
is bought, Benne cheers.

### Weekly count

A full-screen deck. Each card is one thing, already showing the app's figure on the dial. Swipe
**right** or tap **Looks right** to save it. Drag on the dial to fix the figure first: the card then
says "Changed from 12 kg". Swipe **left** or tap **Skip** to keep the app's figure. A progress bar
runs along the top, and at the end: "8 things in 52 seconds, 1 fixed. See you next Sunday."

Which things are on the deck: every thing whose count is older than 7 days, slowest-moving last.
Things counted by hand that week are left out. To start with that is every thing, about 20 cards,
about two minutes.

### Add a thing

A sheet: pick one of eight drawings (stack, cups, plates, tubs, bags, tin, sack, jar), give a name
(up to 30 letters), say how it is counted (pieces, kg, litres), then **Add to the shelf**. The
drawing gets the name's first word as its label. From a shelf, the card opens straight away to
count it. From a setup deck, its card goes in next.

## The fridge

A full page next to the store, with the same parts in a cold look: a steel and glass box, a cool
background, and its own Benne with a speech bubble ("Use the grey batter first. It was made on
Saturday. Make 9 kg tonight for Monday.").

- **Shelves**: Batter; Chutney and sambar; Podi and more. Each holds **tubs**, not things: one
  drawing per tub, with the day tape on it, its amount, and a word under it: **use first** (the
  oldest of its kind), **last day**, **throw away** (past the days it keeps), **made today** or
  "3 days old". The last tile is **+ Add a tub**.
- **Day tapes**: one colour a day (Mon red, Tue orange, Wed yellow, Thu green, Fri purple, Sat
  grey, Sun blue). Each kind keeps a set number of days (batter 3, chutney 2, sambar 2, podi 30,
  changeable per kind).
- **Tap a tub**: its card, with the dial for how much is left, **Used up** and **Threw it away**.
- **Hold a tub**: opens it in the **Made** sheet to change the day or the amount, or **Threw it
  away** (with Undo).
- **Made** sheet (from Add a tub, the to-make list or the Make tonight slip): pick the kind (or
  **+ New**: a name, kg or litres, how many days it keeps), pick the day (today by default, the
  seven tapes in a row), dial the amount, **Put in the fridge**. The toast says which tape to stick
  on: "Batter 9 kg in the fridge, blue tape".
- **Night check**, at closing: a deck of every tub, oldest first. Each card shows the tub's figure;
  drag to fix it, swipe right (**Right**) to save, swipe left (**Threw it away**) to take it out.
  At the end: "7 tubs checked, 1 thrown away".
- **To make**: like To buy. Each kind that will not last until tomorrow's closing, with an amount:
  enough for 2 days from what is used a day, rounded up to the usual batch. Swiping a row right
  opens Made with that amount.
- Used a day works as for the store: (yesterday's night check + made since − thrown since −
  tonight's check) ÷ days, averaged over the last 7 nights.
- Foot: **To make** and **Night check**.

## First-time setup

The store starts with **nothing counted**. On the shelf that shows as faint grey outlines, **not
as zero**: zero would mean "ran out", turning every label red and every warning on.

1. **Today** gets a card at the top: Benne, "Fill the store", five little progress bars, **Start**.
2. The Store page shows the shelves faint. A shelf has three looks:
   - **next**: glows softly from behind (a slow pulse), its outlines a bit stronger, and one yellow
     bar where the labels go, **Fill this shelf ›**, which gives a small hop every couple of seconds;
   - **later**: faint outlines only, no words;
   - **done**: full colour, real numbers, and a green tick with "Counted" by the name.
   Tapping anywhere on an uncounted shelf starts its count. There is only ever one button on the
   page, and no counts of things in the headings.
3. A shelf's count is a deck of its things, each card starting at 0. Drag up to what's there and
   swipe right (**Save**), or swipe left (**We don't keep this**: it comes off the shelf). Every
   shelf's deck ends with **Anything else?**, which has a big **Add a thing**.
4. Benne starts with "Let's fill the store. Start with Packaging." After each deck, the things
   drop onto the shelf, Benne says "2 of 5 shelves. Next: Kitchen." and
   the bars fill. They can stop at any point, and the rest waits.
5. When all five are done: "The store is full. Now the fridge: tap Fridge at the top." and a
   short burst of paper.
6. The fridge fills the same way, shelf by shelf. Its first deck starts with a **Day tapes** card
   (the seven colours, "stick the day's colour on every tub you make", "buy 7 rolls of coloured
   tape"). Each fridge shelf's deck is one card, "Add each tub on this shelf, with the day it was
   made", with a big **Add a tub**; it counts up ("2 in. Any more tubs on this shelf?") and a
   swipe right means that is all. When the three are done: "The fridge is set up. Check it each
   night at closing." 

Anyone can do setup: dad or brother, in one go or shelf by shelf.

**The first week** shows counts only ("130 left"). A thing's card says "Days left shows after next
Sunday's count". There are no warnings yet, so there can be no wrong ones. After the second count,
days left and warnings start.

## How the app works out "days left"

Everything comes from three kinds of entries: counts, buys and throw-aways.

- **On hand now** = the last count + bought since − thrown since − (used a day × days since the
  count).
- **Used a day** = for each pair of counts in a row: (the earlier count + bought between − thrown
  between − the later count) ÷ days between. It is the average of the last 4 pairs, weighted by
  days. A pair that comes out negative (a missed buy) is left out. With fewer than 2 counts, it
  isn't known, so no days left are shown.
- **Days left** = on hand ÷ used a day, rounded down. Shown as days up to 13, weeks to 29, then
  months.
- **Runs out**: the day and service ("Tuesday at lunch") from the shop's hours.
- **To buy** suggests enough for 14 days, rounded up to the last amount bought (a pack), at the
  last price.
- A guess (counted more than 21 days ago) shows as "?" on the shelf and stays on the to-buy list.

Quantities are whole numbers in the smallest unit: pieces, grams, millilitres. No floating-point
arithmetic. Money is whole rupees, as everywhere else.

## Reminders (owner: yes)

Each goes to the phones that turned notifications on (owner app → System), and each stops by
itself once its job is done.

| When | Says | Stops when |
|---|---|---|
| 11:30 am daily, until setup is done | "The store is empty. Count one shelf: 2 minutes." Later: "3 of 5 done. Spices left." | Setup is done |
| Today, until setup is done | The Store card at the top | Setup is done |
| Closing list during setup | An app-checked line: "Count one shelf" | Setup is done |
| Sunday, 15 min before closing | "Weekly count is ready: about two minutes." | The deck is finished |
| Monday 11:30 am, if Sunday was missed | "Sunday's count was missed. A minute now?" | It's done |
| 15 min before closing, any night | "Night check: 7 tubs in the fridge." (once the fridge is set up) | The night check is done |
| 15 min before closing, any night | "Bowls run out tomorrow lunch. Buy 500." (things with 2 days or less) | They're bought |
| 11:30 am the next day, if not bought | "Did the bowls come? Tap when they do." | They're bought |
| After a weekly count | Benne's streak: "4 Sundays in a row" | Never; it just resets |

- Each one goes at most once a day, whichever server sends it. A sent-once table, like
  `closing_sent`, records it.
- Nothing goes on a day the shop was shut.
- They ride the regular check (`GET /api/watch`, every 15 minutes from 07:30 to 00:30 IST), so
  "11:30" means between 11:30 and about 11:45.
- The closing-time messages go together with the closing checklist's first notification, as one
  notification, not two. Its body adds "and the bowls" when something is low.
- Tapping a notification opens the Store page (or the weekly count, or the to-buy list).

## Where it lives in the app

- The bottom bar keeps its six tabs. The store opens from **Today**: the Store card (during
  setup) or a one-line Store row afterwards ("Bowls run out Tuesday" with Benne). It is a page with
  a back button, like Closing (`onBack`).
- The store has its own look and its own stylesheet, `app/admin/store.css`, scoped by its root class,
  like `closing.css`. It is an exception to `ios.css` on purpose, as the closing page is. Its sheets
  start with `<Grab close>` (pull down to close, Android's Back closes them).
- Fonts are the ones already self-hosted. Drawings are inline SVG, in one file of their own.
  Benne is one SVG.
- No new dependency. Gestures use Pointer Events, motion uses the browser's own animation, and
  springs are a few lines (as in the mockup).

## Data

Code says **shelf** (the UI says Store), because `lib/stock.ts` and `stock_counts` are Money's food
estimate, and `lib/store/` is the storage layer.

Migration `0031_shelf`:

- `shelf_things`: id, shelf (packaging | cutlery | kitchen | dry | spices), name, picture (a key
  from the drawings), unit (pieces | g | ml), place (order
  on the shelf), removed_at, created_at.
- `shelf_moves`: id, thing_id, kind (count | bought | threw), qty (integer, smallest unit), paid
  (integer rupees, can be empty), why (spoiled | broken | spilled, for threw), by (the name the
  phone uses, as in Closing), at, key (unique: makes each save idempotent).
- `shelf_marks`: key, value, at. Holds "tapes seen" and when each shelf's setup was finished.
- `shelf_sent`: kind, day. Holds the reminders that went.
- `shelf_kinds`: id, name, unit (g | ml), keeps (days), fridge shelf, place, removed_at. Starts with
  batter, chutney, sambar, podi.
- `shelf_tubs`: id, kind_id, made_on (the shop day, which sets the tape colour), qty, place,
  gone_at, gone_why (used | threw), key. A night check writes a `shelf_moves`-like row per tub
  (`shelf_tub_moves`: tub_id, kind (check | threw), qty, by, at, key).
- It records itself in `schema_migrations`, is listed in `lib/migrations.ts`, and the starting
  things go in as rows (no counts).

Storage goes behind the store interface (`lib/store/memory.ts` and `supabase/shelf.ts`), and both
pass `tests/support/store-contract.ts`.

## Code

- `lib/shelf.ts`: pure rules, meaning on hand, used a day, days left, to buy, the weekly deck, and
  the setup state. Unit tested with fixed dates.
- `lib/shelf-load.ts`: reads and writes through the store; `shelfWatch()` sends the reminders.
- `app/api/admin/shelf/route.ts`: needs the owner PIN (`adminDenied`), like every `/api/admin/*`
  route. Input is cleaned the way `lib/admin.ts` does it: names up to 30 letters, quantities whole
  and within 0 to 1,000,000, `paid` 0 to ₹10,00,000, and the kind and unit picked from the lists.
- `app/admin/screens/Store*.tsx`, split by piece (shelf, card, dial, deck, sheets) to stay under
  ~400 lines each. `app/admin/store.css`. Client calls in `lib/client/admin.ts`.
- `lib/watch.ts` calls `shelfWatch()`. **That file is shop code**: the release reloads the kiosk,
  kitchen and TV once, so it goes out before noon or after closing. The new files are listed in
  `lib/notscreens.ts`, so later store-only releases don't reload the shop.
- Before the migration is run, the Store row says the store needs the update, and nothing saves.

## Tests

- **Unit** (`tests/unit/shelf.test.ts`): used a day from 2, 3 and 5 counts with buys between;
  a negative pair left out; days left and "runs out Tuesday at lunch"; to-buy rounding to a pack;
  setup state per shelf; the weekly deck; quantities only in whole units.
- **e2e** (`tests/e2e/shelf.spec.ts`, new `shelf` project):
  - setup on a phone: tap a shelf, dial by touch, swipe to save and to remove, add a thing from
    "Anything else?";
  - the weekly count;
  - Bought with a changed amount and price;
  - hold a thing to rename it and to move it to another shelf;
  - the fridge: setup with Add a tub, the night check, To make into Made;
  - a pull-down that closes a sheet;
  - the Today card.
- **API bad input** in `tests/e2e/api.spec.ts`: no PIN, a negative quantity, an unknown kind, a
  name too long, the same key twice.
- **Resilience** in `tests/e2e/resilience.spec.ts`: a save while offline says "Not saved: no
  internet" and the dial goes back.
- **Watch**: each reminder goes once, never on a shut day, never after its job is done.

## Releases

1. **Store and setup**: page, shelves, card, dial, add a thing, hold to edit or move, setup, the
   fridge page with its setup and Made, the Today card, Bought and Threw some away. Owner-app only, so no shop reload. Can go out during service.
2. **Counts and reminders**: weekly count, night check, to-buy and to-make lists, WhatsApp share and every reminder. This
   touches `lib/watch.ts`, so it reloads the shop once: before noon or after closing.

Each one follows the usual steps:
- a fresh independent audit before it's offered for merging;
- tested on the preview on a real phone;
- the owner's word before merging;
- one release at a time.

## Questions for the owner

1. Are the shelves and their starting things right? Anything to add or drop? (Setup can change it
   anyway.)
2. Should the night warning say "2 days left or less"? Suggested: yes.
3. How many days does each kind keep? Suggested: batter 3, chutney 2, sambar 2, podi 30.
