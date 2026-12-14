# WhatsApp messages to customers

What a customer gets after typing their number at the kiosk under "Get your bill on WhatsApp"
(owner's design, 2026-12-04). Code: `lib/whatsapp.ts`. Switches: `POST /api/admin/whatsapp` (`{ bill, review }`, owner PIN). The owner app's WhatsApp card was taken out on 2026-12-14 while the Meta account is not set up (owner's call); it is in git history (`app/admin/screens/WhatsAppCard.tsx`) for when it is.

## What is sent

1. **The bill**, within a few seconds of the order being paid (UPI at once; card or cash when the owner taps Paid).
2. **One review request**, 30 minutes after hand-over for dine-in and 45 for takeaway. A number gets it once, ever. Never after a refund, and only to someone who was sent their bill.

Nothing is sent: on a Vercel preview (previews share the shop's database, so WhatsApp never runs there, keys or not), with the keys not set, with the bill switch off, with the stamp card on (its box says other words), for a cancelled or refunded order, for a test order, or more than three hours late. A message WhatsApp refuses is kept as "not sent" with the reason (`GET /api/admin/whatsapp` gives the count and the latest reason) and is not tried again. It is logged as a note, never as an error: it must not raise the "orders failing" alarm.

Offers are separate: the tick "Send me offers and discounts too" starts unticked, and only a ticked box puts a number on the offers list (India's DPDP Act and WhatsApp's rules both want a clear yes).

## Setting it up (owner)

1. A Meta Business account in the shop's name (business.facebook.com).
2. At developers.facebook.com: create an app, add the WhatsApp product.
3. Add the shop's WhatsApp number to it. A number in use in the WhatsApp Business app usually has to be removed from the app first; a spare SIM is the safe choice.
4. Verify the business with Meta.
5. Create the four templates below (WhatsApp Manager → Message templates), language plain "English" (code `en`, not English US or UK), names exactly as written.
6. In Vercel (Production): `WHATSAPP_TOKEN` (a permanent System User token with `whatsapp_business_messaging`) and `WHATSAPP_PHONE_ID` (the number's "Phone number ID", not the phone number). Redeploy. Keys go into Vercel, never the chat. Tick Production only, and first check that both switches in the owner app read Off.
7. Run migration `0024_whatsapp.sql` in Supabase.
8. `GET /api/health` shows `whatsapp: keys set`. Then put the WhatsApp card back in the owner app (Offers), switch the bill on, place a test order with your own number, and switch the review request on.

**Where the owner is (parked 2026-12-04, to pick up at night):** steps 1 and 2 are done. Logged in at developers.facebook.com with a personal Facebook account (not the Instagram account, whose login is broken and is not needed); the app "benne 14" and its business portfolio exist, with the "Connect with customers through WhatsApp" use case. The owner reached the three-step page (Step 1 Try it out, Step 2 Production setup, Step 3 Business verification) and stopped there. Next: Step 2 (add the shop's number, or a spare SIM), then Step 3 (GST certificate or FSSAI licence to hand), then the templates. Easier on a laptop: on the phone the Meta Business Suite app takes over links and asks for Instagram.

## The templates to submit

Variables are written `{{1}}`, `{{2}}` as Meta wants them. Give Meta the sample values shown.

**`benne14_bill_named`** · category Utility

```
*benne 14 · Order {{1}}*

Thanks, {{2}}. We have your order.

Paid ₹{{3}} by {{4}}
{{5}}

Watch the screen for number {{6}}.
```

Samples: `31`, `Rahul`, `380`, `UPI`, `3 items · Takeaway`, `31`.
Button: Visit website, text `View your bill`, dynamic URL `https://benne14.vercel.app/r/{{1}}` (sample: any order's id).

**`benne14_bill`** · category Utility (no name given)

```
*benne 14 · Order {{1}}*

Thanks. We have your order.

Paid ₹{{2}} by {{3}}
{{4}}

Watch the screen for number {{5}}.
```

Same button.

**`benne14_review_named`** · category Marketing

```
*How was your dosa, {{1}}?* 😊

We are a small shop and still new here. If you liked it, please help us with a Google review. It takes a minute and it would make our day 🙏

Not happy with something? Just reply here. The owner reads every message.
```

Button: Visit website, text `Review us on Google`, static URL `https://search.google.com/local/writereview?placeid=ChIJ2-eofKz7DDkR8tPHU8R36Gk`.

**`benne14_review`** · category Marketing (no name given): the same with the first line `*How was your dosa?* 😊` and no variable.

If Meta refuses a bill template for ending on a variable, add a closing line after it (ask the owner for the words) and submit again; the app sends the same variables either way.

## How it works

- The kiosk sends `bill: true` with the order only when the number was typed under those words; the server then queues a `wa_messages` row (`queued`).
- `sweep()` runs after the kitchen's and the TV's polls, at most every 15 seconds per server. It moves a row `queued → sending` in one conditional update before sending, so two servers never send the same message, then `sent` or `failed`.
- One review request per number is also held by the database (a unique index on the number for requests being sent or sent).
- A sent bill queues the review row; the sweep sends it once the order is handed over and the wait has passed, unless that number was ever sent one.
- Replies from customers arrive in the shop's WhatsApp inbox at Meta (Business Suite), not in this app.
- Tests: `tests/unit/whatsapp.test.ts`, `tests/e2e/whatsapp.spec.ts` (a stand-in for Meta in `tests/support/fake-easebuzz.mjs`).

## Customer replies: an inbox in the owner app (parked 2026-12-05, half built)

With Meta's Cloud API a customer's reply does not reach a WhatsApp app on a phone: Meta delivers it to a webhook. The owner chose an inbox in the owner app (Today → Customer messages → one conversation with quick replies; mockup approved 2026-12-05) and then parked it for other work.

- The half-built code is commit `f2cb83c` on `claude/eager-pasteur-rsr8la`, reverted straight after: revert the revert to carry on. Written: `lib/inbox.ts`, storage in both stores, a migration (written as `0026_wa_inbox`, but 0026 is now the stock counts and 0027 is kept for the closing checklist: give it the next free number when this is resumed), `app/api/whatsapp/webhook`, `app/api/admin/inbox`, client types. Not written: the screens, tests, an alert when every send fails.
- It needs two more keys in Vercel (`WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`) and the "Configure Webhooks" step on Meta's page.
- Owner's answers still open: the wording of the quick replies (none may promise free food unless the owner says so), 30 days of messages kept, owner PIN only.
- **Until it is built, do not switch the review request on**: its text says "Just reply here. The owner reads every message", and nobody would see the reply.

## A thank-you from the owner's own WhatsApp

Separate from all of the above, and it needs no Meta account: owner app → Offers → Customers → Say thank you on WhatsApp (`lib/thanks.ts`, `app/admin/screens/Thanks.tsx`). The app sends nothing. The owner picks an offer code (or makes one there: 10% for a week, not on the kiosk), edits the words if they want, and taps each customer's green button: WhatsApp opens on that customer's chat with "Hi <first name>," and the words typed, and the owner presses Send. The buttons are only in that sheet, and only customers who agreed to offers get one. Coming back from WhatsApp, the sheet asks "Did the message to <name> go?": only Sent ticks the customer off, since the app cannot see what WhatsApp did. A tap on a tick takes it off, "Start again" at the top takes every tick off after asking, and each of these shows an Undo for six seconds. The words, the code and the ticks are kept on that phone only, and a new code starts the ticks afresh.
