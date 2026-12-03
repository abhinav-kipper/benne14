import { describe, expect, it } from 'vitest';
import { codeWords, offerWords } from '@/app/admin/screens/offerWords';

describe('the Offers page says what a code does in one plain line', () => {
  it('names the amount, any cap, and that the minimum counts dishes before GST', () => {
    expect(codeWords({ kind: 'flat', value: 40, minOrder: 400, maxDiscount: null })).toBe(
      '₹40 off when dishes reach ₹400 before GST',
    );
    expect(codeWords({ kind: 'percent', value: 10, minOrder: null, maxDiscount: 50 })).toBe('10% off, up to ₹50');
    expect(codeWords({ kind: 'flat', value: 30, minOrder: null, maxDiscount: null })).toBe('₹30 off');
  });
});

describe("the line about the kiosk's offer", () => {
  const offer = {
    code: 'OPEN40',
    minOrder: 400,
    since: '2026-12-01',
    after: { orders: 4, reached: 2, avgOrder: 0 },
    before: { orders: 3, reached: 1, avgOrder: 0 },
  };
  it('only counts while either side has under ten orders', () => {
    expect(offerWords(offer)).toEqual({
      text: '2 of 4 orders reached ₹400',
      accent: 'since the first order with OPEN40.',
    });
    expect(offerWords({ ...offer, before: null }).text).toBe('2 of 4 orders reached ₹400');
  });
  it('compares once both sides have ten', () => {
    const many = {
      ...offer,
      after: { orders: 20, reached: 8, avgOrder: 0 },
      before: { orders: 40, reached: 4, avgOrder: 0 },
    };
    expect(offerWords(many)).toEqual({
      text: '40% of orders reach ₹400 since the first order with OPEN40.',
      accent: 'Before, 10% did.',
    });
  });
  it('a code with no minimum just says how many orders had it', () => {
    expect(offerWords({ ...offer, minOrder: null })).toEqual({ text: 'OPEN40 came off', accent: '2 orders.' });
  });
});
