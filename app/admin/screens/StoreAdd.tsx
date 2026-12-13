'use client';
// Add a thing to a store shelf, or change one (Store.tsx): a drawn picture to pick, its name, how it
// is counted and, when changing it, its shelf. Remove takes it off the store (with Undo).
import { useState } from 'react';
import { PICS, SHELVES, type ShelfId, type ThingView, type Unit } from '@/lib/shelf';
import { Art } from './StoreArt';
import { Sheet } from './storeKit';

const UNITS: [Unit, string][] = [
  ['pc', 'pieces'],
  ['g', 'kg'],
  ['ml', 'litres'],
];
const STORE_SHELVES = SHELVES.filter((s) => s.area === 'store');
// Add a thing to a shelf, or (with `t`) change one: its name, picture, how it is counted, its shelf.
export function AddThing(p: {
  shelf: ShelfId;
  t?: ThingView;
  over?: boolean;
  close: () => void;
  save: (b: { id?: string; shelf: ShelfId; name: string; pic: string; unit: Unit; step?: number }) => Promise<boolean>;
  remove?: () => void;
}) {
  const { t } = p;
  const [name, setName] = useState(t?.name ?? '');
  const [pic, setPic] = useState(t?.pic ?? PICS[0]);
  const [unit, setUnit] = useState<Unit>(t?.unit ?? 'pc');
  const [shelf, setShelf] = useState<ShelfId>(p.shelf);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const here = SHELVES.find((s) => s.id === p.shelf)!;
  return (
    <Sheet close={p.close} label={t ? t.name : 'Add a thing'} testid="addthing" over={p.over}>
      {(shut) => (
        <>
          <h4>{t ? t.name : 'Add a thing'}</h4>
          <p className="lede">
            {t ? 'Change the name, the picture or the shelf.' : `Goes on ${here.name}. Pick the closest picture.`}
          </p>
          <div className="picks">
            {PICS.map((x) => (
              <button
                key={x}
                type="button"
                className={pic === x ? 'on' : ''}
                aria-label={x}
                aria-pressed={pic === x}
                onClick={() => setPic(x)}
              >
                <Art id={t?.id ?? 'new'} pic={x} name={name || 'NEW'} level={0.7} />
              </button>
            ))}
          </div>
          <input
            className="field"
            placeholder="Name, like Steel spoons"
            maxLength={30}
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="k2">Counted in</div>
          <div className="seg">
            {UNITS.map(([u, label]) => (
              <button key={u} type="button" className={unit === u ? 'on' : ''} onClick={() => setUnit(u)}>
                {label}
              </button>
            ))}
          </div>
          {t && here.area === 'store' && (
            <>
              <div className="k2">Shelf</div>
              <div className="seg" style={{ gridTemplateColumns: `repeat(${STORE_SHELVES.length},1fr)` }}>
                {STORE_SHELVES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className={shelf === s.id ? 'on' : ''}
                    onClick={() => setShelf(s.id)}
                  >
                    {s.name.split(' ')[0]}
                  </button>
                ))}
              </div>
            </>
          )}
          {err && (
            <p className="lede" role="alert" style={{ color: 'var(--today)' }}>
              {err}
            </p>
          )}
          <button
            className="btn main"
            type="button"
            style={{ width: '100%', marginTop: 16 }}
            disabled={busy}
            onClick={async () => {
              if (!name.trim()) {
                setErr('Give it a name');
                return;
              }
              setErr(null);
              setBusy(true);
              const ok = await p.save({
                ...(t ? { id: t.id } : {}),
                shelf,
                name: name.trim(),
                pic,
                unit,
                ...(t && t.unit === unit ? { step: t.step } : {}),
              });
              setBusy(false);
              if (ok) shut();
            }}
          >
            {t ? 'Save' : 'Add to the shelf'}
          </button>
          {t && p.remove && (
            <button
              className="danger"
              type="button"
              onClick={() => {
                p.remove!();
                shut();
              }}
            >
              Remove from the store
            </button>
          )}
        </>
      )}
    </Sheet>
  );
}
