# What the app costs on Vercel

Vercel Pro is $20 a month and includes $20 of usage, shared with the owner's other apps. The billing
month starts on the 6th.

## Measured, 5 December 2026 to 1 January 2027

Benne 14 used $7.11: about $3.00 for Observability Plus (Vercel's paid monitoring, charged for every
request it records), $2.60 for running the app, $1.20 for building releases and $0.30 for storage.
By the end of December it ran at about $0.32 a day, $0.17 of it monitoring.

- **Observability Plus was turned off by the owner on 2027-01-01.** Nothing in the app uses it. Leave
  it off; for an hour of detailed numbers it can be switched on and off again.
- In the 24 hours to 8:30 pm on 1 January the lists of orders were asked for 34,737 times: the kitchen
  18,400, the TV 15,800, the rest 500. From about 1 am to 9 am it was next to nothing.
- A request costs about $2.60 per million without the monitoring (from the bill of 30 December:
  $0.14 for 53,700).

## The pace (2027-01-01)

`BUSY_MS` in `lib/client/poll.ts`: the kitchen and the TV ask every 3 s while an order is open (1.5 s
before). With none open they ask every 5 s and 15 s, as before. What was checked:

- An order reaches the kitchen at most 1.5 s later than before. The first order of a quiet spell could
  already take up to 5 s.
- The cook's own taps show at once; they never wait for the next check.
- The TV holds "ready" back 7 s on purpose (`app/board/hold.ts`), counted from when it first hears of
  it, so the call comes at most 1.5 s later than before. During those 7 s the TV asks every 1.5 s:
  otherwise a "Ready" tapped by mistake and undone after a few seconds could still be called out.
- After a missed answer the screens retry at the old pace (`paceOf`). Without this the TV would show
  "reconnecting" after two missed answers, which the shop's Wi-Fi produces all day.
- Payment is not affected: the kiosk asks about its own order, and late payments are re-checked at
  most every 15 s, after any screen's check.

## Why the screens ask instead of being told

Being told ("push") was looked at on 2027-01-01 and left for later.

- **Held open through Vercel it costs more.** A connection keeps a server awake, and Vercel charges
  for its memory the whole time: 2 GB for 12 hours at $0.0167 a GB-hour is about $0.40 a day, against
  $0.14 a day for every request the app gets, about $0.09 of it the order lists.
- **Through Supabase Realtime it would be cheap**, sent as a bare "something changed" with no order in
  it, after which the screen asks. It would save about $1 a month more than the 3 s pace does.
- Either way the asking stays as a safety net: the shop's Wi-Fi drops many times an hour, and a
  message sent during a drop is lost. The checks also carry the housekeeping (`GET /api/orders`: late
  payments, orders left uncollected, alerts, WhatsApp), which would need another home.

Look again when there is a second shop, several more screens, or a screen that needs an order in under
a second.
