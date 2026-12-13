// The store's server half: the view read from the store (lib/shelf.ts works it out), and the reads
// and writes behind one change. Release 2 adds the reminders here (shelfWatch).
import 'server-only';
import { allThings, storeView, type StoreView } from './shelf';
import type { Store } from './store';

export const MIGRATION = '0031_shelf';
export const MOVES_DAYS = 120; // enough for four weekly counts of the slowest things, and their buys
const DAY = 86_400_000;

export async function shelfView(store: Store, now = Date.now()): Promise<StoreView> {
  const [stored, moves, tubs, marks, applied] = await Promise.all([
    store.listShelfThings(),
    store.shelfMoves(new Date(now - MOVES_DAYS * DAY).toISOString()),
    store.listTubs(new Date(now - DAY).toISOString()),
    store.shelfMarks(),
    store.appliedMigrations(),
  ]);
  return storeView(allThings(stored), moves, tubs, marks, now, store.kind === 'memory' || applied.includes(MIGRATION));
}
