// The store's usual things, and the owner's changes on top (lib/shelf.ts): which shelf each is on,
// its picture and how it is counted, and the checks on what the owner sends to change them.
import {
  areaOf,
  MAX_NAME,
  MAX_STEP,
  PICS,
  SHELVES,
  shelfOf,
  UNITS,
  type ShelfId,
  type Thing,
  type Unit,
} from './shelf';

const T = (shelf: ShelfId, list: [string, string, string, Unit, number][]): Thing[] =>
  list.map(([id, name, pic, unit, step], pos) => ({ id, shelf, name, pic, unit, step, pos }));
export const DEFAULT_THINGS: Thing[] = [
  ...T('packaging', [
    ['bowls', 'Bowls', 'bowls', 'pc', 10],
    ['water-cups', 'Water cups', 'cups', 'pc', 10],
    ['paper-plates', 'Paper plates', 'plates', 'pc', 10],
    ['small-tubs', '50 ml tubs', 'tubs', 'pc', 10],
  ]),
  ...T('cutlery', [
    ['spoons', 'Spoons', 'cutlery', 'pc', 10],
    ['carry-bags', 'Carry bags', 'bags', 'pc', 10],
    ['forks', 'Forks', 'cutlery', 'pc', 10],
    ['tissues', 'Tissues', 'stack', 'pc', 100],
  ]),
  ...T('kitchen', [
    ['ghee', 'Ghee', 'tin', 'g', 500],
    ['oil', 'Oil', 'jerry', 'ml', 1000],
    ['podi', 'Podi', 'podi', 'g', 100],
  ]),
  ...T('dry', [
    ['urad-dal', 'Urad dal', 'sack', 'g', 500],
    ['chana-dal', 'Chana dal', 'sack', 'g', 500],
    ['rice', 'Rice', 'sack', 'g', 1000],
    ['arhar-dal', 'Arhar dal', 'sack', 'g', 1000],
    ['besan', 'Besan', 'sack', 'g', 500],
  ]),
  ...T('spices', [
    ['red-chilli', 'Red chilli', 'jar', 'g', 100],
    ['rai', 'Rai', 'jar', 'g', 100],
    ['imli', 'Imli', 'jar', 'g', 100],
    ['jeera', 'Jeera', 'jar', 'g', 100],
    ['methi', 'Methi', 'jar', 'g', 100],
  ]),
  ...T('batter', [['batter', 'Batter', 'bucket', 'g', 1000]]),
  ...T('chutney', [
    ['coconut-chutney', 'Coconut chutney', 'bucket', 'g', 500],
    ['tomato-chutney', 'Tomato chutney', 'bucket', 'g', 500],
    ['sambar', 'Sambar', 'bucket', 'ml', 1000],
  ]),
  ...T('tea', [
    ['filter-coffee', 'Filter coffee powder', 'jar', 'g', 100],
    ['masala-tea', 'Masala tea powder', 'jar', 'g', 100],
  ]),
];
const isDefault = (id: string) => DEFAULT_THINGS.some((t) => t.id === id);

// The usual things with the owner's changes on top (same id), and the owner's own; in shelf order.
// `all`: those taken off the store too.
export function allThings(stored: Thing[], all = false): Thing[] {
  const byId = new Map(DEFAULT_THINGS.map((t) => [t.id, { ...t }]));
  for (const s of stored) byId.set(s.id, { ...byId.get(s.id), ...s, custom: !isDefault(s.id) || undefined });
  const shelfAt = (t: Thing) => SHELVES.findIndex((s) => s.id === t.shelf);
  const first = (t: Thing) => {
    const i = DEFAULT_THINGS.findIndex((d) => d.id === t.id);
    return i < 0 ? DEFAULT_THINGS.length : i;
  };
  return [...byId.values()]
    .filter((t) => all || !t.hidden)
    .map((t) => {
      const c = { ...t };
      if (!c.custom) delete c.custom;
      if (!c.hidden) delete c.hidden;
      return c;
    })
    .sort((a, b) => shelfAt(a) - shelfAt(b) || a.pos - b.pos || first(a) - first(b) || a.id.localeCompare(b.id));
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : '');
const whole = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
export const DEFAULT_STEP: Record<Unit, number> = { pc: 10, g: 500, ml: 500 };

// { shelf, name, pic, unit, step? } → a thing. `existing`: every thing, those taken off too. A thing
// stays in its area (the store or the fridge); a new one goes at the end of its shelf.
export function cleanThing(b: unknown, id: string, existing: Thing[]): Thing | { error: string } {
  const r = (b ?? {}) as Record<string, unknown>;
  const name = text(r.name);
  if (!name || name.length > MAX_NAME) return { error: `Write the name, up to ${MAX_NAME} letters` };
  const shelf = shelfOf(r.shelf);
  if (!shelf) return { error: 'Pick a shelf' };
  if (typeof r.pic !== 'string' || !(PICS as readonly string[]).includes(r.pic)) return { error: 'Pick a picture' };
  if (typeof r.unit !== 'string' || !UNITS.includes(r.unit as Unit)) return { error: 'Pick how it is counted' };
  const unit = r.unit as Unit;
  if (r.step !== undefined && !whole(r.step, 1, MAX_STEP)) return { error: 'The step must be a whole number' };
  const was = existing.find((t) => t.id === id);
  if (was && areaOf(was.shelf) !== shelf.area) return { error: 'It cannot move between the store and the fridge' };
  const end =
    Math.max(-1, ...existing.filter((t) => t.shelf === shelf.id && !t.hidden && t.id !== id).map((t) => t.pos)) + 1;
  return {
    id,
    shelf: shelf.id,
    name,
    pic: r.pic,
    unit,
    step: (r.step as number | undefined) ?? (was && was.unit === unit ? was.step : DEFAULT_STEP[unit]),
    pos: was && was.shelf === shelf.id ? was.pos : Math.min(end, 999),
    ...(isDefault(id) ? {} : { custom: true }),
  };
}

// [{ shelf, ids }] → the things in their new places: each list is that shelf from the left.
export function cleanOrder(b: unknown, existing: Thing[]): Thing[] | { error: string } {
  if (!Array.isArray(b) || !b.length || b.length > SHELVES.length) return { error: 'Bad order' };
  const seen = new Set<string>();
  const out: Thing[] = [];
  for (const g of b as unknown[]) {
    const r = (g ?? {}) as Record<string, unknown>;
    const shelf = shelfOf(r.shelf);
    if (!shelf || !Array.isArray(r.ids) || r.ids.length > 200) return { error: 'Bad order' };
    for (const [pos, id] of (r.ids as unknown[]).entries()) {
      const t = existing.find((x) => x.id === id);
      if (!t || seen.has(t.id) || areaOf(t.shelf) !== shelf.area) return { error: 'Bad order' };
      seen.add(t.id);
      out.push({ ...t, shelf: shelf.id, pos });
    }
  }
  return out;
}
