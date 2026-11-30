'use client';
// One dish: extras, kitchen notes, the filter-coffee pairing and quantity.
import { useState } from 'react';
import { useCatalog } from '@/components/Catalog';
import { PAIRINGS, itemById, notesFor } from '@/lib/menu';
import { priceLine, type CartLine } from '@/lib/pricing';
import { Photo, type Line } from './shared';

export function ItemSheet({
  itemId,
  editing,
  inCart,
  onClose,
  onAdd,
}: {
  itemId: string;
  editing?: Line;
  inCart: string[]; // item ids already in the order: a drink in it is not offered again
  onClose: () => void;
  onAdd: (l: CartLine, drinks: Record<string, number>) => void;
}) {
  const catalog = useCatalog();
  const item = itemById(itemId, catalog)!;
  const [qty, setQty] = useState(editing?.qty ?? 1);
  const [picked, setChoices] = useState<Record<string, string[]>>(() => {
    if (editing) return editing.choices;
    const c: Record<string, string[]> = {};
    for (const g of item.groups) if (catalog.groups[g].kind === 'one') c[g] = [catalog.groups[g].defaultId!];
    return c;
  });
  const [noted, setNotes] = useState<string[]>(editing?.notes ?? []);
  // Only what this dish still offers: the menu can change while the sheet is open.
  const choices: Record<string, string[]> = {};
  for (const g of item.groups) {
    const kept = (picked[g] ?? []).filter((id) => catalog.groups[g].options.some((o) => o.id === id));
    if (kept.length) choices[g] = kept;
    else if (catalog.groups[g].kind === 'one') choices[g] = [catalog.groups[g].defaultId!];
  }
  const notes = noted.filter((id) => notesFor(item, catalog).some((n) => n.id === id));
  // "Goes well with": the drinks a food dish is offered, each counted on its own. How many dosas and
  // how many coffees are two separate numbers, as a family orders them.
  const [drinks, setDrinks] = useState<Record<string, number>>({});
  const line: CartLine = { itemId, qty, choices, notes };
  const pairings =
    item.cat === 'drinks' || editing
      ? []
      : PAIRINGS.map((id) => itemById(id, catalog)).filter(
          (d): d is NonNullable<typeof d> => !!d && !d.soldOut && !inCart.includes(d.id), // hidden by the owner: undefined
        );
  const wanted: Record<string, number> = {};
  for (const d of pairings) if (drinks[d.id]) wanted[d.id] = drinks[d.id];
  const total = priceLine(line, catalog).lineTotal + pairings.reduce((a, d) => a + (wanted[d.id] ?? 0) * d.price, 0);
  const bump = (id: string, by: number) =>
    setDrinks((c) => ({ ...c, [id]: Math.max(0, Math.min(10, (c[id] ?? 0) + by)) }));

  const pick = (g: string, id: string) =>
    setChoices((c) => {
      if (catalog.groups[g].kind === 'one') return { ...c, [g]: [id] };
      const cur = c[g] ?? [];
      return { ...c, [g]: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] };
    });

  return (
    <>
      <div className="k-sheet-scrim" onClick={onClose} />
      <div className="k-sheet" data-testid="sheet">
        <div className="ph">
          <Photo item={item} big />
          <button className="close" onClick={onClose} aria-label="Close">
            ×
          </button>
          <div className="head">
            <div>
              {item.special && <span className="chip">House special</span>}
              <h1 className="disp" style={{ marginTop: 14 }}>
                {item.name}
              </h1>
            </div>
            <div style={{ textAlign: 'right' }}>
              <span className="price" style={{ fontSize: 44 }}>
                ₹{item.price}
              </span>
            </div>
          </div>
        </div>
        <div className="body">
          <p className="desc hdesc">
            {item.desc}
            {item.comesWith && <span className="incl">{item.comesWith}</span>}
          </p>
          {item.groups.map((gid) => {
            const g = catalog.groups[gid];
            const on = choices[gid] ?? [];
            return (
              <div className="grp" key={gid}>
                <div className="gh">
                  <h3 className="disp">{g.name}</h3>
                  <small>{g.kind === 'one' ? 'Pick one' : 'Optional'}</small>
                </div>
                {g.kind === 'one' ? (
                  <div className="seg">
                    {g.options.map((o) => (
                      <button
                        key={o.id}
                        className={`opt ${on.includes(o.id) ? 'on' : ''}`}
                        onClick={() => pick(gid, o.id)}
                      >
                        <b>{o.name}</b>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="adds">
                    {g.options.map((o) => (
                      <button
                        key={o.id}
                        className={`addon ${o.price > 0 ? '' : 'free'} ${on.includes(o.id) ? 'on' : ''}`}
                        onClick={() => pick(gid, o.id)}
                        data-testid={`addon-${o.id}`}
                      >
                        <span className="box">{on.includes(o.id) ? '✓' : ''}</span>
                        <b>{o.name}</b>
                        {/* a free choice is a tick box with no price on it */}
                        {o.price > 0 && <span className="p">+₹{o.price}</span>}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {/* Free choices about how the dish is served: same tick boxes as the paid extras, no price. */}
          {notesFor(item, catalog).length > 0 && (
            <div className="grp">
              <div className="adds">
                {notesFor(item, catalog).map((n) => (
                  <button
                    key={n.id}
                    className={`addon free ${notes.includes(n.id) ? 'on' : ''}`}
                    onClick={() =>
                      setNotes((cur) => (cur.includes(n.id) ? cur.filter((x) => x !== n.id) : [...cur, n.id]))
                    }
                    data-testid={`note-${n.id}`}
                  >
                    <span className="box">{notes.includes(n.id) ? '✓' : ''}</span>
                    <b>{n.label}</b>
                  </button>
                ))}
              </div>
            </div>
          )}
          {pairings.length > 0 && (
            <div className="grp pairs">
              <small className="eyebrow">Goes well with</small>
              <div className={`pairgrid ${pairings.length === 1 ? 'one' : ''}`}>
                {pairings.map((d) => {
                  const n = wanted[d.id] ?? 0;
                  return (
                    <div className={`pair ${n ? 'on' : ''}`} key={d.id} data-testid={`pair-${d.id}`}>
                      <div className="pimg">
                        <Photo item={d} />
                      </div>
                      <div className="what">
                        {/* the short name: the card is narrow */}
                        <b>{d.name.replace(/^(Udupi|Bengaluru) /, '')}</b>
                        <span className="price">+₹{d.price}</span>
                      </div>
                      {n === 0 ? (
                        <button className="add" onClick={() => bump(d.id, 1)} aria-label={`Add ${d.name}`}>
                          +
                        </button>
                      ) : (
                        <div className="step small">
                          <button onClick={() => bump(d.id, -1)} aria-label={`One ${d.name} fewer`}>
                            −
                          </button>
                          <span data-testid={`pair-qty-${d.id}`}>{n}</span>
                          <button onClick={() => bump(d.id, 1)} aria-label={`One more ${d.name}`}>
                            +
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <div className="foot">
          <div className="step">
            <button onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
            <span>{qty}</span>
            <button onClick={() => setQty((q) => Math.min(20, q + 1))}>+</button>
          </div>
          <button className="btn-benne" onClick={() => onAdd(line, wanted)} data-testid="add-to-order">
            <span>{editing ? 'Update order' : 'Add to order'}</span>
            <span className="amt">₹{total}</span>
          </button>
        </div>
      </div>
    </>
  );
}
