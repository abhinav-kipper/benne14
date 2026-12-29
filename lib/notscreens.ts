// The files no shop screen (kiosk, kitchen, TV) runs or is served by: a release that changes only
// these leaves the screens' version as it was, so nothing in the shop reloads (lib/version.ts).
//
// This list is in a file of its own, and names itself, so that adding a NEW page for customers or
// the owner never reloads the shop: list the new files here in the commit that adds them. (On
// 2026-12-09 the menu page needed one line in the old list inside lib/version.ts, and that line
// alone reloaded the kiosk, kitchen and TV during service.) Listing a file the screens already ran
// still reloads them once, because it leaves their fingerprint: that is the safe direction.
// Never list a file a shop screen imports or calls: it would go on running the old one.
export const NOT_THE_SCREENS = [
  'app/admin/',
  'app/api/admin/',
  'lib/client/admin.ts',
  'lib/reports.ts',
  'app/menu/', // the customers' menu page on their own phones: no shop screen opens it
  'app/api/seen/', // …and its "a menu was opened" count
  'lib/menupage.ts',
  'lib/seen.ts',
  'lib/thanks.ts', // a thank-you on WhatsApp: only the owner app reads it
  'lib/visitroad.ts', // a day of kiosk visits, counted: only the owner app's route reads it
  'lib/visitview.ts', // …and what the owner app's Kiosk page draws from it
  'lib/notscreens.ts',
  'lib/opnames.ts', // names for the technical page's rows: only the owner app reads them
  'lib/shelf.ts', // the store and the fridge: only the owner app and its route read these
  'lib/shelf-things.ts',
  'lib/shelf-words.ts',
  'lib/shelf-load.ts',
  'app/counter/', // the staff's counter app on their own phone (docs/counter.md): no shop screen opens it
  'app/api/counter/',
  'lib/counter.ts',
  'lib/client/counter.ts',
  'public/counter.webmanifest',
  'docs/',
  'tests/',
  'prototype/',
  'scripts/',
  '.github/',
  '.claude/',
];
