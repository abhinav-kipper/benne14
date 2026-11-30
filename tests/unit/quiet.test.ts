import { describe, expect, it } from 'vitest';
import { isQuiet } from '@/lib/client/poll';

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
