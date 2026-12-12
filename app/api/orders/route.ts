import { watchIsDue, watchQuietly } from '@/lib/watch';
import { cleanCode, cleanPhone, usable, type DiscountRule } from '@/lib/discounts';
import { openOffer, priceWithOffers, ruleOf } from '@/lib/offer';
import { sweepIsDue, sweepQuietly, waOnKiosk, waReady } from '@/lib/whatsapp';
import { hasDeal, type CartLine } from '@/lib/pricing';
import { itemById, mergeCatalog } from '@/lib/menu';
import { hasReward, stampsOn } from '@/lib/loyalty';
import { withEarnedReward } from '@/lib/stamps';
import { createHash } from 'node:crypto';
import {
  AUTO_COLLECT_MIN,
  counterNote,
  cleanName,
  dueForCollection,
  isCheckoutKey,
  isPaid,
  istDay,
  storedKey,
  type OrderType,
  type PayMethod,
} from '@/lib/orders';
import { after } from 'next/server';
import { closeQr, ordersToRecheck, recheck } from '@/lib/gateway';
import { getStore } from '@/lib/store';
import { pushToAll } from '@/lib/push';
import {
  fail,
  gatewayOn,
  json,
  kioskOk,
  limited,
  pinSent,
  readJson,
  staffCheck,
  staffDenied,
  timed,
} from '@/lib/server';
import { wallId, wallOrder } from '@/lib/wall';
import { isTestMode } from '@/lib/testmode';

export const dynamic = 'force-dynamic';

// AUTO_COLLECT_S shortens the wait for tests; the shop runs on the 15 minutes in lib/orders.ts.
const autoCollectMs = () => (Number(process.env.AUTO_COLLECT_S) || AUTO_COLLECT_MIN * 60) * 1000;

