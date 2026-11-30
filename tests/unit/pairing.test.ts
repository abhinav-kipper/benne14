import { describe, expect, it } from 'vitest';
import { PAIRING, pairingFor } from '@/lib/menu';

describe('the drink a dish goes with', () => {
  it('is filter coffee, as it always was', () => {
    for (const dish of ['masala-dosa', 'ghee-podi-thatte-idli', 'a-dish-the-owner-added'])
      expect(pairingFor(dish)).toBe(PAIRING);
    expect(PAIRING).toBe('filter-coffee');
  });
  it('is chai beside the vada and the plain idlis', () => {
    for (const dish of ['medu-vada', 'mallige-idli', 'thatte-idli']) expect(pairingFor(dish)).toBe('masala-tea');
  });
});
