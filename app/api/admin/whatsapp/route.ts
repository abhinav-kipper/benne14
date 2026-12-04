import { adminDenied } from '@/lib/admin';
import { istDay, type AdminEvent } from '@/lib/orders';
import { getStore } from '@/lib/store';
import { BadRequest, fail, json, readJson } from '@/lib/server';
import { waReady, waTally, type WaSettings } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';

// Owner app → Offers → WhatsApp: the two switches, whether the account's keys are set (never the
// keys), and how many messages went in the last 24 hours.
async function answer() {
  const store = getStore();
  const [settings, rows] = await Promise.all([
    store.getWa(),
    store.waRows(new Date(Date.now() - 24 * 3600_000).toISOString()).catch(() => []),
  ]);
  return json({ settings, ready: waReady(), day: waTally(rows) });
}

export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    return await answer();
  } catch (e) {
    return fail(e);
  }
}

// { bill?: boolean, review?: boolean }
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const before = await store.getWa();
    const patch: Partial<WaSettings> = {};
    for (const k of ['bill', 'review'] as const) {
      if (b[k] === undefined) continue;
      if (typeof b[k] !== 'boolean') throw new BadRequest(`${k} must be true or false`);
      patch[k] = b[k];
    }
    if (patch.bill === undefined && patch.review === undefined) throw new BadRequest('Send bill or review');
    const label = { bill: 'Bill on WhatsApp', review: 'Review request on WhatsApp' };
    const events: Omit<AdminEvent, 'at'>[] = (['bill', 'review'] as const)
      .filter((k) => patch[k] !== undefined && patch[k] !== before[k])
      .map((k) => ({
        kind: 'setting',
        subject: label[k],
        before: before[k] ? 'On' : 'Off',
        after: patch[k] ? 'On' : 'Off',
      }));
    // Without the account's keys the kiosk's box cannot change, so the switch cannot go on.
    if ((patch.bill || patch.review) && !waReady())
      return json({ error: 'Set the WhatsApp account’s keys in Vercel first.' }, 409);
    // The first day the bill goes on is the day the kiosk's number box stops meaning "offers"; it never moves after.
    if (patch.bill && !before.since) patch.since = istDay();
    await store.saveWa(patch, events);
    return await answer();
  } catch (e) {
    return fail(e);
  }
}
