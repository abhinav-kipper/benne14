# Store: where each thing is kept (paused, 2026-12-14)

Owner's ask: in the store, tapping a thing should show where it is kept, as a coloured band at the top
of its card, with a photo of the spot. Nothing new on the shelf page itself (no clutter). The owner
said "we'll get to it" and asked to keep this for later.

## Why

The storeroom is not organised: things lie around or sit in drawers, and nobody checks on a routine.
The family (the owner's dad and brother) should be able to find anything at once, and the app's places
should slowly put the room in order.

## Agreed so far

- The band sits at the top of a thing's card: the place's name, its colour, and a photo of the spot.
- With no place set, the band says "Where is it kept? Tap to add". Typed, or said with the keyboard's mic.
- A photo is wanted (owner: yes).

## Open question (asked, not answered yet)

- **A.** Each thing has its own place and photo, or
- **B.** (proposed) places are their own short list ("Steel drawer, under the tawa", one photo and one
  colour each) and each thing picks its place from the list. One photo per drawer, a rename fixes
  every thing in it, and a coloured sticker on the real drawer can match the app. Needs one migration
  (a `shelf_places` table and a place on `shelf_things`).

## Next steps

1. Owner picks A or B.
2. A mockup of the card with the band and photo, sent as a screenshot for approval.
3. Build, test, audit, preview, merge. Owner app only, so the shop's screens do not reload.

## Other friction seen in the walkthrough (the owner did not pick these; noted only)

- Setup asks for exact pieces and grams ("Bowls: how many?") where the family thinks in packs and sacks.
- Each shelf scrolls sideways and the fifth thing is cut off at the edge.
- "Days left" shows only after the next Sunday's count.
