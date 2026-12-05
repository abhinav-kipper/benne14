import { randomBytes } from 'node:crypto';
import { adminDenied } from '@/lib/admin';
import { allLines, cleanBy, cleanLine, cleanOrder, isLineId, MAX_LINES, nightOf } from '@/lib/closing';
import { closingView } from '@/lib/closing-load';
import { getStore } from '@/lib/store';
import { fail, json, readJson } from '@/lib/server';

export const dynamic = 'force-dynamic';

// Owner app → Today → Closing (lib/closing.ts, docs/closing.md). Behind the owner PIN: the family
// tick it on their own phones; the workers do not have the app.
export async function GET(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    return json(await closingView(getStore()));
  } catch (e) {
    return fail(e);
  }
}

// { tick: lineId, by, day? }  a line done tonight, by whom (a line already ticked keeps its first tick);
//                             `day` is the night the page shows, refused (409) if a new one has begun
// { untick: lineId, day? }    not done after all
// { line: { id?, name, grp } } a new line on every night's list, or a change to one
// { hide: lineId, on? }       takes a line off the list (on: false puts it back)
// { order: [{ grp, ids }] }   the lines in a new order, moved between Kitchen and Shop too
// Each answers with tonight's list as GET gives it.
export async function POST(req: Request) {
  const denied = adminDenied(req);
  if (denied) return denied;
  try {
    const b = await readJson(req);
    const store = getStore();
    const now = Date.now();
    const day = nightOf(now);
    const stored = await store.listClosingLines();
    const every = allLines(stored, true);
    const find = (id: unknown) => (isLineId(id) ? every.find((l) => l.id === id) : undefined);
    const ownLines = every.filter((l) => l.custom && !l.hidden).length; // deleted ones do not count
    // a tick from a page still showing last night's list (open across 6 am) is not put on tonight's
    if (b.day !== undefined && (b.tick !== undefined || b.untick !== undefined)) {
      if (typeof b.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(b.day))
        return json({ error: 'day must be YYYY-MM-DD' }, 400);
      if (b.day !== day) return json({ error: 'A new night has started. Try again on its list.' }, 409);
    }

    if (b.tick !== undefined) {
      const line = find(b.tick);
      if (!line || line.hidden) return json({ error: 'That line is not on the list' }, 400);
      const by = cleanBy(b.by);
      if (!by) return json({ error: 'Say who is ticking, up to 24 letters' }, 400);
      await store.tickClosing(day, { lineId: line.id, by, at: new Date(now).toISOString() });
    } else if (b.untick !== undefined) {
      if (!find(b.untick)) return json({ error: 'That line is not on the list' }, 400);
      await store.untickClosing(day, b.untick as string);
    } else if (b.line !== undefined) {
      const raw = (b.line ?? {}) as Record<string, unknown>;
      if (raw.id !== undefined && !find(raw.id)) return json({ error: 'That line is not on the list' }, 400);
      if (raw.id === undefined && ownLines >= MAX_LINES)
        return json({ error: `At most ${MAX_LINES} lines of your own` }, 400);
      const id = (raw.id as string | undefined) ?? `c-${randomBytes(4).toString('hex')}`;
      const r = cleanLine(raw, id, every);
      if ('error' in r) return json({ error: r.error }, 400);
      await store.saveClosingLines([r]);
    } else if (b.hide !== undefined) {
      const line = find(b.hide);
      if (!line) return json({ error: 'That line is not on the list' }, 400);
      if (b.on !== undefined && typeof b.on !== 'boolean') return json({ error: 'on must be true or false' }, 400);
      const hide = b.on !== false;
      if (!hide && line.hidden && line.custom && ownLines >= MAX_LINES)
        return json({ error: `At most ${MAX_LINES} lines of your own` }, 400);
      // put back at the end of its group, where it is seen
      const pos = hide ? line.pos : Math.max(-1, ...every.filter((l) => l.grp === line.grp).map((l) => l.pos)) + 1;
      await store.saveClosingLines([{ ...line, pos, hidden: hide }]);
    } else if (b.order !== undefined) {
      const r = cleanOrder(b.order, every);
      if ('error' in r) return json({ error: 'The list changed on another phone. Try again.' }, 400);
      await store.saveClosingLines(r);
    } else return json({ error: 'Nothing to do' }, 400);

    return json(await closingView(store, now));
  } catch (e) {
    return fail(e);
  }
}
