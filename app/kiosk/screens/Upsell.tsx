'use client';
// "Anything else?" in the cart: a few dishes this order is missing. Moved out of Cart.tsx as it was.
import type { MenuItem } from '@/lib/menu';
import { Photo } from './shared';

export function Upsell({
  items,
  hasDosa,
  onAdd,
}: {
  items: MenuItem[];
  hasDosa: boolean;
  onAdd: (id: string) => void;
}) {
  if (!items.length) return null;
  return (
    <div className="more">
      <div className="gh">
        <h2 className="disp">Anything else?</h2>
        <span className="alt">Goes well with your {hasDosa ? 'dosa' : 'order'}</span>
      </div>
      <div className="strip">
        {items.map((it) => {
          return (
            <button className="mini" key={it.id} onClick={() => onAdd(it.id)} data-testid={`suggest-${it.id}`}>
              <div className="ph">
                <Photo item={it} />
              </div>
              <div>
                {/* the short name: the card is narrow */}
                <b>{it.name.replace(/^(Udupi|Bengaluru) /, '')}</b>
                <span className="price">₹{it.price}</span>
              </div>
              <span className="add">+</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