// Kiosk checkout. The body carries item ids and choices only; prices come from the server's menu.
export const POST = (req: Request) => timed('order.place', () => place(req));
async function place(req: Request) {
  try {
    // Only a tablet staff have set up as the kiosk may place orders (lib/kioskkey.ts), and no screen
    // places more than a very busy counter could: 120 a minute (retries of one order count too).
    if (!kioskOk(req)) return json({ error: 'This screen is not set up as the kiosk yet' }, 401);
    if (limited(`order:${req.headers.get('x-kiosk-key')}`, 120, 60_000))
      return json({ error: 'Too many orders at once. Wait a moment and try again.' }, 429);
    const b = (await readJson(req)) as {
      key?: unknown;
      type?: unknown;
      name?: unknown;
      payMethod?: unknown;
      lines?: unknown;
      code?: unknown;
      phone?: unknown;
      expectTotal?: unknown;
      offers?: unknown;
      bill?: unknown;
      reward?: unknown;
    };
    if (!isCheckoutKey(b.key)) return json({ error: 'Missing checkout key' }, 400);
    if (b.type !== 'dine_in' && b.type !== 'takeaway') return json({ error: 'Pick dine-in or takeaway' }, 400);
    if (b.payMethod !== 'upi' && b.payMethod !== 'card' && b.payMethod !== 'cash')
      return json({ error: 'Pick a payment method' }, 400);
    if (!Array.isArray(b.lines) || b.lines.length > 40) return json({ error: 'Bad cart' }, 400);
    const name = cleanName(b.name);
    // Optional fields: missing or '' is fine, a wrong value is said out loud rather than dropped.
    const given = (v: unknown) => v != null && v !== '';
    const phone = given(b.phone) ? cleanPhone(b.phone) : null;
    if (given(b.phone) && !phone) return json({ error: 'Check the phone number: it needs 10 digits.' }, 400);
    const code = given(b.code) ? cleanCode(b.code) : null;
    if (given(b.code) && !code) return json({ error: 'That code isn’t valid.' }, 400);
    if (
      !isTestMode() &&
      (b.lines as CartLine[]).some((l) => itemById((l as Partial<CartLine> | null)?.itemId ?? '')?.testOnly)
    )
      return json({ error: 'That item is only for testing' }, 400);
    if (b.expectTotal !== undefined && !Number.isSafeInteger(b.expectTotal))
      return json({ error: 'Bad expected total' }, 400);
    // The stamp card's two extras: the offers tick box, and whether the kiosk showed the free dish.
    if (b.offers !== undefined && typeof b.offers !== 'boolean') return json({ error: 'Bad offers choice' }, 400);
    if (b.reward !== undefined && typeof b.reward !== 'boolean') return json({ error: 'Bad reward flag' }, 400);
    // The number was typed under "Get your bill on WhatsApp" (lib/whatsapp.ts).
    if (b.bill !== undefined && typeof b.bill !== 'boolean') return json({ error: 'Bad bill choice' }, 400);
    const store = getStore();

    // Is this a retry? The same key with the same request is: hand back the order already saved,
    // before any check that may have changed since (a dish sold out, a code switched off).
    const fingerprint = createHash('sha256')
      // (the offers tick is part of the request only when ticked, so every request without it keeps
      // the fingerprint it always had)
      .update(
        JSON.stringify([
          b.type,
          b.payMethod,
          name,
          phone,
          code,
          b.lines,
          ...(b.offers === true ? ['offers'] : []),
          ...(b.bill === true ? ['bill'] : []),
        ]),
      )
      .digest('hex')
      .slice(0, 24);
    // (The menu and the owner's switches are asked for in the same breath: they are needed for any
    // new order, and reading them together saves the customer two round trips to the database.)
    // The codes are read for every order: one of them may be the open offer, which comes off with
    // nothing typed (lib/offer.ts). A typed code is found in the same list.
    const [before, overrides, settings, codes] = await Promise.all([
      store.findByCheckout(b.key),
      store.getOverrides(),
      phone || code || b.payMethod !== 'upi' ? store.getSettings() : null,
      // An order with no typed code must never fail because the codes cannot be read: it is then
      // priced with no offer, and if the kiosk had shown one the total check below says so.
      store.listCodes().catch((e) => {
        if (code) throw e;
        return [];
      }),
    ]);
    if (before && before.fingerprint === fingerprint) return json(before.order, 201);

    // Price from the menu as the owner set it (prices, sold out today), never from the request.
    const catalog = mergeCatalog(overrides);
    const out = (b.lines as CartLine[])
      .map((l) => itemById((l as Partial<CartLine> | null)?.itemId ?? '', catalog))
      .find((i) => i?.soldOut);
    if (out) return json({ error: `Sorry, ${out.name} just sold out. Please remove it from your order.` }, 409);
    // Cash and card are each taken only while the owner's switch is on (the kiosk hides the tile; this is the lock).
    if (b.payMethod === 'cash' && !settings!.cash)
      return json({ error: 'Cash is not taken here right now. Please pay by UPI.' }, 409);
    if (b.payMethod === 'card' && !settings!.card)
      return json({ error: 'Cards are not taken here right now. Please pay by UPI.' }, 409);
    // The owner's switches decide what is taken: a code or a number sent while its switch is off is not used.
    const open = openOffer(codes, istDay());
    let rule: DiscountRule | null = null;
    if (code) {
      // (the open offer's own code may be sent even with the code box off: it is on the kiosk for all to see)
      const found = settings!.codes || code === open?.code ? codes.find((c) => c.code === code) : null;
      if (!found || !usable(found, istDay()))
        return json({ error: `Code ${code} is no longer valid. Remove it to continue.` }, 409);
      rule = ruleOf(found);
    }
    // Of the typed code and the open offer the order gets whichever takes more off, never both.
    const { priced } = priceWithOffers(b.lines as CartLine[], catalog, rule, open, b.type);
    // The customer was shown a discount: never charge the full price without saying so.
    // (A typed code short of its minimum is fine when the open offer came off instead.)
    if (rule && !priced.discountCode && hasDeal(priced.lines, catalog))
      return json({ error: `Code ${rule.code} can’t be used with a combo deal. Remove the code to continue.` }, 409);
    if (rule && !priced.discountCode)
      return json(
        { error: `Code ${rule.code} needs an order of ₹${rule.minOrder} or more. Add a dish or remove the code.` },
        409,
      );
    // The kiosk says what total it showed. If the menu or a code changed since, don't charge a
    // different amount without the customer seeing it first.
    if (b.expectTotal !== undefined && b.expectTotal !== priced.total)
      return json({ error: `Prices just changed: the total is now ₹${priced.total}. Please check your order.` }, 409);
    // The stamp card (lib/loyalty.ts), only while the owner has it on and a number was given: a card
    // that has earned its free dish gets it added as a ₹0 line. Nothing that is charged changes, so
    // the total checked above stands. If the card cannot be read, the order goes through without the
    // dish and it stays owed.
    const stamps = !!phone && !!settings && stampsOn(settings);
    let saved = priced;
    if (stamps) saved = await withEarnedReward(store, settings, phone, priced, catalog).catch(() => priced);
    // The customer was shown a free dish: never leave it off without saying so.
    if (b.reward === true && !hasReward(saved))
      return json({ error: 'The free dish can’t be added right now. Please check your order and continue.' }, 409);
    // Same key, different request: the customer changed the order after a checkout whose reply was
    // lost. The earlier order was never shown to them, so it is withdrawn, unless it is already paid.
    if (before) {
      if (isPaid(before.order))
        return json(
          { error: `Order ${before.order.token} was already placed and paid. Please ask at the counter.` },
          409,
        );
      if (before.order.status !== 'cancelled') {
        await store.setStatus(before.order.id, 'cancelled');
        const gone = before.order.id; // its QR, if it had one, must not stay payable
        if (before.order.payMethod === 'upi') after(() => closeQr(gone));
      }
    }
    let order = await store.placeOrder({
      key: storedKey(b.key, fingerprint),
      type: b.type as OrderType,
      customerName: name,
      customerPhone: settings?.phone ? phone : null,
      payMethod: b.payMethod as PayMethod,
      priced: saved,
    });
    // With the card on, offers on WhatsApp are the customer's own tick. Keeping the answer must never fail the order.
    if (stamps && b.offers === true) await store.saveConsent(phone, true).catch(() => {});
    // With the card off, the number box either says "Get offers and discounts" (the kiosk then sends
    // no `offers` at all: typing the number is the yes) or shows a tick box (`offers` is the tick).
    // The yes is written down every time, so the owner's list never has to guess from dates what the
    // box said that day. None of this may fail the order.
    if (phone && settings?.phone && !stamps) {
      if (b.offers === true || (b.bill !== true && b.offers === undefined))
        await store.saveConsent(phone, true).catch(() => {});
      // The bill on WhatsApp: queued now, sent once the order is paid (lib/whatsapp.ts), and only when
      // the kiosk said the number was typed under those words and the owner's switch is on.
      if (b.bill === true && waReady()) {
        const set = await store.getWa().catch(() => null);
        if (set && waOnKiosk(set, false).bill) await store.waQueue(order.id, 'bill', phone).catch(() => {});
      }
    }
    // Test mode: treat cash as paid so the whole flow can be tried without the counter step.
    if (isTestMode() && order.payMethod === 'cash' && order.status === 'awaiting_cash')
      order = await store.setStatus(order.id, 'new');
    // Card or cash: only the owner can say it is paid, so their phone is told an order is waiting.
    if (order.status === 'awaiting_cash') {
      const waiting = order;
      after(() => pushToAll(store, counterNote(waiting)).catch(() => {}));
    }
    return json(order, 201);
  } catch (e) {
    return fail(e);
  }
}

