import type { Spend, SpendItem, Tile, Trip, Unit } from './money';
import { tripsOf } from './money';

// What the "What did you buy?" sheet offers before anything is typed: the everyday rows, the bill to
// repeat, and names that look like one being typed (spec screens 1 and 3).

export interface Usual {
  tile: Tile;
}
const USUAL_MAX = 3;
const USUAL_DAYS = 7; // the last days that had any purchase
const USUAL_TIMES = 3; // an item bought on this many of them
const REPEAT_LINES = 4;
const SIMILAR_MIN = 3; // letters typed before "starts with" counts

// Items with no unit (a night's dairy, say) bought on 3 or more of the last 7 days that had any
// purchase, most often first. `spends` are the recent purchases, as for the tiles.
export function usualOf(tiles: Tile[], spends: Spend[]): Usual[] {
  const days = [...new Set(spends.map((s) => s.day))].sort().reverse().slice(0, USUAL_DAYS);
  const inWindow = new Set(days);
  const seen = new Map<string, Set<string>>();
  for (const s of spends) {
    if (!inWindow.has(s.day)) continue;
    const on = seen.get(s.itemId) ?? new Set<string>();
    on.add(s.day);
    seen.set(s.itemId, on);
  }
  return tiles
    .filter((t) => !t.unit && (seen.get(t.id)?.size ?? 0) >= USUAL_TIMES)
    .map((tile, i) => ({ tile, n: seen.get(tile.id)!.size, i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, USUAL_MAX)
    .map(({ tile }) => ({ tile }));
}

// The latest saved bill with 4 or more lines, to open filled in.
export function repeatOf(spends: Spend[]): Trip | null {
  return tripsOf(spends).find((t) => t.lines.length >= REPEAT_LINES) ?? null;
}

const squash = (s: string) =>
  s
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/(.)\1+/g, '$1');

// Names on the list that the typed one may be a slip for: the same letters once spaces and doubled
// letters are dropped, or one starts with the other. Never the exact same name; none that are
// taken off the list.
export function similarTo(name: string, items: SpendItem[]): SpendItem[] {
  const typed = name.trim().toLowerCase();
  const n = squash(typed);
  if (n.length < SIMILAR_MIN) return [];
  return items.filter((i) => {
    if (i.hidden || i.name.trim().toLowerCase() === typed) return false;
    const m = squash(i.name);
    return m === n || m.startsWith(n) || n.startsWith(m);
  });
}

// A quantity moved to the other size of its unit (kg and g, litre and ml), rounded to whole grams
// or millilitres so 1.005 kg is 1005 g, not 1004.9999. Nothing typed stays nothing.
export function swapQty(qty: number | null, to: Unit): number | null {
  if (!qty) return null;
  return to === 'g' || to === 'ml' ? Math.round(qty * 1000) : Math.round(qty) / 1000;
}
