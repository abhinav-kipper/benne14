# Payments — what the shop runs, the spare, and what is planned

Last updated 2026-11-30. Read this before any payments work.

## At a glance

| Method | How it works | Confirmation |
|---|---|---|
| **UPI** | The kiosk draws a QR for each order, made by Easebuzz InstaCollect (`PAYMENTS=instacollect`). Money goes into the shop's own Easebuzz account. | By itself: the server asks Easebuzz and sends the order to the kitchen. |
| **Card** | Owner's Paytm Android card machine (screen + printer + tap), used standalone: staff key in the amount. Owner's switch, off by default. | The owner taps Paid in the owner app (Today → Needs you). |
| **Cash** | Paid at the counter. Owner's switch, off by default. | The owner taps Paid in the owner app, except in test mode. |

- Card and Cash are switched on in the owner app → Offers → On the kiosk. The kitchen can never mark an order paid.
- A gateway payment is confirmed in one place, `settle()` in `lib/gateway.ts`, by asking Easebuzz directly; never from a webhook or a message from the kiosk alone.
- Card data never touches our app (it stays on Paytm's certified machine). GST bills come from the app; registration and accounting questions go to the owner's CA.
- `/api/health` on the live address shows which mode is on (`payments`).

This file has two separate parts for UPI: **part 1 is what the shop runs** (InstaCollect) and **part 2 is a spare** (the Easebuzz payment page). After them: the no-gateway fallback that is due for removal, test mode, and the card-machine plan.

## Part 1 — What the shop runs: InstaCollect (`PAYMENTS=instacollect`)

Built 2026-11-21 from Easebuzz's documentation and tested against a stand-in server; proven with a
real ₹1 payment on 2026-11-27; in production since the shop opened to customers on 2026-11-28.

What it is: each order gets a QR that pays into a virtual UPI ID of the shop's own Easebuzz account
("Orders (Dynamic QR)" in their docs, part of the product Easebuzz calls InstaCollect / Wire). One
call to Easebuzz, and the QR is always drawn by us: no extra taps for the customer. It is also where
the owner's Easebuzz app shows the money.

- **Switch**: `PAYMENTS=instacollect`, with InstaCollect's own keys in `EASEBUZZ_WIRE_KEY` and
  `EASEBUZZ_WIRE_SALT` ("Wire API key / salt" from Easebuzz; the payment page's key is refused there
  with "Invalid key"). `/api/health` shows `payments: instacollect` when it is on.
- **Start** (`lib/instacollect.ts` `startCollect`): `POST wire.easebuzz.in/api/v1/insta-collect/order/create/`
  with the order id (no dashes) as the unique request number, the bill as `amount` and
  `per_transaction_amount`, UPI only, and a 20-minute end time. Easebuzz requires a customer name and
  phone number: the name is the guest's (or "Guest"), the phone is the shop's own number.
- **Is it paid** (`fetchCollect`): `GET …/order/retrieve_via_urn/<id>/`. Paid when a transaction is
  `received` or `unsettled`; everything paid against the order is added up, so a part payment or a
  second payment is a wrong amount: flagged for the owner, never accepted. `settle()` in
  `lib/gateway.ts` decides.
- **Wrong amount, or paid after the order was cancelled**: the order is **not** marked paid and a
  "payment" line appears in the dashboard's change history so the owner can refund.
- **Webhook**: `/api/payments/instacollect/webhook` for `ORDER_STATUS_UPDATE` (signature checked; then
  Easebuzz is asked directly). Set this address in the Easebuzz dashboard for InstaCollect order events
  (still for the owner to do). Without it payments are still found by the kiosk's own check and by the
  kitchen screen's re-check.
- **No countdown** (owner's call, 2026-11-14): the kiosk waits for the payment and asks Easebuzz every
  3 seconds. After 4 quiet minutes it asks "Still there?" (30 s); if nobody answers it goes back to the
  start. If a QR had been shown the order is **left waiting, not cancelled**, so a late payment still
  becomes the order; if no QR ever appeared it is cancelled (nothing could be paid). "Other ways to
  pay" and "Cancel order" still cancel.
- **Late payments are found without the kiosk or the webhook:** whenever the kitchen or TV fetches the
  live orders, UPI orders still waiting are re-checked with Easebuzz (at most every 15 s each;
  `ordersToRecheck` / `recheck` in `lib/gateway.ts`).
- **Cancel**: an order cancelled at the kiosk has its QR closed at Easebuzz (`closeQr`), so a late
  scan is turned away by the bank instead of needing a refund.
- **Down**: a QR Easebuzz fails to make is asked for once more; then the kiosk releases the UPI order,
  greys UPI out for one minute, and offers card and cash where the owner has switched them on,
  otherwise "Please ask at the counter". No QR from the app on this path. The owner's phone is told.
  The routine for staff: `docs/when-upi-is-down.md`.
- Tests: `tests/unit/instacollect.test.ts`, `tests/e2e/instacollect.spec.ts` against
  `tests/support/fake-easebuzz.mjs` (a stand-in that signs and answers like Easebuzz; no real calls in CI).

**Trying it without a customer**: owner app → System → Technical detail → "Check InstaCollect"
(`/api/admin/instacollect`, owner PIN). The server asks the real Easebuzz with its own keys: are the
keys accepted, can a ₹1 QR be made, can it be cancelled. It works whichever way of taking UPI is on.
It leaves one cancelled ₹1 QR at Easebuzz and nothing in our books.

Checked against the real Easebuzz on 2026-11-21 with the Wire keys: keys accepted, a ₹1 QR made with
the shop's phone number, and cancelled. The signature wants the amount as it is sent (`219`, not
`219.0`). If Easebuzz refuses, its own reason is saved and shows on the owner app's technical page.

Still open: the webhook address above; one payment each from GPay, PhonePe and Paytm and one refund
(`docs/go-live.md`); the fee per payment and how fast money reaches the bank account are not written
down here; a fresh Wire key pair from Easebuzz (the pair was once pasted in chat, 2026-11-21).

### How InstaCollect was found, and its API in short

Found 2026-11-14 after a real ₹1 test on the payment page (part 2): the money was received (Easebuzz
payment id on the order), but in Easebuzz's **Payment Gateway** product. The owner's Easebuzz app and
the third-party kiosk the shop had then use a different Easebuzz product, **InstaCollect / QR** ("Static
QR | Dynamic QR", the shop's virtual UPI ID ending `@mairtel`), and that is where the owner looks for
the money. Same Easebuzz account, two products, separate keys and separate places in the dashboard.

- Docs: <https://docs.easebuzz.in/> → Neobanking → InstaCollect Orders (Dynamic QR), and its webhooks.
- `POST https://wire.easebuzz.in/api/v1/insta-collect/order/create/` (JSON; headers `WIRE-API-KEY` and
  `Authorization` = sha512 of `key|unique_request_number|amount|per_transaction_amount|udf1…udf5|salt`)
  with `unique_request_number` (5–32 chars, ours), `amount`, `customer_name`, `customer_phone`,
  `allowed_collection_modes: ["upi"]`, `expiry_date` → the order's `virtual_account.upi_handle`,
  `upi_qrcode_url` and a `payment_link` (UPI string).
- Paid: webhook `ORDER_STATUS_UPDATE` with `status: completed` and the transaction (amount, UPI
  reference, payer), signed (`key|unique_request_number|amount|per_transaction_amount|status|udf1…udf5|salt`);
  and `GET …/insta-collect/order/{id}/` (hash `key|order_id|salt`) to ask directly. Cancel: `…/order/{id}/cancel`.

## Part 2 — Spare, not what the shop runs: the Easebuzz payment page (`PAYMENTS=easebuzz`). Switch only on purpose.

The same Easebuzz account's Payment Gateway product. It ran on production from 2026-11-14 until the
move to InstaCollect, and is kept working and tested as a way back. Money taken this way shows in a
different place in the Easebuzz dashboard from where the owner looks (see "How InstaCollect was
found" above), so do not switch to it without the owner's word.

- **To switch to it (per environment):** in Vercel set `PAYMENTS=easebuzz`, `EASEBUZZ_KEY`, `EASEBUZZ_SALT`,
  `EASEBUZZ_ENV=test|live` (and `EASEBUZZ_SEAMLESS=1` when enabled), then redeploy; in the Easebuzz
  dashboard (Payment Gateway → Account Settings → Webhooks → Transaction webhook) set
  `https://<site>/api/payments/easebuzz/webhook`. `/api/health` shows `payments: easebuzz` when it is on.
  `PAYMENTS=instacollect` goes back: one setting, nothing else to undo. Migration 0007 is needed by both.
- **Before switching to it for real customers:** Easebuzz regenerates the live key and salt (both were
  shown in chat); a real ₹1 payment from GPay, PhonePe and Paytm; confirm UPI fee and settlement time;
  decide who refunds and how (Easebuzz dashboard, or their Refund API V2 later).
- **Code:** `lib/easebuzz.ts` (requests, signatures; it also holds a few pieces InstaCollect shares,
  listed at the top of the file), `POST /api/orders/[id]/gateway` (`start` / `check`, shared with
  InstaCollect), `POST /api/payments/easebuzz/webhook`, `/api/payments/easebuzz/return`, the kiosk's
  UPI screen.
  - The kiosk shows Easebuzz's page in a frame (customer taps "Pay by QR", then "Pay ₹…", and scans).
    With `EASEBUZZ_SEAMLESS=1` (once Easebuzz enables it) the kiosk draws the QR itself: no extra taps.
  - Paid is decided only by asking Easebuzz's status API: signed reply, `status=success`, exact amount,
    a payment reference. The webhook and the kiosk's 3-second check both end in `settle()`.
  - Wrong amounts, late payments, the waiting screen and "Easebuzz is down" behave as in part 1.
    Easebuzz also reports where the customer is (`preinitiated` → `initiated` page open → `pending`
    QR on screen → `success`), which is how the kiosk knows a QR was shown.
- Tests: `tests/unit/easebuzz.test.ts`, `tests/e2e/gateway.spec.ts` (Playwright project `gateway`)
  against `tests/support/fake-easebuzz.mjs`.

### Its API, as read on 2026-11-14

Docs: <https://docs.easebuzz.in/> (payment gateway → Seamless Integration, UPI, Transaction API V2.1,
Transaction Webhook).

- **Flow for a UPI QR on our own screen ("UPI deep linking"):**
  1. `POST {pay}/payment/initiateLink` (form-encoded): `key, txnid (≤40 chars, ours), amount ("219.0"),
     productinfo (≤45), firstname, email, phone, surl, furl, request_flow=SEAMLESS, hash` → `{status:1, data:<access_key>}`.
     Hash = sha512 of `key|txnid|amount|productinfo|firstname|email|udf1|…|udf10|salt`.
  2. `POST {pay}/initiate_seamless_payment/` with `access_key, payment_mode=UPI, upi_qr=true, request_mode=SUVA`
     → JSON `{status:true, qr_link:"upi://pay?…"}`. We draw the QR from `qr_link`.
  3. Paid or failed: **Transaction Webhook** (form-encoded POST to a URL set in the Easebuzz dashboard:
     `txnid, status (success|failure|userCancelled|…), amount, easepayid, bank_ref_num, mode, hash`; answer 200
     within 10 s; retried 5 times, 30 min apart) **and** `POST {dashboard}/transaction/v2.1/retrieve`
     (`key, txnid, hash = sha512(key|txnid|salt)`) for polling. Easebuzz says both are mandatory for the QR flow.
  4. Always verify the response hash (reverse sequence) and re-check with the status API before marking paid.
- Hosts: sandbox `testpay.easebuzz.in` + `testdashboard.easebuzz.in`; live `pay.easebuzz.in` + `dashboard.easebuzz.in`.
- **Probes (2026-11-14):** on the test kit "benne 14" and on the live account (one ₹1 request, unpaid),
  `initiateLink` and the status API work; **`initiate_seamless_payment` is refused on both** ("Seamless
  payment mode access not authorised for merchant"). Easebuzz's **own payment page** (`{pay}/pay/<access_key>`,
  limited to UPI with `show_payment_mode=UPI`) works on both and can be shown in a frame (no frame-blocking headers).
- **Sandbox end to end (2026-11-14):** the sandbox QR is a link to Easebuzz's test page that plays the
  customer's UPI app (type the PIN it shows, choose Success / Failure / Delayed). A ₹219 order went
  kiosk → page → Success → order number by itself, with the Easebuzz reference in the order's history.

## The no-gateway fallback: the shop's own QR (due for removal)

Still in the code, never seen by customers in production: it shows only when neither Easebuzz mode
is configured (`upi-direct` in `paymentMode()`, `lib/server.ts`). It is to be removed in a later pull
request; until then, do not build on it.

- The kiosk shows a per-order QR to the shop's own Paytm UPI ID `paytm.s3zpul3@pty`, payee name
  "Benne 14", exact amount, with the order number in the note (`lib/payments.ts`, `lib/shop.ts`), on a
  5-minute timer. Money would land straight in the owner's Paytm, same as the standee.
- The customer taps **"I've paid"**; the order then waits for the owner to tap Paid in the owner app,
  like card and cash. Nothing confirms it by itself.
- The shop's original Paytm standee QR decodes to `upi://pay?pa=paytm.s3zpul3@pty&pn=Paytm&tn=Verified Paytm Account` (static, no amount). Our QR keeps `@` literal like Paytm does.
- Offline/QR merchant ID (MID): `SnLKBT73909260588936` (not secret).
- Legal, for this flow: the shop collects into its own account, in person, like its own standee; we are not a payment aggregator.

## Test mode (`lib/testmode.ts`) — off in production

- Off unless `TEST_MODE=1` (since 2026-11-27, for going live). Previews only; the live site must not have it set.
- Cash counts as paid → straight to the kitchen rail. No mark on the kiosk; the owner app's System page says "Test mode is on".
- A "Payment test" item at ₹1 (₹1 + 5% GST rounds to ₹1) appears in a "Payment test" section; the server refuses it when test mode is off.
- UPI stays real in test mode: a ₹1 payment on a preview with `TEST_MODE=1` is how a real UPI app is tried.

## Test run (`lib/store/testrun.ts`) — the owner's dry run on the live site

Not the same thing as test mode above, and safe on the live site.

- Started in the owner app → System → Technical detail → Test run, with the staff PIN on top of the owner PIN. It switches itself off after 30 minutes, or the owner stops it.
- While it is on the kiosk shows a "Test run" strip on every screen and its pay step asks for the staff PIN in place of a payment: no QR, no call to Easebuzz. `POST /api/test-orders` needs the kiosk key, the staff PIN and a run that is on.
- A test order is priced like a real one, is born paid, and gets a number of its own (T1, T2 …). The kitchen and the TV show it stamped TEST and work it like any order; the phone bill says "Test order, not a bill".
- Test orders are kept in tables of their own (`test_run`, `test_orders`, migration 0023), so takings, reports, order numbers, invoice numbers, the customer list, stamps and alerts never see them. Of the store, only `getOrder`, `listLive`, `setStatus` and `setGiven` know them. A test order nobody finishes leaves the kitchen and the TV by itself an hour after it was placed; yesterday's are deleted when the next run starts. Wrong PINs on the kiosk's pad have a lockout of their own (`testPinCheck`), so they can never lock the kitchen out.
- `POST /api/orders` is unchanged: a real order placed while a run is on (another tablet) is as real as ever.

## Card on the machine by itself: the plan (saved 2026-11-27, not started)

Goal: the kiosk sends the exact bill to the Paytm machine, the customer taps the card, and the order
goes to the kitchen with no staff typing or tapping. Uses Route A below. Steps: (1) owner asks Paytm
to enable it and send the keys (message further down); (2) build behind a switch, like InstaCollect,
against a stand-in: order → amount sent to the machine → kiosk shows "Tap your card on the machine"
→ the app asks Paytm until paid → kitchen; (3) failure cases: a declined card lets the customer retry
or pick another way, Paytm down falls back to today's manual way, a cancelled order withdraws the
request; (4) keys into Vercel, a ₹1 card payment on a preview, then merge. Owner sees a mock-up of
the "Tap your card" screen before it is built. Unknown until Paytm answers: whether they enable it
for a small merchant, and whether the amount appears on the machine by itself or staff type a
6-digit code shown on the kiosk.

### Route A — Paytm card machine, cloud "Connection via Payment Request" (most promising)
- Works with the owner's existing Paytm Android EDC on the **same MID**; Paytm says EDC/DQR integration is free. Probably does **not** need the stuck online-merchant account.
- Flow: server `POST /edc-integration-service/payment/request` with head `{clientId, reqHash}` and body `{mid, merchantTxnId, txnAmount (paise, no decimals), txnDate?}` → Paytm returns a 6-digit Payment Request ID (CPay) → any machine on that MID pulls it (amount pre-filled) → customer taps card → we poll `GET /edc-integration-service/txn/status` (IN_QUEUE / PENDING / FAILED / COMPLETED / EXPIRED / CANCELLED) → COMPLETED moves the order to the kitchen. No webhook documented: poll.
- Staging host in docs: `securegw-stage.paytmpayments.in` (the curl example shows `securestage.paytmpayments.com` — confirm). Error EDC_0014 = JWT/auth failure, EDC_0019 = merchant not configured.
- **Needed from Paytm:** `clientId` + the hash/checksum key (staging + production). Not in the dashboard docs; ask support / the person who supplied the machine.
- Ask too: can the machine take **UPI QR on its own screen** through the same integration (would give automatic UPI confirmation without enterprise Dynamic QR)? Any charges?
- To confirm once we have access: does the machine show new requests automatically, or does staff enter the 6-digit ID shown on the kiosk?
- Other EDC modes (wired USB with .NET/Java SDK, Bluetooth with BT Connect app, one-to-one pairing) don't fit a tablet kiosk.
- Docs: <https://www.paytmpayments.com/docs/pos-connection-via-payment-request/> · <https://www.paytmpayments.com/docs/api/pos-payment-request-api>

### Easebuzz card machine (checked 2026-12-28): not with the Wire keys
- The Wire pair (`EASEBUZZ_WIRE_KEY`/`SALT`) belongs to Easebuzz Neobanking: payouts and InstaCollect (UPI QR, virtual accounts, collect requests). Its docs (docs.easebuzz.in → 3. Neobanking) have no card API. The "EPOS" pages there are a free UPI QR sticker and payment links from the EPOS phone app, not a card machine.
- Easebuzz's card machine is "POS", under 2. Payment Gateway (an Android machine: chip, swipe, tap, UPI QR, receipts). It mentions billing-system integration ("PC-POS") but publishes no API: "For more details, please reach out to your RM". The docs don't say which keys it takes; Easebuzz's staff told the owner (2026-12-28) that the Wire keys work, which only their API document can confirm. The shop now has an Easebuzz machine.
- To go further, ask the Easebuzz manager: (1) can the POS machine take an amount sent from our server, and tell us when it is paid (API or webhook)? (2) the API document and test keys for that; (3) is it under our gateway account or Wire, and what does the machine and each card payment cost?

## Routes looked at and not taken

Do **not** build a notification-scraping hack (reading the Paytm app's "₹X received" on a phone): fragile, mismatches, likely against Paytm's app terms. Confirmation always needs the provider to tell our server "paid".

### Route B — Paytm online merchant (payment gateway)
- Dashboard for offline merchants: **<https://dashboard.paytm.com/login/>** (same login as the Paytm for Business app). Not `dashboard.paytmpayments.com` — that didn't work for the owner.
- Steps: Explore Online Payments → Activate account for Website/App → business details + website URL (use the Vercel **production** domain, or buy one e.g. `benne14.in`) → creates a new online MID → Developer Settings → API Keys: **Test API Details** ("Generate now") and **Production API Details**.
- **Status (2026-11-12): blocked by Paytm** — "Online Merchant create request cannot be processed due to some system maintenance", also when generating *test* keys. Retry later / from a desktop browser; if it persists, Help & Support ticket for MID `SnLKBT73909260588936`.
- Then: **Dynamic QR** (per-order QR on our screen + webhook + status API) is officially "only available to select enterprise customers with high transaction volumes" — request it, expect a possible no. Fallback: Paytm standard checkout / JS Checkout (Paytm's payment window on the kiosk, QR + UPI apps), open to normal merchants once activated. Ask about UPI fees on the gateway.
- Docs: <https://paytmpayments.com/docs/dynamic-qr-code-payments> · <https://paytmpayments.com/docs/api/create-qr-code-api> · <https://business.paytm.com/blog/how-to-generate-api-key-for-payment-gateway-integration-offline-merchants/>

### Route C — Razorpay (parked by the owner)
- Instant test keys, UPI QR API with `qr_code.credited` webhook; live needs KYC (PAN, address, bank + IFSC, two business documents under the 2026 rule, website policy pages). Fees: UPI QR 0.99% + 18% GST (~1.17%), standard UPI checkout 2% + GST. Settles via Razorpay, not into Paytm.

## Credentials (env only — never in chat or git)
- InstaCollect (what the shop runs): `EASEBUZZ_WIRE_KEY`, `EASEBUZZ_WIRE_SALT`.
- Easebuzz payment page (spare): `EASEBUZZ_KEY`, `EASEBUZZ_SALT`, `EASEBUZZ_ENV=test|live`.
- Paytm gateway: `PAYTM_MID`, `PAYTM_MERCHANT_KEY`, `PAYTM_ENV=test|live`.
- Paytm EDC cloud: names to decide when we get them (e.g. `PAYTM_EDC_CLIENT_ID`, `PAYTM_EDC_KEY`).
- Add in Vercel (Production + Preview) **and** the Claude environment settings; new values appear in the next session.

## Message for Paytm support (owner can paste)
> We run Benne 14 (MID SnLKBT73909260588936) and built our own self-order kiosk. (1) Please enable **EDC integration – Connection via Payment Request (cloud)** for our Paytm Android card machine and share the **clientId and checksum/hash key** for staging and production. Can the same integration take **UPI QR on the machine** with status via the API? (2) On dashboard.paytm.com, "Generate now" for Test API Keys and "Activate account for Website/App" fail with "Online Merchant create request cannot be processed due to some system maintenance" — please create the online merchant account. (3) Is **Dynamic QR** available to us, and what are the UPI fees for these setups?
