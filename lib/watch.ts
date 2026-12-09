// The check behind the owner app's System page and the alerts on the owner's phone: gather what
// the shop's screens and the server have reported, work out what is wrong (lib/system.ts), and
// tell the phones about anything new.
import 'server-only';
import { closingWatch } from './closing-load';
import { mergeCatalog } from './menu';
import { menuPage } from './menupage';
import { MIGRATIONS } from './migrations';
import { istDay, istHour } from './orders';
import { pushToAll } from './push';
import { NO_SEEN, dayStartIso, seenCounts, weekStart } from './seen';
import { ownerPin, paymentMode } from './server';
import { closeOn, SHOP } from './shop';
import type { Store } from './store';
import { alertChanges, clip, problems, worthAPush, isNote, upiState } from './system';
import { isTestMode } from './testmode';
import { BUILD_ID, SCREENS_ID } from './version';

// Can the customers' menu page (app/menu) be made from what the database holds right now? The same
// two steps the page takes, so a change of the owner's that the page cannot digest is seen here, by
// the minute's check, before a customer scans the card. Null when it can.
async function menuDown(store: Store): Promise<string | null> {
  try {
    const o = await store.getOverrides();
    const page = menuPage(mergeCatalog({ ...o, custom: (o.custom ?? []).filter((c) => c.live) }));
    return page.hero || page.sections.length ? null : 'no dish is showing';
  } catch (e) {
    return clip(e instanceof Error ? e.message : e, 120) || 'unknown error';
  }
}

export async function systemReport(store: Store) {
  const [devices, logged, applied, events, alerts, subs] = await Promise.all([
    store.listDevices(),
    store.listErrors(40),
    store.appliedMigrations(),
    store.listEvents(100),
    store.listAlerts(30),
    store.listSubs(),
  ]);
  const today = istDay(new Date());
  // neither may fail the report: the screens and the alerts matter more than the table cards
  const [card, menu] = await Promise.all([
    (async () => seenCounts(await store.listSeen(dayStartIso(weekStart(today))), today))().catch(() => NO_SEEN),
    menuDown(store),
  ]);
  const errors = logged.filter((e) => !isNote(e)); // what a screen says about itself is not an error
  const now = Date.now();
  const hour = istHour(new Date(now).toISOString());
  const missing = MIGRATIONS.filter((m) => !applied.includes(m) && (applied.length > 0 || m >= '0004'));
  const testMode = isTestMode();
  return {
    now: new Date(now).toISOString(),
    build: BUILD_ID,
    screens: SCREENS_ID, // the shop screens' own version: what a kiosk, kitchen or TV should be on
    store: store.kind,
    payments: paymentMode(),
    testMode,
    devices,
    errors,
    upiBackAt: upiState(logged).backAt,
    card, // menus opened from the table card (lib/seen.ts)
    alerts,
    phones: subs.length, // how many phones have notifications on
    problems: problems({
      now,
      open: hour >= SHOP.hours.watchFrom && hour < closeOn(istDay(new Date(now))),
      build: BUILD_ID,
      screensBuild: SCREENS_ID,
      devices,
      errors,
      missingMigrations: missing,
      testMode,
      ownerPinSet: !!ownerPin(),
      upiBackAt: upiState(logged).backAt,
      fssaiFeePaidUpto: SHOP.fssai.feePaidUpto,
      menuDown: menu,
      payments: events
        .filter((e) => e.kind === 'payment')
        .map((e) => ({ at: e.at, subject: e.subject, note: e.note ?? e.after })),
    }),
  };
}

// Compare what is wrong now with the alerts already open: announce what is new, close what has
// gone. Each problem is announced once, by whichever server opens its alert first.
export async function watch(store: Store): Promise<{ fresh: number; gone: number; pushed: number }> {
  const [report, open] = await Promise.all([systemReport(store), store.listAlerts(200)]);
  const notable = report.problems.filter(worthAPush);
  const { fresh, gone } = alertChanges(
    notable,
    open.filter((a) => !a.clearedAt),
  );
  let pushed = 0;
  for (const p of fresh) {
    if (!(await store.openAlert({ key: p.key, level: p.level, text: p.text, hint: p.hint ?? null }))) continue;
    pushed += await pushToAll(store, { title: p.text, body: p.hint ?? 'Open the owner app to see more.', tag: p.key });
  }
  await store.clearAlerts(gone);
  // UPI came back (a QR was made again, not merely ten quiet minutes): say so, because the owner
  // may have switched Cash on for the outage. Two servers may both say it; the phone shows one.
  if (gone.includes('upi-down') && report.upiBackAt)
    pushed += await pushToAll(store, {
      title: 'UPI is working again',
      body: 'If you turned Cash on for this, you can turn it off: Offers → On the kiosk.',
      tag: 'upi-down',
    });
  // The closing checklist's two notifications (lib/closing.ts): never the reason the check fails.
  try {
    pushed += await closingWatch(store);
  } catch (e) {
    console.error('closing watch failed', e instanceof Error ? e.message : e);
  }
  return { fresh: fresh.length, gone: gone.length, pushed };
}

// Called from requests the shop's screens make anyway (the kitchen and TV ask for orders every
// couple of seconds): run the check at most once a minute per server, after the reply has gone out.
const EVERY_MS = 60_000;
let last = 0;
export function watchIsDue(now = Date.now()): boolean {
  if (now - last < EVERY_MS) return false;
  last = now;
  return true;
}
export async function watchQuietly(store: Store) {
  try {
    await watch(store);
  } catch (e) {
    console.error('system watch failed', e instanceof Error ? e.message : e); // tried again next minute
  }
}
