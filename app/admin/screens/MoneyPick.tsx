'use client';
// What the add sheet offers (MoneyAdd.tsx): the things bought most days, each with a rupee box; a
// box to type a name or pick a tile; a new name made into an item in one go; and the last big bill
// to repeat. With a slip above, only the box and the tiles, for the next item.
import { PAID_NAME, type SpendItem, type Tile, type Trip } from '@/lib/money';
import { newTile, tileNote } from './MoneyAddParts';
import { rupeesIn, rupeesOut } from './MoneySlip';
import { Chevron, dayLabel, inr } from './shared';

const shortDay = (d: string) => dayLabel(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const short = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });

export function MoneyPick(p: {
  slip: boolean; // a slip is above: the box is for the next item
  usual: Tile[]; // the rows bought most days (none once a slip is up, or while a name is typed)
  amountOf: (id: string) => number;
  setUsual: (t: Tile, amount: number) => void;
  tiles: Tile[]; // what can be picked: not on the slip, and not an everyday row above
  similar: Tile[]; // names on the list the typed one may be a slip for
  find: string;
  setFind: (v: string) => void;
  isNew: boolean; // the name typed is on nobody's list
  offList: SpendItem | null; // the name typed is an item taken off the list
  putBack: (id: string) => void;
  rename: (t: Tile) => void; // the new name tapped: the item form, to give it a unit
  newAmount: number;
  setNewAmount: (n: number) => void;
  pick: (t: Tile) => void;
  pickSimilar: (t: Tile) => void; // instead of the new name: the amount typed goes with it
  repeat: Trip | null;
  onRepeat: () => void;
}) {
  const q = p.find.trim();
  const shown = q ? p.tiles.filter((t) => t.name.toLowerCase().includes(q.toLowerCase())) : p.tiles;
  const similar = p.similar.filter((t) => !shown.includes(t)); // those the name typed is not part of
  const tiles = (list: Tile[], id: string, pick: (t: Tile) => void) =>
    list.map((t) => (
      <button key={t.id} className="mn-tile" onClick={() => pick(t)} data-testid={`${id}-${t.id}`}>
        <b>{t.name}</b>
        <small>{tileNote(t)}</small>
      </button>
    ));
  return (
    <>
      {p.usual.length > 0 && (
        <>
          <div className="mn-grp">Bought most days</div>
          {p.usual.map((t) => (
            <div className="mn-usual" key={t.id}>
              <div className="n">
                {t.name}
                {t.last && (
                  <small>
                    Last: {inr(t.last.amount)} on {shortDay(t.last.day)}
                    {t.last.buyer ? ` · ${t.last.buyer}` : ''} · {PAID_NAME[t.last.paidWith]}
                  </small>
                )}
              </div>
              <label className="mn-box">
                <i>₹</i>
                <input
                  inputMode="numeric"
                  autoComplete="off"
                  aria-label={`${t.name}: what it cost`}
                  value={rupeesOut(p.amountOf(t.id))}
                  onChange={(e) => p.setUsual(t, rupeesIn(e.target.value))}
                  data-testid={`mn-usual-${t.id}`}
                />
              </label>
            </div>
          ))}
        </>
      )}
      {!p.slip && <div className="mn-grp">Anything else</div>}
      <input
        className="in mn-find"
        placeholder={p.slip ? 'Add the next item' : 'Type a name, or pick below'}
        value={p.find}
        onChange={(e) => p.setFind(e.target.value.slice(0, 32))}
        aria-label="Find or add an item"
        data-testid="mn-find"
      />
      {p.isNew && (
        <>
          <div className="mn-usual mn-newrow">
            <div className="n">
              <button className="mn-r-name" onClick={() => p.rename(newTile(q))} data-testid="mn-new-item">
                New: {q}
              </button>
              <small>Food · just the amount</small>
            </div>
            <label className="mn-box">
              <i>₹</i>
              <input
                inputMode="numeric"
                autoComplete="off"
                aria-label={`${q}: what it cost`}
                value={rupeesOut(p.newAmount)}
                onChange={(e) => p.setNewAmount(rupeesIn(e.target.value))}
                data-testid="mn-new"
              />
            </label>
          </div>
          <div className="mn-note">{q} is new. It is added to your list when you save.</div>
          {similar.length > 0 && (
            <>
              <div className="mn-grp">Did you mean</div>
              <div className="mn-tiles mn-three">{tiles(similar, 'mn-similar', p.pickSimilar)}</div>
            </>
          )}
        </>
      )}
      {p.offList && (
        <div className="mn-note" data-testid="mn-off-list">
          {p.offList.name} was taken off the list.{' '}
          <button className="link" onClick={() => p.putBack(p.offList!.id)}>
            Put back
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <>
          <div className="mn-lede">Figures are from last time.</div>
          <div className="mn-tiles mn-three">{tiles(shown, 'mn-tile', p.pick)}</div>
        </>
      )}
      {p.repeat && !p.slip && !q && (
        <>
          <div className="mn-grp">A big bill</div>
          <button className="mn-again" onClick={p.onRepeat} data-testid="mn-repeat">
            <div className="n">
              Repeat the bill of {short(p.repeat.day)}
              <small>
                {p.repeat.lines.length} items, {inr(p.repeat.total)}. Opens filled in; change what is different.
              </small>
            </div>
            <Chevron />
          </button>
        </>
      )}
    </>
  );
}
