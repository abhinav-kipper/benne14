'use client';
// "Anything else?" in the cart: a few dishes this order is missing. Moved out of Cart.tsx as it was.
import { useEffect, useRef } from 'react';
import type { MenuItem } from '@/lib/menu';
import { Photo, SWIPE_FROM, useNudge } from './shared';
import { useRowNotes } from '../visit';

export function Upsell({
  items,
  hasDosa,
  onAdd,
}: {
  items: MenuItem[];
  hasDosa: boolean;
  onAdd: (id: string) => void;
}) {
  const many = items.length >= SWIPE_FROM;
  const row = useNudge<HTMLDivElement>('more', many);
  useRowNotes(row, 'more', items.length > 0);
  // When the row's dishes change (one was just added, so the next ones move up) it goes back to its
  // start: a row swiped half-way would otherwise show three different dishes under the same finger.
  const ids = items.map((i) => i.id).join(' ');
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else row.current?.scrollTo({ left: 0 });
  }, [ids, row]);
  if (!items.length) return null;
  return (
    <div className="more">
      <div className="gh">
        <h2 className="disp">Anything else?</h2>
        <span className="alt">Goes well with your {hasDosa ? 'dosa' : 'order'}</span>
      </div>
      <div className={many ? 'strip swipe' : 'strip'} ref={row}>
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
