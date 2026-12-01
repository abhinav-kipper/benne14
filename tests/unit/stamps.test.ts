import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, type KioskSettings } from '@/lib/discounts';
import { hasReward, MIN_BILL, REWARD_ITEM } from '@/lib/loyalty';
import { BASE_CATALOG, mergeCatalog } from '@/lib/menu';
import { istDay } from '@/lib/orders';
import { priceOrder, type CartLine } from '@/lib/pricing';
import { billCard, cardOf, withEarnedReward } from '@/lib/stamps';
import { MemoryStore } from '@/lib/store/memory';

// The card is held back unless the server says otherwise (lib/loyalty.ts): these tests try it switched on.
process.env.STAMPS_CARD = '1';

// The stamp card over several days, on the in-memory store: the clock is moved a day at a time and
// each visit goes through the same steps the order route takes (price, add the earned dish, place).
// A store made here, never the shared one: nothing in this file can reach a real database.
const PHONE = '9876543210';
const ON: KioskSettings = { ...DEFAULT_SETTINGS, stamps: true, stampsSince: '2026-12-01' };
const DOSA: CartLine[] = [{ itemId: 'masala-dosa', qty: 1, choices: {}, notes: [] }];
const COFFEE: CartLine[] = [{ itemId: 'filter-coffee', qty: 1, choices: {}, notes: [] }];

let store: MemoryStore;
let k = 0;
const onDay = (d: number, hour = 7) =>
  vi.setSystemTime(new Date(`2026-12-${String(d).padStart(2, '0')}T0${hour}:00:00Z`));
async function visit(cart = DOSA, o: { phone?: string | null; pay?: boolean; catalog?: typeof BASE_CATALOG } = {}) {
  const phone = o.phone === undefined ? PHONE : o.phone;
  const catalog = o.catalog ?? BASE_CATALOG;
  const priced = priceOrder(cart, catalog, null, 'dine_in');
  const saved = phone ? await withEarnedReward(store, ON, phone, priced, catalog) : priced;
  const order = await store.placeOrder({
    key: `stamps-${k++}`,
    type: 'dine_in',
    customerName: null,
    customerPhone: phone,
    payMethod: 'upi',
    priced: saved,
  });
  return o.pay === false ? order : store.setStatus(order.id, 'new');
}

beforeEach(() => {
  vi.useFakeTimers();
  store = new MemoryStore();
});
afterEach(() => vi.useRealTimers());

describe('the stamp card across visits (store + rules)', () => {
  it('four visits fill the card, the fifth order carries the free dish at no charge, the sixth starts again', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      const o = await visit();
      expect(hasReward(o)).toBe(false);
      expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: d, today: 'stamp', rewardDue: false });
    }
    onDay(5);
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 4, today: 'none', rewardDue: true });
    const plain = priceOrder(DOSA, BASE_CATALOG, null, 'dine_in');
    const fifth = await visit();
    expect(fifth.lines.at(-1)).toMatchObject({ itemId: REWARD_ITEM, unitPrice: 0, lineTotal: 0, reward: true });
    expect(fifth).toMatchObject({
      total: plain.total,
      subtotal: plain.subtotal,
      cgst: plain.cgst,
      sgst: plain.sgst,
      roundOff: plain.roundOff,
      itemCount: plain.itemCount + 1,
    });
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 5, today: 'reward', friend: 4, rewardDue: false });
    // a second order on the day the dish was taken gets no second one
    expect(hasReward(await visit())).toBe(false);
    onDay(6);
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 0, rewardDue: false });
    expect(hasReward(await visit())).toBe(false);
    expect((await cardOf(store, PHONE, ON)).have).toBe(1);
  });

  it('a second order on the day of the fourth stamp gets no free dish; the next day does', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(4, 9);
    expect(hasReward(await visit())).toBe(false);
    onDay(5);
    expect(hasReward(await visit())).toBe(true);
  });

  it('the free dish waits when the bill is under the minimum or the dish is sold out, and is given on the next order that can carry it', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    const small = await visit(COFFEE);
    expect(small.total).toBeLessThan(MIN_BILL);
    expect(hasReward(small)).toBe(false);
    const soldOut = mergeCatalog({ items: { [REWARD_ITEM]: { soldOut: true } }, options: {} });
    expect(hasReward(await visit(DOSA, { catalog: soldOut }))).toBe(false);
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 4, rewardDue: true }); // still owed, the same day
    expect(hasReward(await visit())).toBe(true); // back on the menu: this order carries it
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 5, today: 'reward' });
  });

  it('an unpaid order earns nothing, and a free dish on an order never paid for is still owed', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    const unpaid = await visit(DOSA, { pay: false });
    expect(hasReward(unpaid)).toBe(true);
    expect(await cardOf(store, PHONE, ON)).toMatchObject({ have: 4, rewardDue: true });
    await store.setStatus(unpaid.id, 'cancelled');
    expect(hasReward(await visit())).toBe(true);
  });

  it('one number’s visits never count for another, and nothing counts while the card is off', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    expect(hasReward(await visit(DOSA, { phone: '9123456780' }))).toBe(false);
    expect(await cardOf(store, '9123456780', ON)).toMatchObject({ have: 1, rewardDue: false });
    for (const off of [
      { ...ON, stamps: false },
      { ...ON, phone: false },
      { ...ON, stampsSince: null },
    ]) {
      expect(await cardOf(store, PHONE, off)).toMatchObject({ have: 0, rewardDue: false, today: 'none' });
      const priced = priceOrder(DOSA);
      expect(await withEarnedReward(store, off, PHONE, priced, BASE_CATALOG)).toBe(priced);
    }
  });

  it('orders from before the day the card was switched on do not count', async () => {
    vi.setSystemTime(new Date('2026-11-29T07:00:00Z'));
    await visit();
    vi.setSystemTime(new Date('2026-11-30T07:00:00Z'));
    await visit();
    onDay(1);
    await visit();
    expect((await cardOf(store, PHONE, ON)).have).toBe(1);
  });
});

