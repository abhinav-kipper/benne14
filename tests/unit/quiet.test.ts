import { describe, expect, it } from 'vitest';
import { BUSY_MS, isQuiet, paceOf } from '@/lib/client/poll';

const of = (...status: string[]) => status.map((s) => ({ status: s })) as Parameters<typeof isQuiet>[0];

describe('a quiet shop', () => {
  it('is one with nothing being paid for, cooked or waiting', () => {
    expect(isQuiet([])).toBe(true);
    expect(isQuiet(of('handed_over', 'handed_over', 'cancelled'))).toBe(true);
  });
  it('is over with any open order, paid or not', () => {
    for (const s of ['pending_payment', 'awaiting_cash', 'new', 'cooking', 'ready'])
      expect(isQuiet(of('handed_over', s)), s).toBe(false);
  });
});

describe('how long the kitchen and the TV wait before asking again', () => {
  it('is three seconds while an order is open', () => {
    expect(BUSY_MS).toBe(3000);
    expect(paceOf(false, true, BUSY_MS, 15_000)).toBe(3000);
  });
  it('is the quiet pace when none is', () => {
    expect(paceOf(true, true, BUSY_MS, 15_000)).toBe(15_000);
  });
  it('counts a missed answer from a second and a half, busy or quiet, so the retries are the ones it always had', () => {
    expect(paceOf(false, false, BUSY_MS, 15_000)).toBe(1500);
    expect(paceOf(true, false, BUSY_MS, 15_000)).toBe(1500);
  });
  it('is a second and a half while the TV is holding news back', () => {
    expect(paceOf(false, true, BUSY_MS, 15_000, true)).toBe(1500);
  });
});
