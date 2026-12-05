'use client';
// The day, first on "Add what you bought": Today, Yesterday, or another day from a month calendar
// inside the sheet. The calendar marks the days something was added (a dot) and the days the shop
// had orders and nothing was added (a red ring), so a missed day is easy to find.
import { useEffect, useState } from 'react';
import { admin } from '@/lib/client';
import { addDays, daysBetween } from '@/lib/orders';
import { MAX_DAYS_BACK } from '@/lib/money';
import { dayLabel, type Ctx } from './shared';

type Mark = 'added' | 'missed';
const shortDay = (d: string) => dayLabel(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const longDay = (d: string) => dayLabel(d, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
// YYYY-MM, n months on (or back)
const shiftMonth = (m: string, n: number) =>
  new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
const MARK_WORDS: Record<Mark, string> = { added: 'something added', missed: 'shop was open, nothing added' };

export function MoneyDay(p: Ctx & { day: string; setDay: (d: string) => void; today: string }) {
  const { day, today, pin, onAuthError } = p;
  const yesterday = addDays(today, -1);
  const oldest = addDays(today, -MAX_DAYS_BACK);
  const other = day < yesterday; // a day older than yesterday is picked
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(day.slice(0, 7));
  const [marks, setMarks] = useState<Map<string, Mark>>(new Map());

  useEffect(() => {
    if (!open) return;
    let live = true;
    setMarks(new Map());
    admin.moneyDays(pin, month).then(
      (r) => {
        if (!live) return;
        const m = new Map<string, Mark>();
        for (const d of r.missed ?? []) m.set(d, 'missed');
        for (const d of r.added ?? []) m.set(d, 'added');
        setMarks(m);
      },
      (e) => {
        // without the marks the calendar still works: no error to show
        if (live) onAuthError(e);
      },
    );
    return () => {
      live = false;
    };
  }, [open, month, pin, onAuthError]);

  const pick = (d: string) => {
    p.setDay(d);
    setOpen(false);
  };
  const first = `${month}-01`;
  const days = daysBetween(first, addDays(`${shiftMonth(month, 1)}-01`, -1));
  const blanks = (new Date(first + 'T12:00:00Z').getUTCDay() + 6) % 7; // Monday first
  return (
    <div className="mn-day">
      <div className="mn-seg">
        <Seg on={day === today} big="Today" small={shortDay(today)} tap={() => pick(today)} id="mn-day-today" />
        <Seg
          on={day === yesterday}
          big="Yesterday"
          small={shortDay(yesterday)}
          tap={() => pick(yesterday)}
          id="mn-day-yesterday"
        />
        <Seg
          on={other}
          big={other ? shortDay(day) : 'Another day'}
          small={other ? 'tap to change' : 'open the calendar'}
          expanded={open}
          tap={() => {
            if (!open) setMonth(day.slice(0, 7));
            setOpen(!open);
          }}
          id="mn-pickday"
        />
      </div>
      {open && (
        <div className="mn-cal" data-testid="mn-cal">
          <div className="mn-cal-hd">
            <button
              aria-label="Earlier month"
              disabled={month <= oldest.slice(0, 7)}
              onClick={() => setMonth(shiftMonth(month, -1))}
              data-testid="mn-cal-prev"
            >
              ‹
            </button>
            <b>
              {new Date(first + 'T12:00:00Z').toLocaleDateString('en-IN', {
                month: 'long',
                year: 'numeric',
                timeZone: 'UTC',
              })}
            </b>
            <button
              aria-label="Later month"
              disabled={month >= today.slice(0, 7)}
              onClick={() => setMonth(shiftMonth(month, 1))}
              data-testid="mn-cal-next"
            >
              ›
            </button>
          </div>
          <div className="mn-cal-g">
            {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((w, i) => (
              <i key={i}>{w}</i>
            ))}
            {Array.from({ length: blanks }, (_, i) => (
              <span key={`b${i}`} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const d = addDays(first, i);
              const mark = marks.get(d);
              return (
                <button
                  key={d}
                  className={d === day ? 'on' : ''}
                  disabled={d > today || d < oldest}
                  aria-pressed={d === day}
                  aria-label={longDay(d) + (mark ? `, ${MARK_WORDS[mark]}` : '')}
                  data-mark={mark}
                  onClick={() => pick(d)}
                  data-testid={`mn-cal-${d}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
          <div className="mn-cal-key">
            <span>Something added</span>
            <span className="missed">Shop was open, nothing added</span>
          </div>
        </div>
      )}
    </div>
  );
}

function Seg(p: { on: boolean; big: string; small: string; tap: () => void; id: string; expanded?: boolean }) {
  return (
    <button
      className={p.on ? 'on' : ''}
      aria-pressed={p.on}
      aria-expanded={p.expanded}
      onClick={p.tap}
      data-testid={p.id}
    >
      <b>{p.big}</b>
      <small>{p.small}</small>
    </button>
  );
}
