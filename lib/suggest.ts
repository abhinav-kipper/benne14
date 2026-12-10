// "Anything else?" in the cart: what to offer next to this order. Pure, so the same rule can be tested.
import { TEST_CAT, type Catalog, type MenuItem } from './menu';

// What an order is most likely missing, in the order to offer it: a drink, then a side, then a dosa,
// then the sections the owner added (sweets and the like), in the menu's own order.
const OFFER_FIRST: MenuItem['cat'][] = ['drinks', 'idli', 'dosa'];
const offerOrder = (catalog: Catalog) =>
  [...OFFER_FIRST, ...catalog.cats.map((c) => c.id).filter((c) => c !== TEST_CAT && !OFFER_FIRST.includes(c))].filter(
    (id) => !catalog.cats.find((c) => c.id === id)?.deal,
  ); // never a combo or deal: the customer picks those

// Up to `n` dishes that are not in the order and not sold out. Sections the order has nothing from
// come first, one dish from each in turn, so a dosa order is offered a coffee and a vada rather than
// three more dosas. Within a section the shop's best sellers come first (`popular`: item ids, best
// first), then the menu's own order.
export function suggestFor(inCart: string[], catalog: Catalog, popular: string[] = [], n = 3): MenuItem[] {
  const have = new Set(inCart);
  const rank = (id: string) => {
    const i = popular.indexOf(id);
    return i < 0 ? popular.length : i;
  };
  const order = offerOrder(catalog);
  const free = catalog.items.filter((i) => !i.testOnly && !i.soldOut && !have.has(i.id) && order.includes(i.cat));
  const catsInCart = new Set(catalog.items.filter((i) => have.has(i.id)).map((i) => i.cat));
  const lists = (cats: MenuItem['cat'][]) =>
    cats.map((c) => free.filter((i) => i.cat === c).sort((a, b) => rank(a.id) - rank(b.id))).filter((l) => l.length);
  const out: MenuItem[] = [];
  // first everything the order has nothing from, section by section in turn; only then more of the same
  for (const sections of [
    lists(order.filter((c) => !catsInCart.has(c))),
    lists(order.filter((c) => catsInCart.has(c))),
  ])
    for (let round = 0; out.length < n && sections.some((s) => s[round]); round++)
      for (const s of sections) if (s[round] && out.length < n) out.push(s[round]);
  return out;
}

// The open offer's row (app/kiosk/screens/OfferTrail.tsx): the same dishes in the same order, except
// that up to `lead` dishes which reach the offer in one tap (`short`: rupees still to add) come first.
// An order ₹191 short is shown a dosa before a ₹49 tea; one ₹40 short sees the usual drink and side,
// since those get there too.
export function topUpFor(
  inCart: string[],
  catalog: Catalog,
  popular: string[],
  short: number,
  n = ROW,
  lead = 3,
): MenuItem[] {
  const all = suggestFor(inCart, catalog, popular, catalog.items.length);
  const first = all.filter((i) => i.price >= short).slice(0, lead);
  return [...first, ...all.filter((i) => !first.includes(i))].slice(0, n);
}

// How many dishes a row of suggestions holds on the kiosk: the first few show, the rest are a swipe away.
export const ROW = 9;

// Item ids by how many were sold, best first (paid orders; the caller picks the period).
export function bestSellers(orders: { lines: { itemId: string; qty: number }[] }[]): string[] {
  const sold = new Map<string, number>();
  for (const o of orders) for (const l of o.lines) sold.set(l.itemId, (sold.get(l.itemId) ?? 0) + l.qty);
  return [...sold.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([id]) => id);
}
