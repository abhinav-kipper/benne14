import { randomBytes } from 'node:crypto';
import { adminDenied } from '@/lib/admin';
import { cleanBy, nightOf } from '@/lib/closing';
import { isDay } from '@/lib/orders';
import {
  allThings,
  areaOf,
  cleanOrder,
  cleanThing,
  KEY_RE,
  MAX_OWN,
  MAX_PAID,
  MAX_QTY,
  MAX_TUBS,
  shelfOf,
  tubDayOk,
  type Move,
  type Thing,
  type Tub,
} from '@/lib/shelf';
import { shelfView } from '@/lib/shelf-load';
import { getStore, type Store } from '@/lib/store';
import { fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Owner app → Today → Store and Fridge (lib/shelf.ts, docs/store.md). Behind the owner PIN: the
// family use it on their own phones; the workers do not have the app.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    return json(await shelfView(getStore()));
  } catch (e) {
    return fail(e);
  }
}

class Bad extends Error {}
const DAY = 86_400_000;
const WHY = ['spoiled', 'broken', 'spilled'] as const;
const amount = (v: unknown, min = 0) => {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < min || v > MAX_QTY)
    throw new Bad(`Amounts are whole numbers from ${min} to ${MAX_QTY}`);
  return v;
};

// One change at a time; each answers with the view as GET gives it. Every change that saves a
// count, a buy, a batch or a throw-away carries `key`: sent again, it changes nothing.
//   { key, count: [{ thing, qty }] }              a shelf counted, or one thing's figure fixed
//   { key, bought: { thing, qty, paid? } }        { key, threw: { thing, qty, why } }
//   { key, made: { thing, day, qty } }            a tub into the fridge (its id is the key)
//   { key, tub: { id, qty } }  { key, empty: id }  { key, refill: { id, qty } }
//   { key, night: [{ tub, qty | null }] }         the night check; null empties the tub
//   { done: shelf }                               a shelf's setup is finished
//   { unmove: key }                               a wrong entry taken back
//   { thing: { id?, shelf, name, pic, unit, step? } }   { hide: id, on? }   { order: [{ shelf, ids }] }
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const now = Date.now();
    await change(store, b, now);
    return json(await shelfView(store, now));
  } catch (e) {
    if (e instanceof Bad) return json({ error: e.message }, 400);
    return fail(e);
  }
}

