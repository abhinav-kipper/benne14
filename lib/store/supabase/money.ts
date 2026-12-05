// Money out in the database (migration 0021): purchases, the owner's own items, monthly costs and the
// days nothing was bought; the counts of food left (0026). Before a migration is run its lists are
// empty and its writes refuse with 503.
import type { MonthlyCost, Spend, SpendItem } from '../../money';
import type { StockCount } from '../../stock';
import { StoreError } from '../memory';
import { missing, type Db } from './shared';

const NOT_YET = () => new StoreError('Money needs database update 0021_money. Run it in Supabase first.', 503);
const check = (error: { code?: string; message: string } | null) => {
  if (missing(error)) throw NOT_YET();
  if (error) throw new StoreError(error.message, 500);
};

interface SpendRow {
  trip: string;
  line: number;
  day: string;
  item_id: string;
  name: string;
  kind: Spend['kind'];
  qty: string | number | null;
  unit: Spend['unit'];
  amount: number;
  paid_with: Spend['paidWith'];
  buyer: string | null;
  created_at: string;
}
const fromRow = (r: SpendRow): Spend => ({
  trip: r.trip,
  line: r.line,
  day: r.day,
  itemId: r.item_id,
  name: r.name,
  kind: r.kind,
  qty: r.qty == null ? null : Number(r.qty),
  unit: r.unit,
  amount: r.amount,
  paidWith: r.paid_with,
  buyer: r.buyer,
  at: new Date(r.created_at).toISOString(),
});

export async function listSpends(db: Db, fromDay: string, toDay: string): Promise<Spend[]> {
  const out: Spend[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('spends')
      .select('*')
      .gte('day', fromDay)
      .lte('day', toDay)
      .order('day')
      .order('created_at')
      .order('trip')
      .order('line')
      .range(from, from + 999);
    if (missing(error)) return [];
    if (error) throw new StoreError(error.message, 500);
    out.push(...(data as SpendRow[]).map(fromRow));
    if (data.length < 1000) return out;
  }
}

// One statement for every line, so a trip is saved whole or not at all. A key already saved is
// refused whole (23505) and taken as "already saved": a retry never adds to or mixes with it.
export async function addTrip(db: Db, lines: Spend[]) {
  if (!lines.length) return;
  const at = lines[0].at;
  const { error } = await db.from('spends').insert(
    lines.map((s) => ({
      trip: s.trip,
      line: s.line,
      day: s.day,
      item_id: s.itemId,
      name: s.name,
      kind: s.kind,
      qty: s.qty,
      unit: s.unit,
      amount: s.amount,
      paid_with: s.paidWith,
      buyer: s.buyer,
      created_at: at,
    })),
  );
  if (error?.code === '23505') return;
  check(error);
}

export async function removeTrip(db: Db, trip: string) {
  const { data, error } = await db.from('spends').delete().eq('trip', trip).select('line');
  check(error);
  if (!data?.length) throw new StoreError('No such purchase', 404);
}

export async function listSpendItems(db: Db): Promise<SpendItem[]> {
  const read = (cols: string) => db.from('spend_items').select(cols).order('created_at');
  let r = await read('id,name,kind,unit,hidden');
  if (r.error?.code === '42703') r = await read('id,name,kind,unit'); // before 0022
  if (missing(r.error)) return [];
  if (r.error) throw new StoreError(r.error.message, 500);
  return (r.data as unknown as (SpendItem & { hidden?: boolean })[]).map(({ hidden, ...i }) =>
    hidden ? { ...i, hidden: true } : i,
  );
}

export async function saveSpendItem(db: Db, i: SpendItem) {
  const { error } = await db
    .from('spend_items')
    // `hidden` only when it is said (before 0022 there is no such column, and a new item needs none)
    .upsert({
      id: i.id,
      name: i.name,
      kind: i.kind,
      unit: i.unit,
      ...(i.hidden !== undefined ? { hidden: i.hidden } : {}),
    });
  if (error?.code === '42703' || error?.code === '23514' || error?.code === 'PGRST204')
    throw new StoreError('Changing this needs database update 0022_money_items. Run it in Supabase first.', 503);
  check(error);
}

export async function listMonthlyCosts(db: Db): Promise<MonthlyCost[]> {
  const { data, error } = await db.from('monthly_costs').select('id,name,kind,amount,varies').order('id');
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return data as MonthlyCost[];
}

export async function saveMonthlyCost(db: Db, c: MonthlyCost) {
  const { error } = await db.from('monthly_costs').upsert({
    id: c.id,
    name: c.name,
    kind: c.kind,
    amount: c.amount,
    varies: c.varies,
    updated_at: new Date().toISOString(),
  });
  check(error);
}

export async function removeMonthlyCost(db: Db, id: string) {
  const { data, error } = await db.from('monthly_costs').delete().eq('id', id).select('id');
  check(error);
  if (!data?.length) throw new StoreError('No such monthly cost', 404);
}

export async function listQuietDays(db: Db, fromDay: string, toDay: string): Promise<string[]> {
  const { data, error } = await db
    .from('spend_quiet_days')
    .select('day')
    .gte('day', fromDay)
    .lte('day', toDay)
    .order('day');
  if (missing(error)) return [];
  if (error) throw new StoreError(error.message, 500);
  return (data as { day: string }[]).map((r) => r.day);
}

export async function setQuietDay(db: Db, day: string, on: boolean) {
  const { error } = on
    ? await db.from('spend_quiet_days').upsert({ day }, { onConflict: 'day', ignoreDuplicates: true })
    : await db.from('spend_quiet_days').delete().eq('day', day);
  check(error);
}

const COUNTS_NOT_YET = () =>
  new StoreError('Counting food needs database update 0026_stock_counts. Run it in Supabase first.', 503);

export async function stockCounts(db: Db): Promise<StockCount[]> {
  const out: StockCount[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('stock_counts')
      .select('day,amount')
      .order('day')
      .range(from, from + 999);
    if (missing(error)) return [];
    if (error) throw new StoreError(error.message, 500);
    out.push(...(data as StockCount[]).map((r) => ({ day: r.day, amount: r.amount })));
    if (data.length < 1000) return out;
  }
}

export async function saveStockCount(db: Db, c: StockCount) {
  const { error } = await db
    .from('stock_counts')
    .upsert({ day: c.day, amount: c.amount, updated_at: new Date().toISOString() });
  if (missing(error)) throw COUNTS_NOT_YET();
  if (error) throw new StoreError(error.message, 500);
}

export async function removeStockCount(db: Db, day: string) {
  const { error } = await db.from('stock_counts').delete().eq('day', day);
  if (missing(error)) throw COUNTS_NOT_YET();
  if (error) throw new StoreError(error.message, 500);
}
