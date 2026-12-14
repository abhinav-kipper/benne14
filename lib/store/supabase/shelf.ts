// The store and the fridge in the database (migration 0031, lib/shelf.ts). Before the migration is
// run the lists are empty, the writes refuse with 503, and nothing is ever marked sent (so no
// reminder goes).
import type { Marks, Move, Thing, Tub } from '../../shelf';
import { StoreError } from '../memory';
import { missing, type Db } from './shared';

const check = (error: { code?: string; message: string } | null) => {
  if (missing(error))
    throw new StoreError('The store needs database update 0031_shelf. Run it in Supabase first.', 503);
  if (error) throw new StoreError(error.message, 500);
};
const list = <T>(data: unknown, error: { code?: string; message: string } | null): T[] => {
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return data as T[];
};
const when = (v: string | null) => (v ? new Date(v).toISOString() : null);

type ThingRow = Omit<Thing, 'hidden' | 'custom'> & { hidden: boolean };
export async function listShelfThings(db: Db): Promise<Thing[]> {
  const { data, error } = await db.from('shelf_things').select('id,shelf,name,pic,unit,step,pos,hidden').order('id');
  return list<ThingRow>(data, error).map(({ hidden, ...t }) => ({ ...t, ...(hidden ? { hidden: true } : {}) }));
}
// One statement: a new order of the shelves is saved whole or not at all.
export async function saveShelfThings(db: Db, things: Thing[]) {
  if (!things.length) return;
  const at = new Date().toISOString();
  const { error } = await db.from('shelf_things').upsert(
    things.map((t) => ({
      id: t.id,
      shelf: t.shelf,
      name: t.name,
      pic: t.pic,
      unit: t.unit,
      step: t.step,
      pos: t.pos,
      hidden: !!t.hidden,
      updated_at: at,
    })),
  );
  check(error);
}

type MoveRow = Omit<Move, 'qty'> & { qty: number | string };
// Supabase answers at most 1000 rows to one request: page through, or the newest go missing.
export async function shelfMoves(db: Db, sinceIso: string): Promise<Move[]> {
  const out: Move[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('shelf_moves')
      .select('key,thing,kind,qty,paid,why,by,at')
      .gte('at', sinceIso)
      .order('at')
      .order('key')
      .range(from, from + 999);
    const rows = list<MoveRow>(data, error);
    out.push(...rows.map((r) => ({ ...r, qty: Number(r.qty), at: new Date(r.at).toISOString() })));
    if (rows.length < 1000) return out;
  }
}
export async function addShelfMoves(db: Db, moves: Move[]) {
  if (!moves.length) return;
  const { error } = await db.from('shelf_moves').upsert(moves, { onConflict: 'key', ignoreDuplicates: true });
  check(error);
}
// A change's moves: its key, and `key:…` for each of several. In LIKE `_` stands for any one
// letter, and keys may hold one, so it is escaped.
export async function removeShelfMove(db: Db, key: string) {
  const { error: e1 } = await db.from('shelf_moves').delete().eq('key', key);
  check(e1);
  const { error: e2 } = await db
    .from('shelf_moves')
    .delete()
    .like('key', key.replace(/_/g, '\\_') + ':%');
  check(e2);
}

type TubRow = Omit<Tub, 'qty'> & { qty: number | string };
export async function listTubs(db: Db, sinceIso: string): Promise<Tub[]> {
  const { data, error } = await db
    .from('shelf_tubs')
    .select('id,thing,day,qty,pos,gone,by,at')
    .or(`gone.is.null,gone.gte."${sinceIso}"`)
    .order('at')
    .order('id')
    .limit(500);
  return list<TubRow>(data, error).map((r) => ({
    ...r,
    qty: Number(r.qty),
    gone: when(r.gone),
    at: new Date(r.at).toISOString(),
  }));
}
export async function saveTubs(db: Db, tubs: Tub[]) {
  if (!tubs.length) return;
  const { error } = await db.from('shelf_tubs').upsert(tubs);
  check(error);
}

export async function shelfMarks(db: Db): Promise<Marks> {
  const { data, error } = await db.from('shelf_marks').select('key,value');
  return Object.fromEntries(list<{ key: string; value: string }>(data, error).map((r) => [r.key, r.value]));
}
export async function setShelfMark(db: Db, key: string, value: string) {
  const { error } = await db.from('shelf_marks').upsert({ key, value, at: new Date().toISOString() });
  check(error);
}

// An insert that only the first caller wins: a second (another server, the next run) meets the key.
export async function markShelfSent(db: Db, day: string, kind: string): Promise<boolean> {
  const { error } = await db.from('shelf_sent').insert({ day, kind });
  if (!error) return true;
  if (error.code === '23505' || missing(error)) return false;
  throw new StoreError(error.message, 500);
}