async function change(store: Store, b: Record<string, unknown>, now: number) {
  const at = new Date(now).toISOString();
  const by = cleanBy(b.by);
  const stored = await store.listShelfThings();
  const every = allThings(stored, true);
  const shown = allThings(stored);
  const thing = (id: unknown) => {
    const t = shown.find((x) => x.id === id);
    if (!t) throw new Bad('That is not in the store');
    return t;
  };
  const inStore = (id: unknown) => {
    const t = thing(id);
    if (areaOf(t.shelf) !== 'store') throw new Bad('That is made in the kitchen');
    return t;
  };
  const inFridge = (id: unknown) => {
    const t = thing(id);
    if (areaOf(t.shelf) !== 'fridge') throw new Bad('That is not made in the kitchen');
    return t;
  };
  const key = () => {
    if (typeof b.key !== 'string' || !KEY_RE.test(b.key)) throw new Bad('Bad key');
    return b.key;
  };
  const move = (k: string, t: Thing, kind: Move['kind'], qty: number, extra: Partial<Move> = {}): Move => ({
    key: k,
    thing: t.id,
    kind,
    qty,
    paid: null,
    why: null,
    by,
    at,
    ...extra,
  });
  // The fridge: the tubs as they are, and after a change a count of each kind it touched (its
  // tubs added up), so the store's maths sees the fridge the way it sees a counted shelf.
  const fridge = async () => {
    const tubs = await store.listTubs(new Date(now - 30 * DAY).toISOString());
    const live = (id: unknown) => {
      const u = tubs.find((x) => x.id === id && !x.gone);
      if (!u) throw new Bad('That tub is not in the fridge');
      return u;
    };
    const save = async (k: string, changed: Tub[], before: Move[] = []) => {
      const next = tubs.map((u) => changed.find((c) => c.id === u.id) ?? u);
      for (const c of changed) if (!next.some((u) => u.id === c.id)) next.push(c);
      const kinds = [...new Set(changed.map((c) => c.thing))];
      await store.saveTubs(changed);
      await store.addShelfMoves([
        ...before,
        ...kinds.map((id) =>
          move(
            `${k}:${id}`,
            thing(id),
            'count',
            next.filter((u) => u.thing === id && !u.gone).reduce((s, u) => s + u.qty, 0),
          ),
        ),
      ]);
    };
    return { tubs, live, save };
  };
  // a batch made goes in just before the count that includes it
  const made = (k: string, t: Thing, qty: number) => ({
    ...move(`${k}:made`, t, 'made', qty),
    at: new Date(now - 1).toISOString(),
  });
  const newTub = (id: string, t: Thing, day: string, qty: number): Tub => ({
    id,
    thing: t.id,
    day,
    qty,
    pos: 0,
    gone: null,
    by,
    at,
  });

  if (b.count !== undefined) {
    const k = key();
    if (!Array.isArray(b.count) || !b.count.length) throw new Bad('Nothing to count');
    if (b.count.length > MAX_OWN + 40) throw new Bad('Too many at once');
    const moves = (b.count as unknown[]).map((c) => {
      const r = (c ?? {}) as Record<string, unknown>;
      const t = inStore(r.thing);
      return move(`${k}:${t.id}`, t, 'count', amount(r.qty));
    });
    if (new Set(moves.map((m) => m.thing)).size !== moves.length) throw new Bad('Each thing once');
    await store.addShelfMoves(moves);
  } else if (b.bought !== undefined) {
    const k = key();
    const r = (b.bought ?? {}) as Record<string, unknown>;
    const t = inStore(r.thing);
    const qty = amount(r.qty, 1);
    const paid = r.paid ?? null;
    if (paid !== null && (typeof paid !== 'number' || !Number.isInteger(paid) || paid < 0 || paid > MAX_PAID))
      throw new Bad(`Paid must be whole rupees from 0 to ${MAX_PAID}`);
    await store.addShelfMoves([move(k, t, 'bought', qty, { paid: paid as number | null })]);
  } else if (b.threw !== undefined) {
    const k = key();
    const r = (b.threw ?? {}) as Record<string, unknown>;
    const t = inStore(r.thing);
    const qty = amount(r.qty, 1);
    if (!WHY.includes(r.why as (typeof WHY)[number])) throw new Bad('Say why: spoiled, broken or spilled');
    await store.addShelfMoves([move(k, t, 'threw', qty, { why: r.why as Move['why'] })]);
  } else if (b.made !== undefined) {
    const k = key();
    const r = (b.made ?? {}) as Record<string, unknown>;
    const t = inFridge(r.thing);
    if (!isDay(r.day) || !tubDayOk(r.day, now)) throw new Bad('Pick the day it was made');
    const qty = amount(r.qty, 1);
    const f = await fridge();
    if (f.tubs.some((u) => u.id === k)) return; // sent before: it is in already
    if (f.tubs.filter((u) => !u.gone).length >= MAX_TUBS) throw new Bad(`At most ${MAX_TUBS} tubs in the fridge`);
    await f.save(k, [newTub(k, t, r.day, qty)], [made(k, t, qty)]);
  } else if (b.tub !== undefined) {
    const k = key();
    const r = (b.tub ?? {}) as Record<string, unknown>;
    const f = await fridge();
    const u = f.live(r.id);
    await f.save(k, [{ ...u, qty: amount(r.qty) }]);
  } else if (b.empty !== undefined) {
    const k = key();
    const f = await fridge();
    const u = f.tubs.find((x) => x.id === b.empty);
    if (u?.gone) return; // emptied already
    await f.save(k, [{ ...f.live(b.empty), gone: at }]);
  } else if (b.refill !== undefined) {
    const k = key();
    const r = (b.refill ?? {}) as Record<string, unknown>;
    const f = await fridge();
    if (f.tubs.some((u) => u.id === k)) return; // sent before
    const u = f.live(r.id);
    const qty = amount(r.qty, 1);
    const t = inFridge(u.thing);
    await f.save(k, [{ ...u, gone: at }, newTub(k, t, nightOf(now), qty)], [made(k, t, qty)]);
  } else if (b.night !== undefined) {
    const k = key();
    if (!Array.isArray(b.night) || !b.night.length || b.night.length > MAX_TUBS) throw new Bad('Nothing to check');
    const f = await fridge();
    const changed = (b.night as unknown[]).map((c) => {
      const r = (c ?? {}) as Record<string, unknown>;
      const u = f.live(r.tub);
      return r.qty === null ? { ...u, gone: at } : { ...u, qty: amount(r.qty) };
    });
    if (new Set(changed.map((u) => u.id)).size !== changed.length) throw new Bad('Each tub once');
    await f.save(k, changed);
  } else if (b.done !== undefined) {
    const s = shelfOf(b.done);
    if (!s) throw new Bad('Pick a shelf');
    await store.setShelfMark(`done:${s.id}`, at);
  } else if (b.unmove !== undefined) {
    const moves = await store.shelfMoves(new Date(now - 120 * DAY).toISOString());
    const k = b.unmove;
    const mine = typeof k === 'string' ? moves.filter((m) => m.key === k || m.key.startsWith(k + ':')) : [];
    if (!mine.length) throw new Bad('That entry is not there');
    if (mine.some((m) => areaOf(every.find((t) => t.id === m.thing)?.shelf ?? 'packaging') === 'fridge'))
      throw new Bad('Change the tub instead');
    await store.removeShelfMove(k as string);
  } else if (b.thing !== undefined) {
    const raw = (b.thing ?? {}) as Record<string, unknown>;
    const own = every.filter((t) => t.custom && !t.hidden).length;
    if (raw.id !== undefined && !every.some((t) => t.id === raw.id)) throw new Bad('That is not in the store');
    if (raw.id === undefined && own >= MAX_OWN) throw new Bad(`At most ${MAX_OWN} things of your own`);
    const id = (raw.id as string | undefined) ?? `c-${randomBytes(4).toString('hex')}`;
    const r = cleanThing(raw, id, every);
    if ('error' in r) throw new Bad(r.error);
    const was = every.find((t) => t.id === id);
    await store.saveShelfThings([{ ...r, ...(was?.hidden ? { hidden: true } : {}) }]);
  } else if (b.hide !== undefined) {
    const t = every.find((x) => x.id === b.hide);
    if (!t) throw new Bad('That is not in the store');
    if (b.on !== undefined && typeof b.on !== 'boolean') throw new Bad('on must be true or false');
    const hide = b.on !== false;
    const own = every.filter((x) => x.custom && !x.hidden).length;
    if (!hide && t.hidden && t.custom && own >= MAX_OWN) throw new Bad(`At most ${MAX_OWN} things of your own`);
    const pos = hide
      ? t.pos
      : Math.min(999, Math.max(-1, ...shown.filter((x) => x.shelf === t.shelf).map((x) => x.pos)) + 1);
    await store.saveShelfThings([{ ...t, pos, hidden: hide }]);
  } else if (b.order !== undefined) {
    const r = cleanOrder(b.order, shown);
    if ('error' in r) throw new Bad('The shelves changed on another phone. Try again.');
    await store.saveShelfThings(r);
  } else throw new Bad('Nothing to do');
}
