'use client';
// One dish: extras, kitchen notes, the filter-coffee pairing and quantity.
import { useState } from 'react';
import { useCatalog } from '@/components/Catalog';
import { itemById, notesFor, pairingFor, roomFor } from '@/lib/menu';
import { priceLine, type CartLine } from '@/lib/pricing';
import { Photo, type Line } from './shared';

export function ItemSheet({
  itemId,
  editing,
  inCart,
  already = 0,
  onClose,
  onAdd,
}: {
  itemId: string;
  editing?: Line;
  inCart: string[]; // item ids already in the order: a drink in it is not offered again
  already?: number; // how many of this dish the order has besides the line being edited (a counted dish stops at what is left)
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
  // "Goes well with": one drink beside a food dish, with its own counter. How many dosas and how many
  // coffees are two separate numbers, as a family orders them.
  const [drinkQty, setDrinkQty] = useState(0);
  const room = roomFor(item, already); // a counted dish: no more than are left
  const most = Math.max(1, room);
  const line: CartLine = { itemId, qty, choices, notes };
  const pairing = itemById(pairingFor(item.id), catalog); // undefined when the owner has hidden it
  const showPair = !!pairing && item.cat !== 'drinks' && !inCart.includes(pairing.id) && !editing && !pairing.soldOut;
  const drinks = showPair && drinkQty ? drinkQty : 0;
  const total = priceLine(line, catalog).lineTotal + drinks * (pairing?.price ?? 0);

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
          {showPair && (
            <div className="grp pair" data-testid={`pair-${pairing.id}`}>
              <div className="pimg">
                <Photo item={pairing} />
              </div>
              <div style={{ flex: 1 }}>
                <small className="eyebrow">Goes well with</small>
                <b>{pairing.name}</b>
                <span>{pairing.desc}</span>
              </div>
              <span className="price" style={{ fontSize: 26 }}>
                +₹{pairing.price}
              </span>
              {drinks === 0 ? (
                <button className="add" onClick={() => setDrinkQty(1)} aria-label={`Add ${pairing.name}`}>
                  +
                </button>
              ) : (
                <div className="step small">
                  <button
                    onClick={() => setDrinkQty((n) => Math.max(0, n - 1))}
                    aria-label={`One ${pairing.name} fewer`}
                  >
                    −
                  </button>
                  <span data-testid="pair-qty">{drinks}</span>
                  <button
                    onClick={() => setDrinkQty((n) => Math.min(10, roomFor(pairing, 0), n + 1))}
                    aria-label={`One more ${pairing.name}`}
                  >
                    +
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="foot">
          <div className="step">
            <button onClick={() => setQty((q) => Math.max(1, q - 1))}>−</button>
            <span>{qty}</span>
            <button
              onClick={() => setQty((q) => Math.min(20, most, q + 1))}
              disabled={qty >= most}
              data-testid="sheet-more"
            >
              +
            </button>
          </div>
          <button
            className="btn-benne"
            onClick={() => onAdd(line, showPair && drinks ? { [pairing.id]: drinks } : {})}
            disabled={room === 0}
            data-testid="add-to-order"
          >
            <span>{room === 0 ? 'No more left' : editing ? 'Update order' : 'Add to order'}</span>
            <span className="amt">₹{total}</span>
          </button>
        </div>
      </div>
    </>
  );
}
