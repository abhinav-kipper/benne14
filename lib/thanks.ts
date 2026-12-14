// A thank-you on WhatsApp from the owner's own phone (owner app → Offers → Customers → Say thank
// you). Nothing is sent by the app: each button opens WhatsApp on that customer's chat with the
// words typed, and the owner presses Send. Only the owner app reads this file.
import type { DiscountCode } from './discounts';

export const SIGN_OFF = 'See you soon!\nTeam Benne 14';

// wa.me wants the number with India's 91 in front and nothing else; the text goes in encoded.
export const waLink = (phone: string, text: string) => `https://wa.me/91${phone}?text=${encodeURIComponent(text)}`;

// The first word of the name typed at the kiosk that is a name: "rahul kumar" → "Rahul".
const TITLES = new Set(['mr', 'mrs', 'ms', 'dr', 'miss']);
export function firstName(name: string | null | undefined): string | null {
  for (const w of (name ?? '').split(/[\s.,]+/)) {
    const letters = w.replace(/[^\p{L}]/gu, '');
    if (letters.length < 2 || TITLES.has(letters.toLowerCase())) continue;
    return letters[0].toUpperCase() + letters.slice(1, 20).toLowerCase();
  }
  return null;
}
export const greeting = (name: string | null | undefined) => `Hi ${firstName(name) ?? 'there'},`;

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayWords = (day: string) => {
  const d = new Date(day + 'T00:00:00Z');
  return `${DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
};

// The offer as a customer reads it. `today` keeps a code that has ended from promising a day gone by.
export function offerLine(c: DiscountCode | null, today: string): string {
  if (!c) return '';
  const off = c.kind === 'percent' ? `${c.value}% off` : `₹${c.value} off`;
  const cap = c.kind === 'percent' && c.maxDiscount ? ` (up to ₹${c.maxDiscount})` : '';
  const min = c.minOrder ? ` on orders of ₹${c.minOrder} or more` : '';
  const till = c.expiresOn && c.expiresOn >= today ? ` It's valid till ${dayWords(c.expiresOn)}.` : '';
  return `As a small thank you, here's ${off}${cap} your next visit${min}: just type ${c.code} at the kiosk.${till}`;
}

// The suggested words, after "Hi Rahul," which each customer gets with their own name.
export function thanksText(c: DiscountCode | null, today: string): string {
  const offer = offerLine(c, today);
  return ['Thank you for coming to Benne 14! It really means a lot to us.', offer, SIGN_OFF]
    .filter(Boolean)
    .join('\n\n');
}

// The whole message for one customer.
export const messageFor = (name: string | null | undefined, body: string) => `${greeting(name)}\n${body.trim()}`;

// Another code picked after the owner changed the words: put the new code where the old one was.
export function swapCode(text: string, from: string | null, to: string): string {
  if (!from) return text;
  return text.replace(new RegExp(`\\b${from}\\b`, 'g'), to);
}

// Who has been thanked, kept on the owner's phone: code ("-" for none) → phone → when it was ticked.
// Each change makes a new list and leaves the old one as it was, so an Undo can put it back.
export type Sent = Record<string, Record<string, string>>;
export const withTick = (s: Sent, code: string, phone: string, at: string): Sent => ({
  ...s,
  [code]: { ...s[code], [phone]: at },
});
export function untick(s: Sent, code: string, phone: string): Sent {
  const rest = { ...s[code] };
  delete rest[phone];
  return { ...s, [code]: rest };
}
export const cleared = (s: Sent, code: string): Sent => ({ ...s, [code]: {} });
