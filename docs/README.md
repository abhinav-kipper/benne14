# Docs — what is where

Read `state.md` first. Everything else is reference.

| File | What it is | Kept current? |
|---|---|---|
| `state.md` | Where things stand, what is next, gotchas, dated Done log | Yes, every milestone |
| `go-live.md` | The four-stage launch plan and what is still open from it; ticked as items are done | Yes |
| `ARCHITECTURE.md` | How the app works: layout, data, API, who may call what | Yes |
| `payments.md` | What the shop runs (InstaCollect), the spare Easebuzz payment page, the fallback due for removal, the card-machine plan | Yes |
| `testing.md` | The test layers and what each proves | Yes |
| `design-scale.md` | Sizes, spacing, motion values new screens pick from | Yes |
| `audit.md` | System audit: open issues and fixed ones (launch blockers in section A) | Ticked as fixed |
| `ui-audit.md` | UI and customer-flow audit | Ticked as fixed |
| `accuracy-audit.md` | Money, order numbers and reports audit | Ticked as fixed |
| `menu-audit.md` | Owner-menu audit across every screen (all fixed) | Closed |
| `tax-invoice.md` | What GST and FSSAI rules ask of the bill, where each thing is shown, and two questions for the accountant | Yes |
| `when-upi-is-down.md` | One page for the owner and counter: what customers see and what to do when UPI or the internet stops | Yes |
| `whatsapp.md` | WhatsApp bill and review request: what is sent, the set-up steps, the templates to submit to Meta | Yes |
| `money.md` | The owner app's Money tab: what it counts, adding a cost, how food used is estimated and corrected by a count, its limits | Yes |
| `closing.md` | The nightly closing checklist: the list, the gestures, when the two notifications go, the limits | Yes |
| `store.md` | The owner app's Store and Fridge: the two pages, the gestures, how days left and to-buy are worked out, the tables, the limits | Yes |
| `visits.md` | Kiosk visits: the four questions, what the kiosk records and never records, the rule that it cannot affect ordering | Yes |
| `counter.md` | The staff's counter app: confirming card and cash at the counter, what the owner sees, the rules | Yes |
| `hosting-cost.md` | What the app costs on Vercel, what each part of it is, why the screens ask instead of being told, and when to change that | When the bill or the pace changes |
| `backups.md` | The nightly database copy: what runs, the three secrets it needs, and how to restore on a bad day | How-to |
| `superpowers/specs/` | Designs agreed with the owner before a build (first: 2026-12-05, Money: adding costs fast and counting food when it is used) | Until built, then history |
| `drafts/` | Ideas put on hold before they were agreed, with their mockups (first: the Offers page, 2026-12-14) | Until picked up |
| `feature-research.md` | What other restaurant systems do that we don't, ranked | Snapshot, 2026-11-15 |
| `history/` | Plans written before the build. Not how the app works today. | No |

Rules: one fact lives in one file; when something stops being true, edit it in place instead of adding a caveat; history goes in the Done log of `state.md`.
