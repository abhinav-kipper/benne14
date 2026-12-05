import { randomBytes } from 'node:crypto';
import { adminDenied } from '@/lib/admin';
import {
  allItems,
  buyersOf,
  cleanCost,
  cleanCount,
  cleanItem,
  cleanTrip,
  isBaseItem,
  LOOK_BACK,
  summarize,
  tilesFor,
  tripsOf,
} from '@/lib/money';
import { repeatOf, usualOf } from '@/lib/money-add';
import { addDays, daysBetween, isDay, istDay } from '@/lib/orders';
import { lotsOf, maxCount } from '@/lib/stock';
import { getStore } from '@/lib/store';
import { fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

const newId = (prefix: string) => `${prefix}-${randomBytes(6).toString('hex').slice(0, 8)}`;
const MAX_DAYS = 400;
const TOO_MUCH = 'That is more than everything bought since the last count. Check the figure.';
const EVER = '2000-01-01'; // before any purchase: food still in the store needs every one of them

// Owner app → Money. ?from&to (IST days): what came in, what went out and what was kept, with the
// tiles to add a purchase from, the monthly costs and the purchases in the period, and the owner's
// counts of food left. &countDay&countAmount: a dry run of a count not saved yet (the count sheet's
// preview): the figures as they would be with it, worked out by the same code, nothing written.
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
    const [orders, spends, own, costs, quiet, applied, counts, openingDay] = await Promise.all([
      store.listRange(from, to),
      store.listSpends(EVER, to > today ? to : today),
      store.listSpendItems(),
      store.listMonthlyCosts(),
      store.listQuietDays(from, to),
      store.appliedMigrations(),
      store.stockCounts(),
      store.firstOrderDay(),
    ]);
    let tried = counts;
    if (q.has('countDay') || q.has('countAmount')) {
      const raw = q.get('countAmount') ?? '';
      const c = cleanCount({ day: q.get('countDay'), amount: /^\d{1,9}$/.test(raw) ? Number(raw) : raw }, today);
      if ('error' in c) return json({ error: c.error }, 400);
      const others = counts.filter((x) => x.day !== c.day);
      if (c.amount > maxCount(lotsOf(spends, openingDay), others, c.day)) return json({ error: TOO_MUCH }, 400);
      tried = [...others, c].sort((a, b) => a.day.localeCompare(b.day));
    }
    const items = allItems(own);
    const hiddenItems = allItems(own, true).filter((i) => i.hidden);
    const recent = spends.filter((s) => s.day >= addDays(today, -LOOK_BACK));
    const tiles = tilesFor(items, recent);
    return json({
      ready: store.kind === 'memory' || applied.includes('0021_money'),
      stockReady: store.kind === 'memory' || applied.includes('0026_stock_counts'),
      today,
      summary: summarize(orders, spends, costs, quiet, from, to, today, { counts: tried, openingDay }),
      tiles,
      hiddenItems,
      buyers: buyersOf(recent),
      costs: costs.sort((a, b) => Number(a.varies) - Number(b.varies) || b.amount - a.amount),
      trips: tripsOf(spends.filter((s) => s.day >= from && s.day <= to)).slice(0, 40),
      counts,
      usual: usualOf(tiles, recent),
      repeat: repeatOf(recent),
    });
  } catch (e) {
    return fail(e);
  }
}

