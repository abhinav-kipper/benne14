'use client';
// One order on the rail: a paper chit with a line per dish. Each tap on a line gives one plate of it:
// the number counts down what is still to make (5, 4, 3 …) and the last tap ticks the line. A tap on
// a ticked line takes the whole line back.
import { isDishSet, noteTone, optionTone, type Catalog, type Tone } from '@/lib/menu';
import { allGiven, givenOf, minutesSince, type Order } from '@/lib/orders';
import { Bag, Check, Dine, Flame } from './icons';

const UNSTARTED_MIN = 3; // a new order nobody has started for this long flashes
const WARN_MIN = 8;
const LATE_MIN = 12;

export function Chit({
  o,
  now,
  fresh,
  onGo,
  onTick,
  menu,
}: {
  o: Order;
  now: number;
  fresh: boolean;
  onGo: () => void;
  onTick: (line: number) => void;
  menu: Catalog;
}) {
  const given = givenOf(o);
  const all = allGiven(o);
  const m = minutesSince(o.paidAt ?? o.createdAt, now);
  const age = m >= LATE_MIN ? 'late' : m >= WARN_MIN ? 'warn' : '';
  return (
    <div
      className={`chit ${o.status} ${age} ${fresh ? 'fresh' : ''} ${o.status === 'new' && m >= UNSTARTED_MIN ? 'waiting' : ''} ${o.test ? 'test' : ''} ${o.type === 'dine_in' ? '' : 'pack'}`}
      data-testid={`chit-${o.token}`}
    >
      <span className="clip" />
      <div className="age">
        <i style={{ width: `${Math.min(100, (m / 15) * 100)}%` }} />
      </div>
      <div className="ch-h">
        <span className="tok">{o.token}</span>
        <span className="min">
          {m}
          <small>min</small>
        </span>
      </div>
      {/* In words, not only a symbol: the cook plates one and packs the other. A takeaway is on blue
          paper with the order to pack on its strip, and its last button says Packed, so the chit
          cannot be finished without reading the one word that changes what the cook does. */}
      <div className={`kind ${o.type === 'dine_in' ? 'in' : 'out'}`} data-testid={`kind-${o.token}`}>
        {o.type === 'dine_in' ? <Dine /> : <Bag />}
        {o.type === 'dine_in' ? 'Dine in' : 'Takeaway · Pack'}
      </div>
      {/* a test run's order (owner app → Technical detail): the same chit, stamped */}
      {o.test && (
        <div className="teststamp" data-testid={`test-${o.token}`}>
          Test
        </div>
      )}
      {o.customerName && <div className="who">{o.customerName}</div>}
      <div className="perf" />
      <div className="items">
        {o.lines.map((l, i) => {
          const tags = lineTags(l, menu);
          return (
            <div
              className={`ln ${given[i] === l.qty ? 'given' : ''}`}
              key={i}
              role="button"
              tabIndex={0}
              aria-pressed={given[i] === l.qty}
              aria-label={`${l.qty} ${l.name}: ${given[i] === l.qty ? 'ready' : given[i] > 0 ? `${given[i]} given, ${l.qty - given[i]} to make` : 'not ready yet'}`}
              data-left={l.qty - given[i]}
              data-testid={`ln-${o.token}-${i}`}
              onClick={() => onTick(i)}
              onKeyDown={(e) => e.key === 'Enter' && onTick(i)}
            >
              <span className={`qty ${l.qty === 1 ? 'one' : ''}`}>
                {given[i] === l.qty ? <Check /> : l.qty - given[i]}
              </span>
              <div>
                <div className="nm">{l.name}</div>
                {given[i] === l.qty && (
                  <div className="gv" data-testid={`gv-${o.token}-${i}`}>
                    On the TV
                  </div>
                )}
                {tags.length > 0 && (
                  <div className="tags">
                    {tags.map((t) => (
                      <span
                        className={`tg ${t.tone === 'add' ? 'more' : t.tone === 'less' ? 'less' : 'note'}`}
                        key={t.key}
                      >
                        {t.tone && <i>{t.tone === 'add' ? '+' : '−'}</i>}
                        {t.text}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <button
        className={`go ${all && o.status === 'cooking' ? 'all' : ''}`}
        onClick={onGo}
        data-testid={`go-${o.token}`}
      >
        {o.status === 'new' ? (
          <>
            <Flame />
            Start
          </>
        ) : (
          <>
            <Check />
            {o.type === 'dine_in' ? 'Ready' : 'Packed'}
          </>
        )}
      </button>
    </div>
  );
}

// What the cook reads under a dish: extras and "more" in green (+), "less / no" in red (−), other notes in black.
// Regular sugar is the default, so it doesn't show. (Spice was dropped; old orders may still carry it.)
// A free choice from a dish's own list ("Potato stuffing on the side") is a request about serving:
// it always shows, in black, like a note.
function lineTags(l: Order['lines'][number], menu: Catalog): { key: string; text: string; tone?: Tone }[] {
  const mods = l.mods
    .map((m) => ({
      key: `${m.groupId}:${m.id}`,
      text: m.groupId === 'spice' ? `${m.name} spice` : m.name,
      tone: optionTone(m.groupId, m.id, menu) ?? (m.price > 0 ? ('add' as const) : undefined),
      ask: isDishSet(m.groupId),
    }))
    .filter((t) => t.tone || t.ask);
  const notes = l.notes.map((n) => ({ key: `note:${n.id}`, text: n.label, tone: noteTone(n.id, menu) }));
  const rank = (t: { tone?: Tone }) => (t.tone === 'add' ? 0 : t.tone === 'less' ? 1 : 2);
  return [...mods, ...notes].sort((a, b) => rank(a) - rank(b));
}
