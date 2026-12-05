// The count sheet's slip is a dry run on the server (GET /api/admin/money with countDay and
// countAmount). It must say exactly what saving the count gives, also when the count reshapes the
// days before it: a count on a month's last night, no count the night before that month began, and
// food in the store when it did. The route runs here against its own in-memory store; the owner PIN
// check is waved through (tests/e2e covers it), and the database is never reached.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryStore } from '@/lib/store/memory';
import { istDay } from '@/lib/orders';

let store: MemoryStore;
vi.mock('@/lib/store', async (orig) => ({
  ...(await orig<typeof import('@/lib/store')>()),
  getStore: () => store,
}));
vi.mock('@/lib/admin', async (orig) => ({ ...(await orig<typeof import('@/lib/admin')>()), adminDenied: () => null }));
const { GET, POST } = await import('@/app/api/admin/money/route');

const today = istDay();
// day d of the month `back` months before this one (d = 0: the last day of the month before that)
const m = (back: number, d: number) =>
  new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1 - back, d)).toISOString().slice(0, 10);
const first = m(1, 1);
const last = m(0, 0);
const get = async (q = '') => {
  const r = await GET(new Request(`http://x/api/admin/money?from=${first}&to=${last}${q}`));
  return { status: r.status, body: await r.json() };
};
const post = async (b: object) =>
  (await POST(new Request('http://x/api/admin/money', { method: 'POST', body: JSON.stringify(b) }))).status;
const trip = (key: string, day: string, amount: number, qty: number) => ({
  trip: { key, day, paidWith: 'upi', buyer: null, lines: [{ itemId: 'tea-leaves', qty, unit: 'kg', amount }] },
});

describe('a dry run of a count', () => {
  beforeEach(async () => {
    store = new MemoryStore();
    expect(await post(trip('dry-run-a1', m(2, 20), 3600, 6))).toBe(200);
    expect(await post(trip('dry-run-b1', m(1, 10), 2400, 4))).toBe(200);
  });

  it('gives the figures saving that count gives, even where the count moves the month’s start', async () => {
    const before = (await get()).body;
    expect(before.counts).toEqual([]);
    expect(before.summary.stock.start).toBeGreaterThan(0);
    for (const amount of [0, 300, 2000]) {
      const dry = await get(`&countDay=${last}&countAmount=${amount}`);
      expect(dry.status).toBe(200);
      expect((await get()).body.counts).toEqual([]); // nothing written
      expect(await post({ count: { day: last, amount } })).toBe(200);
      const saved = (await get()).body;
      expect(dry.body.summary).toEqual(saved.summary);
      expect(saved.summary.stock).toMatchObject({ end: amount, endCounted: true });
      expect(await post({ uncount: last })).toBe(200);
    }
    // the count moves the start of the month too: the slip cannot be worked out from the start as it was
    await post({ count: { day: last, amount: 300 } });
    expect((await get()).body.summary.stock.start).not.toBe(before.summary.stock.start);
  });

  it('is refused, in the same words, where saving would be', async () => {
    const too = await get(`&countDay=${last}&countAmount=9999999`);
    expect(too).toEqual({
      status: 400,
      body: { error: 'That is more than everything bought since the last count. Check the figure.' },
    });
    expect((await get(`&countDay=${last}&countAmount=x`)).status).toBe(400);
    expect((await get()).body.counts).toEqual([]);
  });
});
