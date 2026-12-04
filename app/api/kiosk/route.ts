import { usable } from '@/lib/discounts';
import { openOffer } from '@/lib/offer';
import { stampsOn } from '@/lib/loyalty';
import { istDay } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { WA_OFF, waOnKiosk, waReady } from '@/lib/whatsapp';
import { fail, json, kioskOk, newKioskKey, staffCheck, staffDenied } from '@/lib/server';

export const dynamic = 'force-dynamic';

// What the kiosk's cart asks for, as the owner switched it in the dashboard. Public: it only says
// which fields and ways to pay to show. The code field also needs a code that works today, or it would lead nowhere.
export async function GET(req: Request) {
  try {
    const store = getStore();
    // a test run on? (asked alongside, and never what fails this answer)
    const testing = store.testRunOn().catch(() => false);
    // what the number box is for (never what fails this answer: the box then says what it always said)
    const waSet = waReady() ? store.getWa().catch(() => WA_OFF) : WA_OFF; // no keys: not even asked
    const s = await store.getSettings();
    const wa = waOnKiosk(await waSet, stampsOn(s));
    const today = istDay();
    const all = await store.listCodes();
    const codes = s.codes && all.some((c) => usable(c, today));
    // enrolled: has this tablet been set up as the shop's kiosk? (It sends its key with the request.)
    // stamps: the stamp card shows only while its switch and the number box are both on
    return json({
      codes,
      phone: s.phone,
      cash: s.cash,
      card: s.card,
      stamps: stampsOn(s),
      // the open offer: a code the kiosk shows and applies by itself (works with the code box off too)
      offer: openOffer(all, today),
      enrolled: kioskOk(req),
      // the number box says "Get your bill on WhatsApp" (and that one message follows to ask how it was)
      waBill: s.phone && wa.bill,
      waReview: s.phone && wa.review,
      // a test run is on: the kiosk says so on every screen and places test orders (lib/store/testrun.ts)
      test: await testing,
    });
  } catch (e) {
    return fail(e);
  }
}

// Set this tablet up as the shop's kiosk: staff type the staff PIN once, the tablet gets a key and
// keeps it. Orders are accepted only with a key (POST /api/orders).
export async function POST(req: Request) {
  const pin = staffCheck(req);
  if (pin !== 'ok') return staffDenied(pin);
  return json({ key: newKioskKey() });
}
