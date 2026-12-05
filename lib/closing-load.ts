// The closing checklist's server half: tonight's list read from the store (the owner's lines, the
// night's ticks, the orders and purchases behind the app's two lines), and the two notifications
// sent from the regular check (lib/watch.ts). The rules themselves are in lib/closing.ts.
import 'server-only';
import { allLines, closingPush, night, nightOf, type ClosingView, type Night } from './closing';
import { buyersOf, LOOK_BACK } from './money';
import { addDays, counts, type Order } from './orders';
import { pushToAll } from './push';
import type { Store } from './store';

export const MIGRATION = '0027_closing';
const IN_KITCHEN = new Set<Order['status']>(['new', 'cooking', 'ready']); // the Today tab's "Kitchen now"

export async function loadNight(store: Store, day: string): Promise<{ n: Night; hadOrders: boolean }> {
  const [stored, ticks, orders, spends, quiet] = await Promise.all([
    store.listClosingLines(),
    store.closingTicks(day),
    store.listRange(day, day),
    store.listSpends(day, day),
    store.listQuietDays(day, day),
  ]);
  const latest = (a: (string | null)[]) => a.reduce<string | null>((x, y) => (y && (!x || y > x) ? y : x), null);
  const n = night(day, allLines(stored), ticks, {
    open: orders.filter((o) => IN_KITCHEN.has(o.status)).length,
    lastHandedAt: latest(orders.filter((o) => o.status === 'handed_over').map((o) => o.updatedAt)),
    spent: spends.reduce((a, s) => a + s.amount, 0),
    purchases: new Set(spends.map((s) => s.trip)).size,
    quiet: quiet.includes(day),
    lastSpendAt: latest(spends.map((s) => s.at)),
  });
  return { n, hadOrders: orders.some(counts) };
}

// What the page shows: tonight's list, the deleted lines to put back, and the names people use.
export async function closingView(store: Store, now = Date.now()): Promise<ClosingView> {
  const day = nightOf(now);
  const [{ n }, stored, applied, recent] = await Promise.all([
    loadNight(store, day),
    store.listClosingLines(),
    store.appliedMigrations(),
    store.listSpends(addDays(day, -LOOK_BACK), day),
  ]);
  const names = [...new Set([...n.lines.map((l) => l.by), ...buyersOf(recent)].filter((b): b is string => !!b))];
  return {
    ready: store.kind === 'memory' || applied.includes(MIGRATION),
    night: n,
    deleted: allLines(stored, true).filter((l) => l.hidden),
    names: names.slice(0, 8),
  };
}

// Run with every check (GET /api/watch, every 15 minutes): send whichever closing notification is
// due, once a night. The database says what has gone, so a server that restarted in between does
// not send it again; before migration 0027 is run nothing is ever marked, so nothing goes.
export async function closingWatch(store: Store, now = Date.now()): Promise<number> {
  const day = nightOf(now);
  const [{ n, hadOrders }, sent] = await Promise.all([loadNight(store, day), store.closingSent(day)]);
  const due = closingPush(now, n, sent, hadOrders);
  if (!due || !(await store.markClosingSent(day, due.kind))) return 0;
  return pushToAll(store, { title: due.title, body: due.body, tag: 'closing', url: '/admin?open=closing' });
}
