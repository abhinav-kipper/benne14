// The stamp card on the server: reading a number's card from the store, adding the free dish to an
// order that has earned it, and what a bill page may know about its order's card. The rules
// themselves are in lib/loyalty.ts; this file only fetches what they need.
import type { KioskSettings } from './discounts';
import { cardFor, hasReward, MIN_BILL, stampsOn, withReward, type StampCard } from './loyalty';
import type { Catalog } from './menu';
import { counts, istDay, type Order } from './orders';
import type { PricedOrder } from './pricing';
import type { Store } from './store';

type Reads = Pick<Store, 'listByPhone'>;
type Asks = Pick<KioskSettings, 'stamps' | 'phone' | 'stampsSince'>;

const EMPTY: StampCard = { have: 0, rewardDue: false, today: 'none', friend: null, by: null };

export async function cardOf(store: Reads, phone: string, settings: Asks, today = istDay()): Promise<StampCard> {
  if (!stampsOn(settings) || !settings.stampsSince) return EMPTY;
  return cardFor(await store.listByPhone(phone, settings.stampsSince), today, settings.stampsSince);
}

// The order as it will be saved: with the free dish when this number's card has earned it and the
// order qualifies, otherwise exactly as priced. Never changes what is charged.
const HELD_MS = 30 * 60_000;
export async function withEarnedReward<T extends PricedOrder>(
  store: Reads,
  settings: Asks,
  phone: string,
  priced: T,
  catalog: Catalog,
  now = Date.now(),
): Promise<T> {
  if (!stampsOn(settings) || !settings.stampsSince) return priced;
  const orders = await store.listByPhone(phone, settings.stampsSince);
  if (!cardFor(orders, istDay(new Date(now)), settings.stampsSince).rewardDue) return priced;
  // One earned dish, one order: while an order placed in the last half hour and still waiting to be
  // paid already carries it, a second order does not get another (both could then be paid).
  const held = orders.some(
    (o) =>
      (o.status === 'pending_payment' || o.status === 'awaiting_cash') &&
      hasReward(o) &&
      now - Date.parse(o.createdAt) < HELD_MS,
  );
  return held ? priced : withReward(priced, catalog);
}

// What the phone bill is told. Never the number itself, and never another order's id.
export type BillCard =
  | { state: 'off' }
  | { state: 'nophone'; canAttach: boolean }
  | { state: 'card'; have: number; today: StampCard['today']; friend: number | null; scratch: boolean };

export async function billCard(
  store: Pick<Store, 'listByPhone' | 'phoneOf'>,
  settings: Asks,
  order: Order,
  today = istDay(),
): Promise<BillCard> {
  if (!stampsOn(settings) || !counts(order)) return { state: 'off' };
  const phone = await store.phoneOf(order.id);
  // A number can still be given for today's order, when that order is one that earns a stamp.
  if (!phone) return { state: 'nophone', canAttach: canAttach(order, today) };
  const card = await cardOf(store, phone, settings, today);
  // The scratch belongs to the one order that put today's friend (or the free dish) on the card.
  const scratch = card.by === order.id && order.tokenDay === today;
  return { state: 'card', have: card.have, today: card.today, friend: card.friend, scratch };
}

export const canAttach = (order: Order, today = istDay()) =>
  counts(order) && order.tokenDay === today && (order.total >= MIN_BILL || hasReward(order));
