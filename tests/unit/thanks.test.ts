import { describe, expect, it } from 'vitest';
import { cleared, firstName, greeting, offerLine, swapCode, thanksText, untick, waLink, withTick } from '@/lib/thanks';
import type { DiscountCode } from '@/lib/discounts';

const code = (c: Partial<DiscountCode> = {}): DiscountCode => ({
  code: 'THANKYOU',
  kind: 'percent',
  value: 10,
  minOrder: null,
  maxDiscount: null,
  expiresOn: '2026-12-20',
  active: true,
  auto: false,
  ...c,
});

describe('a thank-you on WhatsApp (lib/thanks.ts)', () => {
  it('opens the chat with the number and the words already typed', () => {
    expect(waLink('9876543210', 'Hi Asha, thank you!\nTeam Benne 14')).toBe(
      'https://wa.me/919876543210?text=Hi%20Asha%2C%20thank%20you!%0ATeam%20Benne%2014',
    );
  });

  it('greets by the first name typed at the kiosk, and "there" without one', () => {
    expect(firstName('rahul kumar')).toBe('Rahul');
    expect(firstName('  ASHA ')).toBe('Asha');
    expect(firstName('Dr. Meena')).toBe('Meena');
    expect(firstName('123')).toBeNull();
    expect(firstName(null)).toBeNull();
    expect(greeting('rahul kumar')).toBe('Hi Rahul,');
    expect(greeting(null)).toBe('Hi there,');
  });

  it('says the offer the way a customer reads it, with its last day', () => {
    expect(offerLine(code(), '2026-12-14')).toBe(
      "As a small thank you, here's 10% off your next visit: just type THANKYOU at the kiosk. It's valid till Sunday, 20 Dec.",
    );
    expect(offerLine(code({ kind: 'flat', value: 50, minOrder: 300, expiresOn: null }), '2026-12-14')).toBe(
      "As a small thank you, here's ₹50 off your next visit on orders of ₹300 or more: just type THANKYOU at the kiosk.",
    );
    expect(offerLine(code({ maxDiscount: 100 }), '2026-12-14')).toContain('10% off (up to ₹100) your next visit');
    expect(offerLine(null, '2026-12-14')).toBe('');
  });

  it('writes the whole message: thanks, the offer, and a warm goodbye', () => {
    const t = thanksText(code(), '2026-12-14');
    expect(t.startsWith('Thank you for coming to Benne 14!')).toBe(true);
    expect(t).toContain('type THANKYOU at the kiosk');
    expect(t.endsWith('See you soon!\nTeam Benne 14')).toBe(true);
    expect(thanksText(null, '2026-12-14')).not.toContain('kiosk');
  });

  it('puts a new code in words the owner changed, and leaves the rest as they wrote it', () => {
    const mine = 'Thanks a lot! Use THANKYOU for a treat.';
    expect(swapCode(mine, 'THANKYOU', 'DIWALI')).toBe('Thanks a lot! Use DIWALI for a treat.');
    expect(swapCode('Use THANKYOUS', 'THANKYOU', 'X')).toBe('Use THANKYOUS'); // a whole code only
    expect(swapCode(mine, null, 'DIWALI')).toBe(mine);
  });

  it("ticks, unticks and clears one code's list, and leaves the other codes' lists alone", () => {
    const at = '2026-12-14T10:00:00.000Z';
    const s0 = { OLD: { '9811111111': at } };
    const s1 = withTick(s0, 'THANKYOU', '9822222222', at);
    expect(s1).toEqual({ OLD: { '9811111111': at }, THANKYOU: { '9822222222': at } });
    const s2 = withTick(s1, 'THANKYOU', '9833333333', at);
    expect(untick(s2, 'THANKYOU', '9822222222')).toEqual({ ...s0, THANKYOU: { '9833333333': at } });
    expect(untick(s0, 'NONE', '9822222222')).toEqual({ ...s0, NONE: {} });
    expect(cleared(s2, 'THANKYOU')).toEqual({ ...s0, THANKYOU: {} });
    expect(s2.THANKYOU).toHaveProperty('9822222222'); // the old list is never changed in place: undo keeps it
  });
});
