# Store and fridge

What is in the shop's store room and its fridge, how fast it goes, what to buy and what to make
(owner, 2026-12-13). Owner app → Today → **Store**. Behind the owner PIN: the family use it on their
own phones; the workers do not have the app. Money stays separate: a buy here is not a cost in Money.

Code: `lib/shelf.ts` (the rules and the view), `lib/shelf-things.ts` (the usual things),
`lib/shelf-words.ts` (what the page says), `lib/shelf-load.ts` (reads it), `app/api/admin/shelf/route.ts`,
`app/admin/screens/Store*.tsx` and `storeKit.tsx`, `app/admin/screens/dial.ts`, `app/admin/store.css`
(its own warm look, like the mockup). The approved mockup is `prototype/store.html`; the design record
is `docs/superpowers/specs/2026-12-13-store-shelf-design.md`. Tests: `tests/unit/shelf*.test.ts`,
`tests/e2e/shelf.spec.ts`, the Store cases in `tests/e2e/api.spec.ts` and `resilience.spec.ts`.

The dial (`StoreDial.tsx`): the ruler goes with the finger, so dragging down brings up bigger numbers.
Each mark clicks (`clicker.ts`, a sound the browser makes, silent when the phone is) and buzzes the
phones that can (not iPhones), and the picture beside it fills on the ruler's own scale as it moves
(`fillOf` in `storeKit.tsx`), not only once the finger lifts.

## The two pages

**Store**: five shelves (Packaging; Cutlery and bags; Kitchen, with ghee, oil and podi; Dry store;
Spices). **Fridge**: three (Batter; Chutney and sambar; Coffee and tea). Each thing is drawn as it looks
and filled to how much is there. The label under it says the days left, or the count while the app is
still learning, or "count".

- **Tap** a thing: its card. Drag the picture up or down to what is on the shelf; it saves once the
  dial rests. The card shows what it uses a day, what to buy, and its last five entries with the date
  and who ("Counted 130 · Sun 13 Dec · Papa"). Swipe a wrong entry left to take it back (Undo for 5
  seconds). **Bought more** (how many came, what was paid if known) and **Threw some away** (spoiled,
  broken or spilled).
- **Hold** a thing: let go to change its name, picture, how it is counted or its shelf, or remove it
  from the store (with Undo). Keep holding and drag to move it on its shelf or to another.
- **Add a thing** at the end of every store shelf.
- **To buy** (foot): what runs out within five days, with the amount and the price paid last; swipe a
  row right when it is bought. **Send list on WhatsApp** opens WhatsApp with the list as text.
- **Weekly count** (foot): one card per thing whose count is a week old, busiest first. Right says the
  figure is right (fixed or not, it is saved as a count); left skips.

The fridge works the same way with tubs: each tub is one batch, with the tape colour of the night it
was made. Tap a tub to drag how much is left, **Refill** it (a new tub of tonight in its place) or
**Empty** it. **Add a tub** on any fridge shelf. **To make** (foot) is the fridge's to-buy. **Night
check** (foot): one card per tub, oldest first; right keeps what the dial says, left empties it. The
app never says to throw a tub away (owner's call, 2026-12-13).

**Setting up** (once): every shelf starts empty. "Fill this shelf" opens the deck: drag each thing to
what is there and swipe right to save it, left if the shop does not keep it, then "Anything else?".
The fridge's first shelf starts with the day tapes card. Benne (the butter) says what to do next and
smiles when nothing needs doing today.

## How the figures are worked out

Amounts are whole numbers in the smallest unit: pieces, grams or millilitres (kg and litres on screen).

- **On hand** = the last count, plus what was bought or made since, less what was thrown away, less
  the daily use times the days since. Never below 0. A fridge thing's on hand is its tubs added up.
- **Used a day**: from the last four pairs of counts at least half a day apart, weighted by days
  (bought and made in between are added back). None until there are two counts.
- **A guess**: a store count older than 21 days. Its label says "count".
- **To buy**: five days left or fewer (or a guess): fourteen days' worth, rounded up to the last pack
  bought. **To make**: one day left or empty: two days' worth.
- **Tub words**: "use first" on the oldest of two or more of a kind, else "made today" or its age.

## The tables

Migration `0031_shelf`: `shelf_things` (the owner's changes on top of the usual things),
`shelf_moves` (counts, buys, what was made, throw-aways; one row per key), `shelf_tubs`, `shelf_marks`
(a shelf's setup done) and `shelf_sent` (release 2's reminders). Row-level security on, no public
access. Every change that saves an amount carries a key, so sending it twice changes nothing.

## Limits

- No reminders yet: the 11:30 am note and the night warning are release 2.
- Taking back an entry is for the store; a fridge mistake is fixed on the tub.
- A tub's kind and day cannot be changed: empty it and add the right one.
- Camera and voice input are for later (owner, 2026-12-13).
