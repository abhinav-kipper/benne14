import { after } from 'next/server';
import { closeQr } from '@/lib/gateway';
import { counterNote } from '@/lib/orders';
import { pushToAll } from '@/lib/push';
import { getStore } from '@/lib/store';
import { fail, isOrderId, json, kioskOk, notFound, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// From the kiosk, for an order still showing its UPI QR. It needs the kiosk's key (lib/kioskkey.ts):
// the order's id alone is not enough, because the customer's phone bill carries it too.
//  - "paid": customer tapped "I've paid" → waits for the owner to confirm it in the owner app
//  - "cancel": customer cancelled or the QR expired; also a card or cash order still waiting at the counter
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    if (!kioskOk(req)) return json({ error: 'This screen is not set up as the kiosk' }, 401);
    const { id } = await ctx.params;
    if (!isOrderId(id)) return notFound();
    const { action } = await readJson(req);
    if (action !== 'paid' && action !== 'cancel') return json({ error: 'Bad action' }, 400);
    const store = getStore();
    const order = await store.getOrder(id);
    if (!order) return json({ error: 'Order not found' }, 404);
    // A card or cash order the kiosk is still waiting on (the owner has not said "Paid") can be dropped
    // by the customer too; a UPI order the owner is checking cannot.
    const atCounter = action === 'cancel' && order.status === 'awaiting_cash' && order.payMethod !== 'upi';
    if (order.status !== 'pending_payment' && !atCounter) return json(order); // already handled (e.g. staff confirmed first)
    const next = await store.setStatus(id, action === 'paid' ? 'awaiting_cash' : 'cancelled');
    if (action === 'cancel' && order.payMethod === 'upi') after(() => closeQr(id));
    if (next.status === 'awaiting_cash') after(() => pushToAll(store, counterNote(next)).catch(() => {}));
    return json(next);
  } catch (e) {
    return fail(e);
  }
}