// The page a request says it came from ("/board"), or '' when it does not say.
function pageOf(req: Request): string {
  try {
    return new URL(req.headers.get('referer') ?? '').pathname;
  } catch {
    return '';
  }
}

// Orders for the screens. The full lists carry each order's id, items and amounts, so they are for
// the kitchen and the owner app only and need the staff PIN:
//   (no view)        live orders, for the kitchen and the owner app
//   ?view=today      today's full history, newest first
// The TV has no keyboard for a PIN, so its two lists are open and carry only what the wall shows
// (lib/wall.ts): no real ids, no prices.
//   ?view=board      live orders as the wall shows them
//   ?view=collected  just the last few collected order numbers (the TV's "Collected" row)
// Whichever screen asks for live orders also keeps the shop's housekeeping going (below).
export const GET = (req: Request) => timed('orders.list', () => list(req), true);
async function list(req: Request) {
  try {
    const view = new URL(req.url).searchParams.get('view');
    // A TV still running the code from before its own list existed asks for the plain list with no
    // PIN. It is answered with the wall's list (the same open, harmless one), so a TV that is slow
    // to reload itself for this release keeps showing numbers instead of "reconnecting". It is told
    // apart by the page it says it is on; saying so falsely earns nothing but the wall's list.
    const oldTv = !view && !pinSent(req) && pageOf(req) === '/board';
    const wall = view === 'board' || view === 'collected' || oldTv;
    if (!wall) {
      // A request with no PIN at all is not a guess (a screen still on last week's code, a stranger
      // looking): it is refused without counting towards the wrong-PIN lockout.
      if (!pinSent(req)) return staffDenied('bad');
      const pin = staffCheck(req);
      if (pin !== 'ok') return staffDenied(pin);
    }
    const store = getStore();
    if (view === 'today') return json(await store.listToday());
    if (view === 'collected')
      return json(
        (await store.listCollected(8)).map((o) => ({
          id: wallId(o.id),
          token: o.token,
          auto: o.waited >= autoCollectMs(),
        })),
      );
    const live = await store.listLive();
    // Ready orders nobody handed over move to Collected by themselves (after this answer is sent;
    // the next poll shows it). `from: ready` makes a second screen's poll, or a tap just now, harmless.
    const left = dueForCollection(live, Date.now(), autoCollectMs());
    if (left.length)
      after(() => Promise.all(left.map((o) => store.setStatus(o.id, 'handed_over', 'ready').catch(() => {}))));
    // The same poll keeps the owner's alerts current: the system check runs at most once a minute.
    if (watchIsDue()) after(() => watchQuietly(store));
    // …and sends the WhatsApp messages that are due (a bill for an order just paid, a review request).
    if (sweepIsDue()) after(() => sweepQuietly(store));
    // Payments still open are re-checked with the gateway after this answer is sent, so a customer who
    // pays after the kiosk moved on still gets their order (see lib/gateway.ts).
    if (gatewayOn()) {
      const due = ordersToRecheck(live);
      if (due.length) after(() => recheck(due));
    }
    return json(wall ? live.map(wallOrder) : live);
  } catch (e) {
    return fail(e);
  }
}
