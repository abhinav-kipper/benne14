import { adminDenied } from '@/lib/admin';
import { TEST_RUN_MIN } from '@/lib/orders';
import { clientKey, fail, json, limited, readJson, staffPin } from '@/lib/server';
import { getStore } from '@/lib/store';

export const dynamic = 'force-dynamic';

// Owner app → System → Technical detail → Test run. Owner PIN for both; starting a run also asks for
// the staff PIN (in the body), so it takes two PINs and four taps to stop the kiosk taking real orders.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    return json(await getStore().testRun());
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = (await readJson(req)) as { on?: unknown; pin?: unknown };
    if (typeof b.on !== 'boolean') return json({ error: 'Say on or off' }, 400);
    const store = getStore();
    if (b.on) {
      // a short PIN: ten tries in ten minutes from one address, then wait
      if (limited(`testrun-pin:${clientKey(req)}`, 10, 10 * 60_000))
        return json({ error: 'Too many tries. Wait 10 minutes and try again.' }, 429);
      if (typeof b.pin !== 'string' || !staffPin() || b.pin.trim() !== staffPin())
        return json({ error: 'Wrong PIN. Try again.' }, 403);
      await store.setTestRun(new Date(Date.now() + TEST_RUN_MIN * 60_000).toISOString());
      await store
        .addEvent({ kind: 'setting', subject: 'Test run', before: 'Off', after: `On for ${TEST_RUN_MIN} minutes` })
        .catch(() => {});
    } else {
      await store.setTestRun(null);
      await store.addEvent({ kind: 'setting', subject: 'Test run', before: 'On', after: 'Off' }).catch(() => {});
    }
    return json(await store.testRun());
  } catch (e) {
    return fail(e);
  }
}
