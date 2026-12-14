# Offers page: less clutter (paused, 2026-12-14)

The owner asked to make the owner app's Offers page less wordy, then said to hold it here and pick it up
later. Nothing of it is built. The owner left the design to us ("design what is best, not based on me").

## How the owner uses the page

- Card, Cash and the other switches: often, to turn things on and off.
- Discount codes: looked at, but not all of them at once. A code's details can sit inside it.
- Customers: to send the WhatsApp thank-you.
- The owner finds it too wordy.

## What clutters it today (`before-*.png`)

1. Card and Cash are payment switches, not offers, but fill half of the first card.
2. Every switch has two lines of explanation.
3. Each code is three or four lines of small grey text.
4. An ended code sits at the top with a loud red "Ended".
5. The kiosk's own offer looks like any other code.
6. "Codes, last 30 days" is a report on a settings page, with a four-line GST note.
7. Four grey notes under the cards.

## The mockup (`mockup-*.png`, made from `mockup.diff`)

A throwaway change to `app/admin/screens/Offers.tsx`, `KioskSwitches.tsx` and `app/admin/ios.css`, only to
take the pictures. It is not the build: no tests, no sheets behind the new rows, and it drops things the
real page needs (the note after a save, the per-code "Ended" fix). The page comes out about a third shorter.

- On the kiosk: Code box, Phone number box (Stamp card when available). One line each; a red line only when
  something is wrong ("Hidden: no code is on").
- Payment: UPI (always on, no switch), Card, Cash.
- Discount codes: one line per code ("10% off over ₹300 · used 2"), the kiosk's offer first with a green
  "Applied by the kiosk" tag, a switch on each. Tapping a code opens its details (given away, bills, last day).
  Ended codes fold into one "Ended codes" row with a count. "New code" last.
- "How codes did": one row ("Last 30 days · 5 of 7 orders · ₹231 off"), tapping opens the full figures and
  the GST note.
- Customers: as now, without the note under it.

## Open when we pick it up

1. Where the full "How codes did" figures live: (a) behind that row on Offers (our pick), or (b) on Reports.
   Not answered yet.
2. Then: what a code's sheet shows, and the order of the sections.

Then a short design doc, approval, the plan, and the build with tests. The other owner-app screens come
after this one, one at a time.
