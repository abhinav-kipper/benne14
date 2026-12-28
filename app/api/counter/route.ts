import { waitingAtCounter } from '@/lib/counter';
import { getStore } from '@/lib/store';
import { fail, json, staffCheck, staffDenied, timed } from '@/lib/server';

export const dynamic = 'force-dynamic';

// The staff's counter app (/counter): the card and cash orders waiting at the counter, and nothing
// else (lib/counter.ts). Kitchen (staff) PIN, the owner's chosen key for it; its wrong tries count
// towards the same lockout as the kitchen's.
export const GET = (req: Request) => timed('counter.list', () => list(req), true);
async function list(req: Request) {
  const pin = staffCheck(req);
  if (pin !== 'ok') return staffDenied(pin);
  try {
    return json(waitingAtCounter(await getStore().listLive()));
  } catch (e) {
    return fail(e);
  }
}
