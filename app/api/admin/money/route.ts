import { randomBytes } from 'node:crypto';
import { adminDenied } from '@/lib/admin';
import {
  allItems,
  buyersOf,
  cleanCost,
  cleanItem,
  cleanTrip,
  summarize,
  tilesFor,
  tripsOf,
  type SpendItem,
} from '@/lib/money';
import { addDays, daysBetween, isDay, istDay } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

const newId = (prefix: string) => `${prefix}-${randomBytes(6).toString('hex').slice(0, 8)}`;
const LOOK_BACK = 60; // days of purchases behind the tiles' last prices and "prices that moved"
const MAX_DAYS = 400;

// Owner app → Money. ?from&to (IST days): what came in, what went out and what was kept, with the
// tiles to add a purchase from, the monthly costs and the purchases in the period.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const q = new URL(req.url).searchParams;
    const today = istDay();
    const from = q.get('from') ?? `${today.slice(0, 8)}01`;
    const to = q.get('to') ?? today;
    if (!isDay(from) || !isDay(to) || from > to || daysBetween(from, to) > MAX_DAYS)
      return json({ error: 'Bad period' }, 400);
    const store = getStore();
    const back = addDays(from < today ? from : today, -LOOK_BACK);
    const [orders, spends, own, costs, quiet, applied] = await Promise.all([
      store.listRange(from, to),
      store.listSpends(back, to > today ? to : today),
      store.listSpendItems(),
      store.listMonthlyCosts(),
      store.listQuietDays(from, to),
      store.appliedMigrations(),
    ]);
    const items = allItems(own);
    const recent = spends.filter((s) => s.day >= addDays(today, -LOOK_BACK));
    return json({
      ready: store.kind === 'memory' || applied.includes('0021_money'),
      today,
      summary: summarize(
        orders,
        spends.filter((s) => s.day <= to),
        costs,
        quiet,
        from,
        to,
        today,
      ),
      tiles: tilesFor(items, recent),
      buyers: buyersOf(recent),
      costs: costs.sort((a, b) => Number(a.varies) - Number(b.varies) || b.amount - a.amount),
      trips: tripsOf(spends.filter((s) => s.day >= from && s.day <= to)).slice(0, 40),
    });
  } catch (e) {
    return fail(e);
  }
}

// { trip: { key, day, paidWith, buyer?, lines: [{ itemId, qty?, unit?, amount }] } }  a purchase (one or more items)
// { removeTrip: key }                    takes a purchase out, every item of it
// { item: { name, kind, unit? } }        a new thing to buy; answers { item }
// { cost: { id?, name, kind, amount, varies } } / { removeCost: id }   a monthly cost
// { quiet: day, on? }                    "nothing bought" that day (on: false takes it back)
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const today = istDay();

    if (b.trip !== undefined) {
      const items = allItems(await store.listSpendItems());
      const r = cleanTrip(b.trip, items, today, new Date().toISOString());
      if ('error' in r) return json({ error: r.error }, 400);
      await store.addTrip(r.spends);
      return json({ saved: r.spends.length, total: r.spends.reduce((a, s) => a + s.amount, 0) });
    }
    if (b.removeTrip !== undefined) {
      if (typeof b.removeTrip !== 'string' || !/^[a-z0-9-]{8,40}$/.test(b.removeTrip))
        return json({ error: 'Bad purchase' }, 400);
      await store.removeTrip(b.removeTrip);
      return json({ removed: b.removeTrip });
    }
    if (b.item !== undefined) {
      const items: SpendItem[] = allItems(await store.listSpendItems());
      const r = cleanItem(b.item, newId('i'), items);
      if ('error' in r) return json({ error: r.error }, 400);
      await store.saveSpendItem(r);
      return json({ item: { ...r, custom: true } });
    }
    if (b.cost !== undefined) {
      const raw = (b.cost ?? {}) as Record<string, unknown>;
      const costs = await store.listMonthlyCosts();
      if (raw.id !== undefined && !costs.some((c) => c.id === raw.id))
        return json({ error: 'No such monthly cost' }, 404);
      if (raw.id === undefined && costs.length >= 40) return json({ error: 'At most 40 monthly costs' }, 400);
      const r = cleanCost(raw, (raw.id as string | undefined) ?? newId('m'));
      if ('error' in r) return json({ error: r.error }, 400);
      await store.saveMonthlyCost(r);
      return json({ cost: r });
    }
    if (b.removeCost !== undefined) {
      if (typeof b.removeCost !== 'string') return json({ error: 'Bad monthly cost' }, 400);
      await store.removeMonthlyCost(b.removeCost);
      return json({ removed: b.removeCost });
    }
    if (b.quiet !== undefined) {
      if (!isDay(b.quiet) || b.quiet > today) return json({ error: 'Bad day' }, 400);
      if (b.on !== undefined && typeof b.on !== 'boolean') return json({ error: 'on must be true or false' }, 400);
      await store.setQuietDay(b.quiet, b.on !== false);
      return json({ quiet: b.quiet, on: b.on !== false });
    }
    return json({ error: 'Nothing to do' }, 400);
  } catch (e) {
    return fail(e);
  }
}
