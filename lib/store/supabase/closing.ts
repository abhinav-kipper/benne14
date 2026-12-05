// The closing checklist in the database (migration 0027): the owner's changes to the list, each
// night's ticks and the notifications sent. Before the migration is run the lists are empty, the
// writes refuse with 503, and nothing is ever marked sent (so no notification goes).
import type { Line, SentKind, Tick } from '../../closing';
import { StoreError } from '../memory';
import { missing, type Db } from './shared';

const check = (error: { code?: string; message: string } | null) => {
  if (missing(error))
    throw new StoreError('Closing needs database update 0027_closing. Run it in Supabase first.', 503);
  if (error) throw new StoreError(error.message, 500);
};

interface LineRow {
  id: string;
  name: string;
  grp: Line['grp'];
  pos: number;
  hidden: boolean;
}
export async function listClosingLines(db: Db): Promise<Line[]> {
  const { data, error } = await db.from('closing_lines').select('id,name,grp,pos,hidden').order('id');
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as LineRow[]).map((r) => ({
    id: r.id,
    name: r.name,
    grp: r.grp,
    pos: r.pos,
    ...(r.hidden ? { hidden: true } : {}),
  }));
}

// One statement: a new order of the list is saved whole or not at all.
export async function saveClosingLines(db: Db, lines: Line[]) {
  if (!lines.length) return;
  const at = new Date().toISOString();
  const { error } = await db
    .from('closing_lines')
    .upsert(lines.map((l) => ({ id: l.id, name: l.name, grp: l.grp, pos: l.pos, hidden: !!l.hidden, updated_at: at })));
  check(error);
}

export async function closingTicks(db: Db, day: string): Promise<Tick[]> {
  const { data, error } = await db
    .from('closing_ticks')
    .select('line_id,by,at')
    .eq('day', day)
    .order('at')
    .order('line_id');
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as { line_id: string; by: string; at: string }[]).map((r) => ({
    lineId: r.line_id,
    by: r.by,
    at: new Date(r.at).toISOString(),
  }));
}

export async function tickClosing(db: Db, day: string, t: Tick) {
  const { error } = await db
    .from('closing_ticks')
    .upsert({ day, line_id: t.lineId, by: t.by, at: t.at }, { onConflict: 'day,line_id', ignoreDuplicates: true });
  check(error);
}

export async function untickClosing(db: Db, day: string, lineId: string) {
  const { error } = await db.from('closing_ticks').delete().eq('day', day).eq('line_id', lineId);
  check(error);
}

export async function closingSent(db: Db, day: string): Promise<SentKind[]> {
  const { data, error } = await db.from('closing_sent').select('kind').eq('day', day).order('kind');
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as { kind: SentKind }[]).map((r) => r.kind);
}

// An insert that only the first caller wins: a second (another server, the next run) meets the key.
export async function markClosingSent(db: Db, day: string, kind: SentKind): Promise<boolean> {
  const { error } = await db.from('closing_sent').insert({ day, kind });
  if (!error) return true;
  if (error.code === '23505' || missing(error)) return false;
  throw new StoreError(error.message, 500);
}
