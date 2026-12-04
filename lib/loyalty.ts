// The stamp card ("collect the gang"). A customer types their mobile number at the kiosk; each visit
// (one a day, on a bill of ₹150 or more) adds a friend to their card, and on the fifth visit a dish
// is added to the order free. Nothing is stored for it: the card is worked out from the paid orders
// that carry the number. Pure helpers shared by the server (which decides) and the screens (which
// only show what the server will do). tests/unit/loyalty.test.ts walks every case.
import type { KioskSettings } from './discounts';
import { itemById, type Catalog } from './menu';
import { counts, istDay, type Order } from './orders';
import { priceLine, type PricedLine, type PricedOrder } from './pricing';

export const VISITS = 5; // the fifth visit is the free one
export const MIN_BILL = 150; // an order's total (whole rupees) must reach this for the visit to count
export const REWARD_ITEM = 'ghee-podi-benne-dosa';
// The friends collected on visits one to four, in order. Their names and drawings live in components/Gang.tsx.
export const FRIENDS = ['idli', 'vada', 'chutney', 'sambar'] as const;

// The card is on only while the number box is on too: without a number there is no card.
export const stampsOn = (s: Pick<KioskSettings, 'stamps' | 'phone'>) => stampsAvailable() && s.stamps && s.phone;

// The whole stamp card is held back until the owner asks for it (2026-12-01): unless the server is
// started with STAMPS_CARD=1 there is no card anywhere, the owner app shows no switch for it, and the
// switch cannot be set through the API, whatever the database says. To release it: make this return
// true (and drop the variable from the tests' server in playwright.config.ts). Read on the server only.
export const stampsAvailable = () => process.env.STAMPS_CARD === '1';
// The day the card first went on counts only while there is a card. Held back, the kiosk's number box
// has said "Get offers and discounts" all along, whatever day a trial left in the database: read
// without this, every customer since that day showed as "No offers, please" (owner, 2026-12-05).
export const stampsTickSince = (stampsSince: string | null) => (stampsAvailable() ? stampsSince : null);

type CardOrder = Pick<Order, 'id' | 'tokenDay' | 'status' | 'refundedAt' | 'total' | 'lines' | 'createdAt'>;
export const hasReward = (o: { lines: { reward?: true }[] }) => o.lines.some((l) => l.reward === true);

export interface StampCard {
  have: number; // friends on the card: 0 to 4, and 5 on the day the free dish was taken (a full card)
  rewardDue: boolean; // the next order (of ₹150 or more) gets the free dish
  today: 'stamp' | 'reward' | 'none'; // did today add a friend / was the free dish taken today / neither
  friend: number | null; // which place on the card today filled: 0 to 3 a friend, 4 the free dish
  by: string | null; // the order that did it. For the server only: an order's id opens its bill.
}

// The card of one phone number, from its orders (any state, any order; only the ones that count are used).
// `since`: the day the owner first switched the card on. Before that, or with no such day, nothing counts.
export function cardFor(orders: CardOrder[], today: string, since: string | null): StampCard {
  const days = new Map<string, CardOrder[]>();
  for (const o of orders) {
    if (!since || o.tokenDay < since || o.tokenDay > today || !counts(o)) continue;
    if (o.total < MIN_BILL && !hasReward(o)) continue;
    days.set(o.tokenDay, [...(days.get(o.tokenDay) ?? []), o]);
  }
  let s = 0;
  let fourthOn: string | null = null; // the day the fourth friend arrived on the card being filled
  const card: StampCard = { have: 0, rewardDue: false, today: 'none', friend: null, by: null };
  for (const day of [...days.keys()].sort()) {
    const list = days.get(day)!.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const free = list.find(hasReward);
    let kind: StampCard['today'] = 'none';
    if (s === VISITS - 1) {
      // The free dish is owed until an order carries it: a visit where it could not be added changes nothing.
      if (free) {
        s = 0;
        fourthOn = null;
        kind = 'reward';
      }
    } else {
      s += 1;
      kind = 'stamp';
      if (s === VISITS - 1) fourthOn = day;
    }
    if (day !== today || kind === 'none') continue;
    card.today = kind;
    card.friend = kind === 'reward' ? VISITS - 1 : s - 1;
    card.by = (kind === 'reward' ? free! : (list.find((o) => o.total >= MIN_BILL) ?? list[0])).id;
  }
  card.have = card.today === 'reward' ? VISITS : s;
  // The free dish is for the fifth visit: never for a second order on the day of the fourth.
  card.rewardDue = s === VISITS - 1 && fourthOn !== null && fourthOn < today;
  return card;
}

// The free dish as an order line: the dish as it comes (every choice at its default), at ₹0, with no
// packaging charge. null when it is not on the menu or sold out today: it then stays owed.
export function rewardLine(catalog: Catalog): PricedLine | null {
  const item = itemById(REWARD_ITEM, catalog);
  if (!item || item.soldOut) return null;
  const line = priceLine({ itemId: REWARD_ITEM, qty: 1, choices: {}, notes: [] }, catalog);
  return { ...line, unitPrice: 0, lineTotal: 0, reward: true };
}

// A priced order with the free dish added: one more line and one more item, and not a rupee else
// changed (it was priced without it, so no total, tax, discount or packaging moves). The same order
// comes back untouched when the bill is under ₹150, when the dish cannot be made today, or when the
// order already carries it.
export function withReward<T extends PricedOrder>(priced: T, catalog: Catalog): T {
  if (priced.total < MIN_BILL || hasReward(priced)) return priced;
  const line = rewardLine(catalog);
  return line ? { ...priced, lines: [...priced.lines, line], itemCount: priced.itemCount + 1 } : priced;
}

// Did this number agree to offers on WhatsApp? Only a ticked box is ever kept (a yes). With no yes
// kept: a number first seen before the stamp card was switched on agreed, because the number box
// itself then said "for offers"; a number first seen with the card on did not tick its box.
export function agreedToOffers(c: { firstOrderAt: string }, kept: boolean | undefined, stampsSince: string | null) {
  if (kept !== undefined) return kept;
  return !stampsSince || istDay(new Date(c.firstOrderAt)) < stampsSince;
}
