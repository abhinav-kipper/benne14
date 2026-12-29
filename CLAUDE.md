# Claude Code working notes — Benne 14

Self-order kiosk, kitchen display, TV order board and owner app for **Benne 14 — Authentic Bangalore Dosa** (Indirapuram). Built for the owner (the user's brother). Read `docs/state.md` every session; `docs/go-live.md` is the plan to launch; `docs/README.md` lists every other doc and what it is for. Tick audit items (`docs/audit.md`, `ui-audit.md`, `accuracy-audit.md`) as they merge.

## Stack

Next.js 15 (App Router, TS strict) · Supabase (Postgres with RLS; server-only access, no Realtime or Auth yet) · Vercel · CSS variables + one CSS file per surface, scoped by a root class · ESLint + Prettier · Vitest + Playwright. Payments: Easebuzz InstaCollect is what the shop runs (`PAYMENTS=instacollect`, `lib/instacollect.ts`, its own Wire keys); Easebuzz's payment page (`PAYMENTS=easebuzz`, `lib/easebuzz.ts`) is a spare, switched to only on purpose; mock in tests (`PAYMENTS=mock`). Phone notifications by web push.

## Layout

```
app/kiosk  app/admin                 Kiosk.tsx / Admin.tsx hold state; one file per screen in screens/
app/kitchen  app/board  app/r/[id]   kitchen display (Kitchen.tsx + Chit, Pass, Tray, History, hooks), TV board, phone bill
app/menu  lib/menupage.ts            the menu on a customer's phone, from the table card's QR (scripts/table-card.mjs prints the card)
lib/seen.ts  app/api/seen           how many phones open that menu each day (owner app → System → Table cards; migration 0028)
lib/visit.ts  app/kiosk/visit.ts    the kiosk's diary of each visit, sent once when it ends; it must never affect ordering (docs/visits.md)
lib/visitroad.ts  visitview.ts      that diary counted and drawn: owner app → System → Kiosk (app/admin/screens/KioskPage.tsx, the one dark page)
app/admin/motion.tsx  figure.ts     the owner app's motion: figures that count, the sliding tab, rows that change place, sections that fold. It only moves the picture (React draws what is true), on the browser's own animation engine, no library
app/counter  lib/counter.ts          the staff's counter app: card and cash confirmed with the kitchen PIN, marked for the owner (docs/counter.md)
lib/client/keep.ts                   what a shop screen must not forget (its identity, the kitchen's sound and staff PIN): storage plus a cookie copy
app/kiosk/menu.ts  lib/client/why.ts  when the kiosk reads the owner's menu and the copy it starts from; why a screen's page loaded, for the technical report
app/api/...                          route handlers: the only code that touches the database
components/                          Fit (scaled fixed-size designs), PinGate, Catalog (menu state via context), Recover (crash screen)
lib/menu.ts  pricing.ts  orders.ts   menu in code + owner overrides (mergeCatalog), pricing + GST, order model
lib/reports.ts  admin.ts  server.ts  dashboard numbers, input cleaning, PINs + lockout + rate limits
lib/stock.ts  money-add.ts          food used: lots, the estimate, counts (docs/money.md); what the add sheet offers first
lib/closing.ts  closing-load.ts     the nightly closing checklist: the list, ticks, when its two notifications go (docs/closing.md)
lib/shelf.ts  shelf-load.ts        the store and the fridge: things, counts, tubs, days left, to buy (docs/store.md); app/admin/screens/Store*.tsx
lib/client/                          every browser API call and hook, one file per concern; import from '@/lib/client'
lib/gateway.ts  easebuzz.ts          payments; lib/kioskkey.ts the kiosk's signed key
lib/system.ts  watch.ts  push.ts     System page rules, the check that runs them, notifications
lib/tech.ts                          technical page: step timings, grouped errors, the report to paste
lib/whatsapp.ts                      WhatsApp bill and review request to a customer: queued with the order, sent by a sweep after polls (docs/whatsapp.md)
lib/store/testrun.ts                 the owner's test run: test orders kept apart from the real ones (docs/payments.md)
scripts/                             serve-local.sh, stop-server.sh, backup.sh (the nightly database copy, docs/backups.md)
lib/store/memory.ts  supabase/       storage behind one interface (supabase/ has one file per area); both pass tests/support/store-contract.ts
supabase/migrations/                 SQL, run by hand in Supabase in order; listed in lib/migrations.ts
tests/unit  tests/integration  tests/e2e  tests/smoke
```

Commands: `npm run dev` · `npm run check` (typecheck, lint, format check, unit tests) · `npm run format` · `npm run e2e` · `SMOKE_URL=… npm run smoke`. Test layers and what each proves: `docs/testing.md`.

## Design source of truth

- **The running app is the design reference.** Of the pre-build HTML screens only `prototype/admin.html` is kept (it matches the owner app as built); the rest are in git history.
- The owner app's look is `app/admin/ios.css` (Apple's layout and type, Benne 14 for the header, the main figures and the yellow): a screen opts in with the class `ios` on its root, a sheet with `i-sheet`; new owner-app UI uses its `i-` pieces (`Top`, `i-card`, `i-list`, `i-row`, `i-h`, `i-foot`), not new one-off styles. A new sheet starts with `<Grab close={…} />` (pull down to close, Android's Back closes it); a page that opens from another registers with `onBack` (`app/admin/back.ts`).
- Tokens in `app/globals.css` (light theme). Fonts: Big Shoulders (display, prices; Google renamed it from Big Shoulders Display), Familjen Grotesk (body). Both are self-hosted in `public/fonts` (latin + latin-ext, which carries ₹) and declared in `app/globals.css`: no `next/font/google`, so builds never depend on Google.
- Yellow (`--benne`) is for fills and buttons; text/outlines in yellow use `--benne-fg`.
- Avoid generic "AI-looking" UI: no pill-chip clutter for information, no gradients-on-everything, no emoji as icons. Use real objects (tokens, chits, paper slips), short human wording. **English only** (owner's call): no Hindi in the app.
- **Never flatten an approved design.** Before pushing any visual change, render the screen from `main` and from the branch with the same data and compare them side by side (worktree of `main` on another port). When something must shrink or repeat, scale the original object (ticket, chit, slip) with its details intact; don't replace it with a plain tile, row or text line. Report every visual difference to the owner, including ones they asked for.
- For a new screen or a big visual change: show the owner a mockup or screenshot first, get it approved, then build.

## Rules

- The server prices orders from `mergeCatalog(store.getOverrides())`; the client sends ids and choices only. Never price on the server without passing the merged catalog.
- Every order write is idempotent (checkout key + request fingerprint). Tokens come from the DB's per-day counter.
- Money is whole rupees in integer maths (`lib/pricing.ts`, `lib/discounts.ts`); never floating-point arithmetic on amounts. What counts as takings is `counts()` in `lib/orders.ts`, nowhere else. A paid order is refunded, never cancelled.
- Order lines are a JSON snapshot (names, prices) on the order, so menu changes never alter past bills. Takeaway packaging was charged from 2026-11-28 to 2026-12-04 and is not any more: lines from those days carry `pack` (packaging for one of it), so read an old order's packaging with `packagingOf(o.lines)` and any order's dishes-only total with `itemTotal(o)`; never add a charge back without the owner's word.
- Kitchen/board must recover by themselves: polling through `usePoll`, visible offline state, auto-reload after a deploy.
- The menu reaches components through `useCatalog()` / an explicit `catalog` argument, never a module-level variable.
- A new migration: add the SQL file, add its name to `lib/migrations.ts`, make it record itself in `schema_migrations`, and tell the user to run it.
- A gateway payment is confirmed in one place, `settle()` in `lib/gateway.ts`, by asking the gateway directly; never from a webhook or client message alone.
- `POST /api/orders` needs a kiosk key (`x-kiosk-key`, `lib/kioskkey.ts`); `/api/admin/*` needs the owner PIN (`adminDenied`), kitchen actions the staff PIN (`staffCheck`). Marking an unpaid order paid (`pending_payment`/`awaiting_cash` → `new`) needs the owner PIN even on the kitchen's status route: the kitchen tablet never confirms money. The one exception, the owner's choice (2026-12-28): the staff's counter app (`/api/counter`, `docs/counter.md`) confirms card and cash with the staff PIN, records that it did (`confirmed_by`), and tells the owner's phone each time. A new route picks one of the three on purpose, or says in a comment why it is open. An order's id opens its phone bill, so nothing open ever carries one: the TV's lists (`/api/orders?view=board`, `lib/wall.ts`) hold only what the wall shows, and the full lists need the staff PIN.
- Secrets only from env (`.env.local`, Vercel, cloud environment settings). Never commit or paste keys.
- Every feature: at least one unit test (logic) and one Playwright test (user-visible flow). API inputs also get a bad-input case in `tests/e2e/api.spec.ts`; anything that talks to the network gets a failure case in `tests/e2e/resilience.spec.ts`.
- No new dependency without a one-line reason in the PR.
- Keep files small and about one thing. When a screen or module passes about 400 lines, split it the way `app/kitchen/` and `lib/client/` are split: move code, don't rewrite it, and keep the import path the same.

## Workflow

- **The shop is live and serving customers on `main` (since 2026-11-28).** Every change is built so nothing running can break: full `npm run check` and the whole e2e suite before pushing, an independent read of anything that touches money, the kitchen or the TV, and no merge on a red or half-run check.
- **One release at a time, and never two back to back.** A merge to `main` switches the live site to a new version, and the shop's screens reload for it when it changes what they run (next rule). After a merge, check that the kitchen and the kiosk are being heard from on the new screens' version before merging anything else: `screens` from `GET /api/version` on the live address is what a shop device's `build` should read (owner app → System, or the `devices` table). On 2026-11-30 two merges three seconds apart left the kiosk out of contact for eleven minutes.
- **Which releases reload the shop.** The kiosk, kitchen and TV reload only when `SCREENS_ID` changes (`lib/version.ts`: everything except the files listed in `lib/notscreens.ts`: the owner app, the customers' menu page, docs, tests and tooling). A new page no shop screen runs is listed there in the commit that adds it, and then it never reloads the shop. A change inside that list can go out during shop hours; anything else goes out before noon IST (the shop opens at 1 pm and its screens are watched from noon) or after closing time. `GET /api/version` on the live address shows both ids: compare `screens` before and after.
- **A fresh audit before every pull request is offered for merging** (owner's rule, 2026-12-02). An independent reader who has not seen the change traces every core flow against the diff and gives each a verdict: kiosk ordering, pricing and offers, payment and `settle()`, kitchen, TV, phone bill, the owner app's existing tabs, Reports and takings, and whether the release reloads the shop's screens (`isShopCode` in `lib/version.ts`). It also covers security, migrations and what alerts fire before one is run. Every finding is fixed or explained, and the report to the owner lists the verdicts and any concerns worth knowing (reports changing, things to check on the preview, when to release). Tests passing is not the audit.
- One milestone = one branch (`feat/<slug>`, `fix/…`, `chore/…`) off `main` = one PR = one Vercel preview. Merge when CI is green and the owner has seen it; delete the branch after.
- Before pushing: `npm run check` and `npm run e2e`.
- Test the preview on the real device (tablet/TV) before merging to `main`.
- Commits: imperative, one short sentence; body explains why.
- Update `docs/state.md` at the end of each milestone (Done log with date + one-line outcome).
- Docs: one fact in one file; edit in place when something stops being true; a new doc gets a row in `docs/README.md`.

## Working with the owner

- Not a programmer and often on a phone: plain language, no jargon, short reports.
- Ask before deciding anything they would notice: yes/no questions with a suggested answer.
- Never merge without their word. Paste migration SQL inline in the chat (they can't open files on the phone).
- Changing anything on a Vercel preview changes the real database (previews share it). Deleting data needs an explicit go-ahead.

## Vercel settings (the owner changes these; we can only read the result)

- What the live site is running: `GET /api/health` on the live address (`payments`, `testMode`, `build`, `migrations`) and `GET /api/kiosk` (`cash`). Read-only; check it after every settings change instead of trusting that it took.
- A setting only takes effect after a redeploy, and only in the environments it is ticked for. `PAYMENTS` exists twice in Vercel, once for Production and once for Preview: edit each on its own (making one cover both fails with "already exists").
- InstaCollect needs `PAYMENTS=instacollect` plus `EASEBUZZ_WIRE_KEY` and `EASEBUZZ_WIRE_SALT`. The gateway's `EASEBUZZ_KEY` is refused by InstaCollect ("Invalid key"). Owner app → System → Technical detail → Check InstaCollect proves the keys with no money moving.
- Test mode is off unless `TEST_MODE=1` (previews only). Card and cash at the kiosk are not Vercel settings: owner app → Offers → On the kiosk → Card / Cash, each off by default (UPI only).
- WhatsApp messages need `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` (Meta's Cloud API) and migration 0024; `GET /api/health` shows `whatsapp`. Without them nothing is sent and the kiosk's number box stays "offers". The two switches are off by default and set through `POST /api/admin/whatsapp`; the owner app's card for them was taken out until the account is set up (`docs/whatsapp.md`).
- Keys go into Vercel, never the chat. The Wire pair was once pasted in chat (2026-11-21): ask Easebuzz for a fresh pair before launch.

## Debugging a live problem

- Ask the owner for the technical report first: owner app → System → Technical detail → Copy report, pasted into the chat. It has the build, settings as on/off, what needs a look, every screen, step timings, grouped errors with stack traces, stuck payments and kitchen pace, and the database's size. Rules in `lib/tech.ts`.
- A step worth watching gets `timed('area.step', fn)` from `lib/server.ts` (third argument `true` for anything that runs all day: only slow or failed runs are kept) and a name in `OP_NAME` (`lib/opnames.ts`).

## Running things in a Claude session

- The session may hold the live Supabase keys. Local servers must blank them: use `scripts/serve-local.sh [port]` (in-memory store, mock payments, staff PIN 2468, owner PIN 246810). e2e already blanks them and refuses otherwise.
- Stop servers with `scripts/stop-server.sh`, in its own command. Never `pkill -f next`: it kills the shell.
- `scripts/stop-server.sh` stops every Next.js server on the machine, the e2e suite's own included. While an e2e run is going, never run it, and never build or serve another copy (a mockup, a side-by-side): wait for the run to end first. On 2026-12-14 a mockup restarted mid-run took 13 tests down with it.
- e2e here: `rm -rf .next && PW_CHROMIUM=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome npm run e2e -- --trace off` (add `--project=flow|test-mode|robustness|admin|closing|shelf|thanks|counter|gateway|instacollect|badday|day|load|android` for one suite; `iphone` needs WebKit and runs only in CI). The real-Postgres store tests run only in CI: wait for that job before merging store changes.
- Never commit while an e2e run is building or running: the build id is the git commit, read again when each test server starts, so a commit in between makes every screen think a new version is out and reload itself mid-test (lost taps, aborted page loads). Commit first, then start the run.
- Side-by-side compare: `git worktree add ../benne14-main main`, serve each with `scripts/serve-local.sh` on its own port, screenshot both with the same data.
- Tests that hit a rate-limited open endpoint send their own `x-forwarded-for`.
