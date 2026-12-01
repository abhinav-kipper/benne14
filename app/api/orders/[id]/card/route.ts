import { cleanPhone } from '@/lib/discounts';
import { stampsAvailable, stampsOn } from '@/lib/loyalty';
import { getStore } from '@/lib/store';
import { billCard, canAttach } from '@/lib/stamps';
import { clientKey, fail, isOrderId, json, limited, notFound, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// The stamp card as the phone bill shows it. Open, like the bill itself: the id is an unguessable
// uuid, and whoever holds it is the customer. The answer never carries the phone number. Both are
// rate-limited per address, so the pair cannot be used to try numbers or ids in bulk.
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    if (limited(`billcard:${clientKey(req)}`, 120, 60_000)) return json({ error: 'Too many requests' }, 429);
    const store = getStore();
    // While the card is held back (lib/loyalty.ts) only the order is looked up, to tell a real bill from none.
    const held = !stampsAvailable();
    const [order, settings] = await Promise.all([store.getOrder(id), held ? null : store.getSettings()]);
    if (!order) return notFound();
    if (!settings) return json({ state: 'off' });
    return json(await billCard(store, settings, order));
  } catch (e) {
    return fail(e);
  }
}

// { phone, offers }: the customer gives a number for today's paid order that has none, so the visit
// goes on their card. Only then: an order that already has a number keeps it (409).
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    if (limited(`keepcard:${clientKey(req)}`, 20, 60_000))
      return json({ error: 'Too many tries. Wait a minute.' }, 429);
    const b = await readJson(req);
    const phone = cleanPhone(b.phone);
    if (!phone) return json({ error: 'Check the phone number: it needs 10 digits.' }, 400);
    if (b.offers !== undefined && typeof b.offers !== 'boolean') return json({ error: 'Bad offers choice' }, 400);
    const store = getStore();
    const [order, settings] = await Promise.all([store.getOrder(id), store.getSettings()]);
    if (!order) return notFound();
    if (!stampsOn(settings) || !canAttach(order)) return json({ error: 'A number can’t be added to this order.' }, 409);
    await store.setPhone(id, phone); // 409 when it already has one
    if (b.offers === true) await store.saveConsent(phone, true).catch(() => {}); // never what fails the card
    return json(await billCard(store, settings, order));
  } catch (e) {
    return fail(e);
  }
}
