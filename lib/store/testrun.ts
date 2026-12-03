// A test run's orders (owner app → System → Technical detail → Test run). They are kept in a place
// of their own, apart from the real orders: nothing that reads orders for takings, reports, invoice
// numbers, order numbers, the customer list or alerts can come across one. Only the kitchen's and
// the TV's live list, and the screens that follow one order by its id, are handed them as well.
import { randomUUID } from 'node:crypto';
import {
  canMove,
  givenOf,
  HANDED_MIN,
  isTestId,
  istDay,
  LIVE,
  TEST_ID,
  testRunOn,
  tickAgainst,
  tickProblem,
  unticked,
  type Order,
  type OrderStatus,
  type PlaceOrderInput,
} from '../orders';
import { StoreError } from './error';

// Where the test orders are kept: a map in memory, two small tables in the database (migration 0023).
export interface TestBackend {
  getUntil(): Promise<string | null>; // when the run switches itself off; null: none, or 0023 not run yet
  setUntil(until: string | null): Promise<void>;
  findByKey(key: string): Promise<Order | null>;
  insert(o: Order, key: string): Promise<void>;
  get(id: string): Promise<Order | null>;
  save(o: Order): Promise<void>;
  listSince(iso: string): Promise<Order[]>; // placed after this moment, oldest first
  countDay(day: string): Promise<number>;
  clearBefore(day: string): Promise<void>; // test orders of earlier days, for good
}

// A test order nobody finished leaves the kitchen and the TV by itself after an hour (a real one stays six).
export const TEST_LIVE_MIN = 60;
const KNOWN_MS = 10_000; // how long one server trusts what it last read about the run

export class TestOrders {
  constructor(private b: TestBackend) {}
  private known: { until: string | null; at: number } | null = null;

  // Is a run on, or was one a moment ago? Asked on every poll of the kitchen and the TV, so the
  // answer is kept for a few seconds, and a failed read is "no": a test run must never be what
  // stops the real orders from showing.
  private async until(): Promise<string | null> {
    if (this.known && Date.now() - this.known.at < KNOWN_MS) return this.known.until;
    let until: string | null = null;
    try {
      until = await this.b.getUntil();
    } catch {
      until = null;
    }
    this.known = { until, at: Date.now() };
    return until;
  }

  async run(): Promise<{ until: string | null; orders: number }> {
    const until = await this.b.getUntil();
    this.known = { until, at: Date.now() };
    return { until: testRunOn(until) ? until : null, orders: until ? await this.b.countDay(istDay()) : 0 };
  }
  async on(): Promise<boolean> {
    return testRunOn(await this.until());
  }
  // Stopping keeps "it ended just now", not "there was none": the test orders still on the kitchen
  // rail stay there until they are done.
  async setRun(to: string | null): Promise<void> {
    const until = to ?? new Date().toISOString();
    await this.b.setUntil(until);
    this.known = { until, at: Date.now() };
    if (to) await this.b.clearBefore(istDay()).catch(() => {}); // yesterday's test orders go when a new run starts
  }

  // A test order is born paid: no QR, no gateway, no invoice number, and a number of its own (T1, T2 …).
  async place(input: PlaceOrderInput): Promise<Order> {
    const before = await this.b.findByKey(input.key);
    if (before) return before;
    if (!testRunOn(await this.b.getUntil())) throw new StoreError('The test run has ended', 409);
    const day = istDay();
    const now = new Date().toISOString();
    const { discountShort: _short, ...priced } = input.priced;
    const order: Order = {
      ...priced,
      discountCode: priced.discountCode ?? null,
      id: TEST_ID + randomUUID().slice(TEST_ID.length),
      token: `T${(await this.b.countDay(day)) + 1}`,
      tokenDay: day,
      type: input.type,
      customerName: input.customerName,
      payMethod: 'upi',
      status: 'new',
      given: [],
      createdAt: now,
      updatedAt: now,
      paidAt: now,
      invoiceNo: null,
      readyAt: null,
      test: true,
    };
    try {
      await this.b.insert(order, input.key);
    } catch (e) {
      const first = await this.b.findByKey(input.key).catch(() => null); // the same tap arrived twice at once
      if (first) return first;
      throw e;
    }
    return order;
  }

  // null: not a test order (the caller then looks among the real ones).
  // Nor is anything that cannot be read just now: a real order is then looked for as always.
  async get(id: string): Promise<Order | null> {
    return isTestId(id) ? this.b.get(id).catch(() => null) : null;
  }

  // The test orders the kitchen and the TV should show now, by the same rule as the real ones.
  async live(): Promise<Order[]> {
    const until = await this.until();
    // no run in the time a test order can stay on screen: nothing to look for
    if (!until || Date.parse(until) < Date.now() - TEST_LIVE_MIN * 60_000) return [];
    try {
      const recent = Date.now() - HANDED_MIN * 60_000;
      const all = await this.b.listSince(new Date(Date.now() - TEST_LIVE_MIN * 60_000).toISOString());
      return all.filter(
        (o) => LIVE.includes(o.status) || (o.status === 'handed_over' && Date.parse(o.updatedAt) > recent),
      );
    } catch {
      return []; // the real orders are shown whatever happens here
    }
  }

  // The kitchen's two moves, by the rules the real orders follow (lib/orders.ts). null: not a test order.
  async setStatus(id: string, to: OrderStatus, from?: OrderStatus): Promise<Order | null> {
    const o = await this.get(id);
    if (!o) return null;
    if (o.status === to) return o;
    if (from && o.status !== from) throw new StoreError(`Order ${o.token} was just changed on another screen`, 409);
    if (!canMove(o.status, to)) throw new StoreError(`Can't move ${o.token} from ${o.status} to ${to}`, 409);
    const now = new Date().toISOString();
    const next: Order = {
      ...o,
      status: to,
      updatedAt: now,
      readyAt: to === 'ready' ? now : to === 'cooking' ? null : o.readyAt,
      given: unticked(o, to) ? [] : o.given,
    };
    await this.b.save(next);
    return next;
  }
  async setGiven(id: string, line: number, count: number, from?: number): Promise<Order | null> {
    const o = await this.get(id);
    if (!o) return null;
    const bad = tickProblem(o, line, count);
    if (bad) throw new StoreError(bad.message, bad.status);
    const seen = tickAgainst(o, line, count, from);
    if (seen === 'stale') throw new StoreError(`Order ${o.token} was just changed on another screen`, 409);
    if (seen === 'same') return o;
    const given = givenOf(o);
    given[line] = count;
    const next: Order = { ...o, given, status: 'cooking', updatedAt: new Date().toISOString() };
    await this.b.save(next);
    return next;
  }
}

export function memoryTestBackend(): TestBackend {
  let until: string | null = null;
  const orders = new Map<string, Order>();
  const keys = new Map<string, string>();
  return {
    getUntil: async () => until,
    setUntil: async (u) => void (until = u),
    findByKey: async (key) => orders.get(keys.get(key) ?? '') ?? null,
    insert: async (o, key) => {
      orders.set(o.id, o);
      keys.set(key, o.id);
    },
    get: async (id) => orders.get(id) ?? null,
    save: async (o) => void orders.set(o.id, o),
    listSince: async (iso) =>
      [...orders.values()].filter((o) => o.createdAt > iso).sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
    countDay: async (day) => [...orders.values()].filter((o) => o.tokenDay === day).length,
    clearBefore: async (day) => {
      for (const [k, id] of keys)
        if ((orders.get(id)?.tokenDay ?? day) < day) {
          orders.delete(id);
          keys.delete(k);
        }
    },
  };
}
