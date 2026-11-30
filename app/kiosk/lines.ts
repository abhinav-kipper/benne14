// The cart's lines, kept in step with the menu as the owner changes it. Moved out of Kiosk.tsx as it was.
import { isDishSet, notesFor, type Catalog } from '@/lib/menu';
import type { CartLine } from '@/lib/pricing';
import type { Line } from './screens/shared';

export const sameChoices = (a: CartLine, b: CartLine) =>
  a.itemId === b.itemId &&
  JSON.stringify(a.choices) === JSON.stringify(b.choices) &&
  JSON.stringify([...a.notes].sort()) === JSON.stringify([...b.notes].sort());

// A dish the owner takes off the menu while it sits in a cart simply leaves the cart.
// So does an extra or a kitchen note the owner switches off: the dish stays, without it.
export const stillOffered = (cartLines: Line[], catalog: Catalog): Line[] =>
  cartLines.flatMap((l) => {
    const item = catalog.items.find((i) => i.id === l.itemId);
    if (!item) return [];
    const choices: Line['choices'] = {};
    // When the owner gives a dish its own list of extras, what was picked from the shared set
    // (and a free choice that was a note) moves to the dish's list under the same ids: the
    // customer keeps everything that is still offered.
    const moved = [
      ...Object.entries(l.choices).flatMap(([g, ids]) => (item.groups.includes(g) ? [] : ids)),
      ...l.notes,
    ];
    for (const g of item.groups) {
      const have = new Set(catalog.groups[g].options.map((o) => o.id));
      const picked = isDishSet(g) ? [...(l.choices[g] ?? []), ...moved] : (l.choices[g] ?? []);
      const kept = [...new Set(picked)].filter((id) => have.has(id));
      if (kept.length) choices[g] = kept;
    }
    const allowed = new Set(notesFor(item, catalog).map((n) => n.id));
    const notes = l.notes.filter((id) => allowed.has(id));
    const flat = (c: Line['choices']) =>
      Object.keys(c)
        .sort()
        .map((g) => `${g}:${c[g].join(',')}`)
        .join('|');
    const same = notes.length === l.notes.length && flat(choices) === flat(l.choices);
    return [same ? l : { ...l, choices, notes }];
  });