// { trip: { key, day, paidWith, buyer?, lines: [{ itemId, qty?, unit?, amount }] } }  a purchase (one or more items)
// { removeTrip: key }                    takes a purchase out, every item of it
// { trip, replaces: key }               a purchase corrected
// { item: { id?, name, kind, unit? } }   a new thing to buy, or a change to one; { hideItem: id, on? }
// { cost: { id?, name, kind, amount, varies } } / { removeCost: id }   a monthly cost
// { quiet: day, on? }                    "nothing bought" that day (on: false takes it back)
// { count: { day, amount } } / { uncount: day }   the owner's count of food left at the end of a day
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const today = istDay();

    if (b.trip !== undefined) {
      // (any item, those taken off the list too: a correction may carry one bought before it was)
      const items = allItems(await store.listSpendItems(), true);
      // (a correction may keep a line in a unit the item no longer uses)
      const r = cleanTrip(b.trip, items, today, new Date().toISOString(), b.replaces !== undefined);
      if ('error' in r) return json({ error: r.error }, 400);
      // { trip, replaces: key or keys }: a purchase corrected, or a retry changed after a lost reply.
      // The new one is saved first, then the old ones taken out, so a failure in between leaves both
      // to see (and delete), never neither.
      const old: unknown[] = b.replaces === undefined ? [] : Array.isArray(b.replaces) ? b.replaces : [b.replaces];
      if (old.length > 5 || !old.every((k) => typeof k === 'string' && /^[a-z0-9-]{8,40}$/.test(k)))
        return json({ error: 'Bad purchase' }, 400);
      await store.addTrip(r.spends);
      for (const k of old as string[])
        if (k !== r.spends[0].trip)
          await store.removeTrip(k).catch((e: { status?: number }) => {
            if (e?.status !== 404) throw e; // already gone: a retry of the same correction
          });
      return json({ saved: r.spends.length, total: r.spends.reduce((a, s) => a + s.amount, 0) });
    }
    if (b.removeTrip !== undefined) {
      if (typeof b.removeTrip !== 'string' || !/^[a-z0-9-]{8,40}$/.test(b.removeTrip))
        return json({ error: 'Bad purchase' }, 400);
      await store.removeTrip(b.removeTrip);
      return json({ removed: b.removeTrip });
    }
    // { item: { id?, name, kind, unit? } }  a new item, or a change to one (the usual ones too)
    if (b.item !== undefined) {
      const stored = await store.listSpendItems();
      const every = allItems(stored, true);
      const raw = (b.item ?? {}) as Record<string, unknown>;
      if (raw.id !== undefined && !every.some((i) => i.id === raw.id)) return json({ error: 'No such item' }, 404);
      if (raw.id === undefined && stored.length >= 200) return json({ error: 'At most 200 items' }, 400);
      const id = (raw.id as string | undefined) ?? newId('i');
      const r = cleanItem(raw, id, every);
      if ('error' in r) return json({ error: r.error }, 400);
      await store.saveSpendItem(r);
      return json({ item: { ...r, ...(isBaseItem(id) ? {} : { custom: true }) } });
    }
    // { hideItem: id, on? }  takes an item off the list (on: false puts it back)
    if (b.hideItem !== undefined) {
      const it = allItems(await store.listSpendItems(), true).find((i) => i.id === b.hideItem);
      if (!it) return json({ error: 'No such item' }, 404);
      if (b.on !== undefined && typeof b.on !== 'boolean') return json({ error: 'on must be true or false' }, 400);
      const hide = b.on !== false;
      await store.saveSpendItem({ id: it.id, name: it.name, kind: it.kind, unit: it.unit, hidden: hide });
      return json({ hidden: hide });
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
    // { count: { day, amount } }  replaces any count for that day. It may not be more than the food at
    // the count before it plus all bought since (lib/stock.ts), or food used would come out negative.
    if (b.count !== undefined) {
      const c = cleanCount(b.count, today);
      if ('error' in c) return json({ error: c.error }, 400);
      const [spends, counts, openingDay] = await Promise.all([
        store.listSpends(EVER, today),
        store.stockCounts(),
        store.firstOrderDay(),
      ]);
      const others = counts.filter((x) => x.day !== c.day);
      if (c.amount > maxCount(lotsOf(spends, openingDay), others, c.day)) return json({ error: TOO_MUCH }, 400);
      await store.saveStockCount(c);
      return json({ count: c });
    }
    if (b.uncount !== undefined) {
      if (!isDay(b.uncount) || b.uncount > today) return json({ error: 'Bad day' }, 400);
      await store.removeStockCount(b.uncount);
      return json({ uncounted: b.uncount });
    }
    return json({ error: 'Nothing to do' }, 400);
  } catch (e) {
    return fail(e);
  }
}