describe('what the phone bill is told about its order’s card', () => {
  it('nothing while the card is off or the order is not paid; never the number', async () => {
    onDay(1);
    const unpaid = await visit(DOSA, { pay: false });
    expect(await billCard(store, ON, unpaid)).toEqual({ state: 'off' });
    const paid = await store.setStatus(unpaid.id, 'new');
    expect(await billCard(store, { ...ON, stamps: false }, paid)).toEqual({ state: 'off' });
    expect(await billCard(store, { ...ON, phone: false }, paid)).toEqual({ state: 'off' });
    const told = await billCard(store, ON, paid);
    expect(told).toEqual({ state: 'card', have: 1, today: 'stamp', friend: 0, scratch: true });
    expect(JSON.stringify(told)).not.toContain(PHONE);
    await store.refund(paid.id, 'Wrong order');
    expect(await billCard(store, ON, (await store.getOrder(paid.id))!)).toEqual({ state: 'off' });
  });

  it('the scratch belongs to the one order that earned today’s friend, today only', async () => {
    onDay(1);
    const first = await visit();
    const second = await visit();
    expect(await billCard(store, ON, first)).toMatchObject({ state: 'card', have: 1, friend: 0, scratch: true });
    expect(await billCard(store, ON, second)).toMatchObject({ state: 'card', have: 1, scratch: false });
    onDay(2);
    expect(await billCard(store, ON, first)).toEqual({
      state: 'card',
      have: 1,
      today: 'none',
      friend: null,
      scratch: false,
    });
  });

  it('an order under the minimum bill has a card but nothing to scratch', async () => {
    onDay(1);
    const small = await visit(COFFEE);
    expect(await billCard(store, ON, small)).toEqual({
      state: 'card',
      have: 0,
      today: 'none',
      friend: null,
      scratch: false,
    });
  });

  it('the order that carries the free dish scratches to a full card', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    const fifth = await visit();
    expect(await billCard(store, ON, fifth)).toEqual({
      state: 'card',
      have: 5,
      today: 'reward',
      friend: 4,
      scratch: true,
    });
  });

  it('an order without a number can be given one today, if it is big enough to earn a stamp; then it scratches', async () => {
    onDay(1);
    const o = await visit(DOSA, { phone: null });
    expect(istDay()).toBe(o.tokenDay);
    expect(await billCard(store, ON, o)).toEqual({ state: 'nophone', canAttach: true });
    expect(await billCard(store, ON, await visit(COFFEE, { phone: null }))).toEqual({
      state: 'nophone',
      canAttach: false,
    });
    await store.setPhone(o.id, PHONE);
    expect(await billCard(store, ON, o)).toEqual({ state: 'card', have: 1, today: 'stamp', friend: 0, scratch: true });
    onDay(2);
    const old = await billCard(store, ON, (await visit(DOSA, { phone: null }))!);
    expect(old).toEqual({ state: 'nophone', canAttach: true });
    onDay(3); // yesterday's order: too late to give a number
    const yesterdays = (await store.listRange('2026-12-02', '2026-12-02'))[0];
    expect(await billCard(store, ON, yesterdays)).toEqual({ state: 'nophone', canAttach: false });
  });
  it('one earned dish goes on one order: a second order while the first is still unpaid gets none', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    const first = await visit(DOSA, { pay: false }); // a QR left open
    expect(hasReward(first)).toBe(true);
    const second = await visit(DOSA, { pay: false });
    expect(hasReward(second)).toBe(false);
    // the first is cancelled: the dish is free to go on the next order
    await store.setStatus(first.id, 'cancelled');
    expect(hasReward(await visit(DOSA, { pay: false }))).toBe(true);
  });

  it('an unpaid order from more than half an hour ago no longer holds the dish', async () => {
    for (let d = 1; d <= 4; d++) {
      onDay(d);
      await visit();
    }
    onDay(5);
    expect(hasReward(await visit(DOSA, { pay: false }))).toBe(true); // abandoned, never cancelled
    vi.setSystemTime(new Date('2026-12-05T07:31:00Z'));
    expect(hasReward(await visit())).toBe(true);
  });
});
