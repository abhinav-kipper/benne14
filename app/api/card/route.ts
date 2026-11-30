import { cleanPhone } from '@/lib/discounts';
import { stampsOn } from '@/lib/loyalty';
import { getStore } from '@/lib/store';
import { cardOf } from '@/lib/stamps';
import { fail, json, kioskOk, limited } from '@/lib/server';

export const dynamic = 'force-dynamic';

// A number's stamp card, for the kiosk's cart. Only a tablet set up as the shop's kiosk may ask
// (the kiosk key, as for placing an order): the answer says how often a phone number has eaten
// here, which nobody should be able to look up from outside by typing numbers.
export async function GET(req: Request) {
  try {
    if (!kioskOk(req)) return json({ error: 'This screen is not set up as the kiosk yet' }, 401);
    if (limited(`card:${req.headers.get('x-kiosk-key')}`, 120, 60_000))
      return json({ error: 'Too many requests. Wait a moment and try again.' }, 429);
    const phone = cleanPhone(new URL(req.url).searchParams.get('phone'));
    if (!phone) return json({ error: 'Check the phone number: it needs 10 digits.' }, 400);
    const store = getStore();
    const settings = await store.getSettings();
    if (!stampsOn(settings)) return json({ error: 'The stamp card is off' }, 404);
    const { have, rewardDue, today } = await cardOf(store, phone, settings);
    return json({ have, rewardDue, today });
  } catch (e) {
    return fail(e);
  }
}
