import { describe, expect, it, vi } from 'vitest';
import { counts, isTestId, testRunOn, type Order, type PlaceOrderInput } from '@/lib/orders';
import { priceOrder } from '@/lib/pricing';
import { memoryTestBackend, TestOrders, type TestBackend } from '@/lib/store/testrun';

const priced = priceOrder([{ itemId: 'masala-dosa', qty: 2, choices: {}, notes: [] }]);
let n = 0;
const input = (): PlaceOrderInput => ({
  key: `testrun-${n++}`,
  type: 'dine_in',
  customerName: 'Test',
  payMethod: 'upi',
  priced,
});
const soon = () => new Date(Date.now() + 60_000).toISOString();

describe('a test run', () => {
  it('is on only until its time is up', () => {
    const now = Date.parse('2026-12-03T10:00:00Z');
    expect(testRunOn(null, now)).toBe(false);
    expect(testRunOn('2026-12-03T10:00:01Z', now)).toBe(true);
    expect(testRunOn('2026-12-03T10:00:00Z', now)).toBe(false); // switched itself off
    expect(testRunOn('not a time', now)).toBe(false);
  });
  it('its orders never count as takings, whatever state they are in', () => {
    const o = { status: 'handed_over', refundedAt: null } as Pick<Order, 'status' | 'refundedAt' | 'test'>;
    expect(counts(o)).toBe(true);
    expect(counts({ ...o, test: true })).toBe(false);
  });
  it('places orders only while it is on, marked and numbered apart', async () => {
    const t = new TestOrders(memoryTestBackend());
    await expect(t.place(input())).rejects.toMatchObject({ status: 409 });
    await t.setRun(soon());
    const a = await t.place(input());
    const b = await t.place(input());
    expect([a.token, b.token]).toEqual(['T1', 'T2']);
    expect(a).toMatchObject({ status: 'new', test: true, payMethod: 'upi', invoiceNo: null });
    expect(a.paidAt).not.toBeNull();
    expect(isTestId(a.id)).toBe(true);
    expect(isTestId('14d27fd0-9e5f-4617-aacb-e2a0bea545e8')).toBe(false);
    // a run whose time is up takes no more, without anyone switching it off
    await t.setRun(new Date(Date.now() - 1000).toISOString());
    await expect(t.place(input())).rejects.toMatchObject({ status: 409 });
    expect(await t.on()).toBe(false);
    expect((await t.run()).until).toBeNull();
  });
  it('answers "not mine" for a real order, so the real store is asked', async () => {
    const t = new TestOrders(memoryTestBackend());
    const real = '14d27fd0-9e5f-4617-aacb-e2a0bea545e8';
    expect(await t.get(real)).toBeNull();
    expect(await t.setStatus(real, 'cooking')).toBeNull();
    expect(await t.setGiven(real, 0, 1)).toBeNull();
    expect(await t.setStatus('7e570000-0000-4000-8000-000000000000', 'cooking')).toBeNull(); // looks like one, is not
  });
  it('never gets in the way of the real orders when its own storage fails', async () => {
    const broken: TestBackend = {
      ...memoryTestBackend(),
      getUntil: vi.fn().mockRejectedValue(new Error('down')),
      get: vi.fn().mockRejectedValue(new Error('down')),
      listSince: vi.fn().mockRejectedValue(new Error('down')),
    };
    const t = new TestOrders(broken);
    expect(await t.live()).toEqual([]);
    expect(await t.on()).toBe(false);
    expect(await t.get('7e570000-0000-4000-8000-000000000000')).toBeNull();
  });
  it('asks its storage about the run at most once every few seconds, and for orders only around a run', async () => {
    const b = memoryTestBackend();
    const getUntil = vi.spyOn(b, 'getUntil');
    const listSince = vi.spyOn(b, 'listSince');
    const t = new TestOrders(b);
    for (let i = 0; i < 20; i++) await t.live(); // the kitchen and the TV polling
    expect(getUntil).toHaveBeenCalledTimes(1);
    expect(listSince).not.toHaveBeenCalled(); // no run: the test orders are not even looked for
    await t.setRun(soon());
    const o = await t.place(input());
    expect((await t.live()).map((x) => x.id)).toEqual([o.id]);
    // stopped by the owner: its orders stay on the rail until they are done
    await t.setRun(null);
    expect((await t.live()).map((x) => x.id)).toEqual([o.id]);
    expect(await t.on()).toBe(false);
  });
  it('a test order nobody finished leaves the screens by itself after an hour', async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-12-03T10:00:00Z'));
      const t = new TestOrders(memoryTestBackend());
      await t.setRun('2026-12-03T10:30:00Z');
      const o = await t.place(input());
      vi.setSystemTime(new Date('2026-12-03T10:59:00Z'));
      expect((await t.live()).map((x) => x.id)).toEqual([o.id]);
      vi.setSystemTime(new Date('2026-12-03T11:01:00Z'));
      expect(await t.live()).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('the same tap arriving twice at once places one order', async () => {
    const b = memoryTestBackend();
    const t = new TestOrders(b);
    await t.setRun(soon());
    const first = input();
    const kept = await t.place(first);
    // the second request saw no order yet, then finds the key taken when it saves
    vi.spyOn(b, 'findByKey').mockResolvedValueOnce(null);
    vi.spyOn(b, 'insert').mockRejectedValueOnce(new Error('duplicate key'));
    expect((await t.place(first)).id).toBe(kept.id);
  });
  it('keeps a stopped run’s orders on the kitchen rail', async () => {
    const t = new TestOrders(memoryTestBackend());
    await t.setRun(soon());
    const o = await t.place(input());
    await t.setRun(new Date(Date.now() - 1).toISOString()); // time is up
    expect((await t.live()).map((x) => x.id)).toEqual([o.id]);
    expect((await t.setStatus(o.id, 'cooking'))!.status).toBe('cooking');
  });
});
