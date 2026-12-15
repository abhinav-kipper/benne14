# Combos made of real dishes — design (2026-12-15)

Owner asked 2026-12-15. Agreed so far: the problem, the overall design, and doing it in iterations.
Still open: the four questions at the end. Pictures are in `combos/` (mockups drawn on the running
app; dashed outlines mark what is new; `before-*` is the app as it is today).

## The problem

A combo is an owner-made dish in a section marked combos-and-deals (`deal` in `lib/menu.ts`): a
free-text name and a price. Nothing says which dishes are in it, so a sale counts only under the
combo's own name. Wrong today:

1. Today → "Selling today" and Reports → "What sold": the dishes inside combos are not counted, and
   the "… leads, N sold" line can name the wrong dish (`summarize`, `dishLine` in `lib/reports.ts`).
2. Reports' "sold nothing" can list a dish that only sells inside combos (`notSelling`).
3. The kiosk's best sellers (`bestSellers` in `lib/suggest.ts`, `/api/popular`) miss them.
4. Kitchen strip (`app/kitchen/Tray.tsx`): a combo is one tile, so its dosa is not added to the other dosas.
5. Sold out: a combo stays orderable when a dish inside it is sold out.
6. The cart can suggest a drink the combo already has.

Money is right everywhere: takings, GST, bills and `counts()` are untouched by this work.

The six combos live on 2026-12-15 and what is in them (the app's guess from the names):

| Combo | Inside |
|---|---|
| Thatte Idli+ Masala Tea (₹129) | Thatte Idli, Masala Tea |
| Butter Masala Dosa+ Ghee Podi Benne Dosa (₹449) | Butter Masala Dosa (`c-7bc021d6f6`), Ghee Podi Benne Dosa **Special**? (`ghee-podi-benne-dosa`, renamed by the owner) |
| Ghee Podi Thatte Idli+ Filter Coffee (₹189) | Ghee Podi Thatte Idli, Bengaluru Filter Coffee |
| Udupi Medu Vada+ Masala Tea (₹159) | Udupi Medu Vada, Masala Tea |
| Mini Masala Dosa+ Thatte Idli (₹259) | **Mini Masala Dosa: not on the menu**, Thatte Idli |
| Mix Veg Uttapam+ Filter Coffee (₹299) | Mix Veg Uttapam (`c-f933393557`), Bengaluru Filter Coffee |

## The design

A combo is made by picking dishes from the menu, with how many of each. Everything else follows.

- **Owner app, new combo** (`combos/1-owner-new-combo.png`): "What's in it" first (dishes with − n +,
  "+ Add a dish from the menu", what they cost on their own); the name fills itself in from the dishes
  and can be shortened; the photo is the dishes' own photos side by side until the owner adds one.
- **Kiosk** (`combos/2-kiosk-combos.png`): an "In it: …" line on the card; a combo goes sold out by
  itself when a dish inside is, saying which ("Thatte Idli is finished today"); the server refuses it too.
- **Kitchen** (`combos/3-kitchen.png`): a combo on the chit is a small "Combo · name" heading with its
  real dishes under it, each ticked on its own; the strip counts dishes, not combos.
- **Today / Reports** (`combos/4-owner-today.png`): dish counts include dishes inside combos, with a note
  ("+1 in a combo", "all 3 in combos"); combos get their own list with their rupees. Rupees stay with
  the combo, so nothing is counted twice and takings do not change.
- **Bill**: the combo's name and price as now, its dishes in small grey under it.
- **Past sales** (`combos/5-owner-check-combos.png`): a one-time "What's in your combos?" sheet with the
  app's guesses to confirm; then every combo sold since 2026-11-28 counts under its dishes. Old bills are
  never rewritten: past order lines are read through the combo's list when a report is made.

### Names that get long

Names made from dishes run long ("Butter Masala Dosa + Ghee Podi Benne Dosa Special" is 49 letters;
dish names stop at 40, and 40 already wraps to three lines on the kiosk card and shows two words on
the kitchen strip). The name is filled in from the dishes and editable, with a counter; proposed limit
32 letters for a combo (two lines on the kiosk card and sheet). Kitchen, strip and bill list the dishes,
so they never depend on the name.

### Data

- What is inside a combo: `{ itemId, qty }[]` per combo id. Iteration 1 keeps it inside the sections
  layout JSON (`menu_layout.sections`, key `inside`), which every writer already spreads (`{ ...lay }`
  in `app/api/admin/dishes/route.ts`), so **no migration and no change to `lib/store`**. Rules: only
  dishes that are not themselves combos; at least one dish; qty 1–9; unknown ids refused.
- Iteration 2 stamps a copy on each combo order line when it is priced (`inside: [{ itemId, name, qty }]`,
  like `pack`), so a later edit to a combo never changes an old order. Lines without it (everything
  before iteration 2) are read through the combo's current list.
- A dish that only combos use (e.g. Mini Masala Dosa) is an owner dish kept hidden from the menu.

## Iterations

1. **Count what is sold (owner app only).** The "What's in your combos?" sheet, a plain "What's in it"
   list on a combo's dish sheet (so new combos get one), and the counts: Today, Reports, the "leads"
   line, "sold nothing", the dishes CSV, past sales included. Touches only `app/admin/`,
   `app/api/admin/`, `lib/reports.ts` and a new owner-only file listed in `lib/notscreens.ts`, so the
   shop's screens do not reload and it can go out during shop hours. No migration.
2. **The shop's screens.** Sold out passing to combos (kiosk and server), the kitchen chit and strip,
   the kiosk's "In it" line, best sellers and cart suggestions counting combo dishes, the bill's grey
   lines, the copy on each order line. Reloads the kiosk, kitchen and TV: before noon or after closing.
3. **Making combos nicely.** The full new-combo sheet: name filled in from the dishes with the 32 limit,
   the side-by-side photo, "on their own" and what the combo saves.

Each is its own branch, pull request, audit and release, one at a time.

## Questions for the owner (suggested answers)

1. A combo name limit of 32 letters? (yes)
2. The dosa in the Butter Masala combo is the "Ghee Podi Benne Dosa Special"? (yes)
3. Mini Masala Dosa: a hidden dish of its own, or count it as a Masala Dosa? (its own hidden dish)
4. Show on the kiosk how much a combo saves? (no; owner app only)
