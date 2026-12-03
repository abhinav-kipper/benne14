import { createHash } from 'node:crypto';
import { cleanCode, usable, type DiscountRule } from '@/lib/discounts';
import { itemById, mergeCatalog } from '@/lib/menu';
import { openOffer, priceWithOffers, ruleOf } from '@/lib/offer';
import { cleanName, isCheckoutKey, istDay, storedKey, type OrderType } from '@/lib/orders';
import type { CartLine } from '@/lib/pricing';
import { fail, json, kioskOk, limited, readJson, testPinCheck } from '@/lib/server';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

// A test run's checkout (owner app → System → Technical detail → Test run). The kiosk sends the cart
// here, in place of POST /api/orders, once staff typed their PIN at the pay step. The order is priced
// from the menu like a real one and goes to the kitchen and the TV marked TEST, but no payment is
// asked for and it is kept apart from the real orders (lib/store/testrun.ts): no order number, no
// invoice number, nothing in takings or reports, no phone number, no stamp.
// Needs the kiosk's key AND the staff PIN, and only works while the owner has a test run on.
export async function POST(req: Request) {
  try {
    if (!kioskOk(req)) return json({ error: 'This screen is not set up as the kiosk yet' }, 401);
    // (403, not 401: to the kiosk a 401 means "this tablet is no longer set up")
    const pin = testPinCheck(req);
    if (pin === 'locked') return json({ error: 'Too many wrong PINs. Wait 10 minutes and try again.' }, 429);
    if (pin === 'bad') return json({ error: 'Wrong staff PIN. Tap again to retry.' }, 403);
    if (limited(`test-order:${req.headers.get('x-kiosk-key')}`, 60, 60_000))
      return json({ error: 'Too many orders at once. Wait a moment and try again.' }, 429);
    const b = (await readJson(req)) as {
      key?: unknown;
      type?: unknown;
      name?: unknown;
      lines?: unknown;
      code?: unknown;
      expectTotal?: unknown;
    };
    if (!isCheckoutKey(b.key)) return json({ error: 'Missing checkout key' }, 400);
    if (b.type !== 'dine_in' && b.type !== 'takeaway') return json({ error: 'Pick dine-in or takeaway' }, 400);
    if (!Array.isArray(b.lines) || b.lines.length > 40) return json({ error: 'Bad cart' }, 400);
    const given = (v: unknown) => v != null && v !== '';
    const code = given(b.code) ? cleanCode(b.code) : null;
    if (given(b.code) && !code) return json({ error: 'That code isn’t valid.' }, 400);
    if (b.expectTotal !== undefined && !Number.isSafeInteger(b.expectTotal))
      return json({ error: 'Bad expected total' }, 400);
    const name = cleanName(b.name);
    const store = getStore();
    if (!(await store.testRun()).until) return json({ error: 'The test run has ended. Please start again.' }, 409);

    // Priced as a real order would be: the owner's menu, a typed code or the open offer.
    const [overrides, codes] = await Promise.all([store.getOverrides(), store.listCodes().catch(() => [])]);
    const catalog = mergeCatalog(overrides);
    const out = (b.lines as CartLine[])
      .map((l) => itemById((l as Partial<CartLine> | null)?.itemId ?? '', catalog))
      .find((i) => i?.soldOut);
    if (out) return json({ error: `Sorry, ${out.name} just sold out. Please remove it from your order.` }, 409);
    const found = code ? codes.find((c) => c.code === code) : null;
    const rule: DiscountRule | null = found && usable(found, istDay()) ? ruleOf(found) : null;
    const { priced } = priceWithOffers(b.lines as CartLine[], catalog, rule, openOffer(codes, istDay()), b.type);
    if (b.expectTotal !== undefined && b.expectTotal !== priced.total)
      return json({ error: `Prices just changed: the total is now ₹${priced.total}. Please check your order.` }, 409);
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([b.type, name, code, b.lines]))
      .digest('hex')
      .slice(0, 24);
    const order = await store.placeTestOrder({
      key: storedKey(b.key, fingerprint),
      type: b.type as OrderType,
      customerName: name,
      payMethod: 'upi',
      priced,
    });
    return json(order, 201);
  } catch (e) {
    return fail(e);
  }
}
