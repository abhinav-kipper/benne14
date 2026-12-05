'use client';
// The Money tab's food in the store (lib/stock.ts): the row "Food & gas used" with the slip of how it
// is worked out, the row "Food in the store now", the quiet question at the start of a month, and the
// card, once, that says food now counts when it is used. The count itself is MoneyCount.
import { useState } from 'react';
import type { MoneySummary } from '@/lib/money';
import { addDays } from '@/lib/orders';
import { Chevron, dayLabel, inr } from './shared';

const INTRO_KEY = 'benne14.moneyIntro';
const LEFT_KEY = 'benne14.countLeft.'; // + YYYY-MM of the month end left without a count
const read = (k: string) => {
  try {
    return window.localStorage.getItem(k);
  } catch {
    return null; // no storage: the card and the question show, and still close
  }
};
const keep = (k: string) => {
  try {
    window.localStorage.setItem(k, '1');
  } catch {
    // not remembered, nothing else lost
  }
};

export const dm = (d: string) => dayLabel(d, { day: 'numeric', month: 'short' });
export const longDm = (d: string) => dayLabel(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
export const monthName = (d: string) => dayLabel(d, { month: 'long' });
// "1 to 5 Dec", "28 Nov to 5 Dec", "5 Dec"
export const span = (from: string, to: string) =>
  from === to
    ? dm(to)
    : from.slice(0, 7) === to.slice(0, 7)
      ? `${Number(from.slice(8))} to ${dm(to)}`
      : `${dm(from)} to ${dm(to)}`;
const monthStart = (d: string) => `${d.slice(0, 8)}01`;
const lastOfLastMonth = (today: string) => addDays(monthStart(today), -1);
// The night a count is asked about: the last of last month in a month's first 7 days, else today.
export const countDay = (today: string) => (Number(today.slice(8)) <= 7 ? lastOfLastMonth(today) : today);

// Food & gas used, and under it, when tapped, the three figures it is made of.
export function UsedRow({ s, today }: { s: MoneySummary; today: string }) {
  const [open, setOpen] = useState(false);
  const eve = addDays(s.from, -1);
  const { start, end, startCounted, endCounted } = s.stock;
  const source =
    startCounted && endCounted
      ? `your counts of ${dm(eve)} and ${dm(s.to)}`
      : startCounted
        ? `your count of ${dm(eve)} and the app's estimate since`
        : endCounted
          ? `the app's estimate and your count of ${dm(s.to)}`
          : "the app's estimate";
  return (
    <>
      <button className="i-row i-go out" onClick={() => setOpen(!open)} aria-expanded={open} data-testid="money-used">
        <span className="i-t">
          Food &amp; gas used
          <small>Counted as it is used up. Tap to see how.</small>
        </span>
        <b className="i-v">−{inr(s.out.food)}</b>
      </button>
      {open && (
        <div className="mn-used" data-testid="money-used-slip">
          <div className="mn-tl">
            <div>In the store on {dm(s.from)}</div>
            <b>{inr(start)}</b>
          </div>
          <div className="mn-tl">
            <div>Bought {span(s.from, s.to)}</div>
            <b>+ {inr(s.bought.food)}</b>
          </div>
          <div className="mn-tl">
            <div>{s.to >= today ? 'In the store now' : `In the store on the night of ${dm(s.to)}`}</div>
            <b>− {inr(end)}</b>
          </div>
          <div className="mn-tot">
            <span>Used</span>
            <b>{inr(s.out.food)}</b>
          </div>
          <p>The store figures are {source}.</p>
          <h3>How the app estimates</h3>
          <p>
            Rice, dal, oil and anything else bought with a quantity is counted as used a little each day, from the day
            it was bought until the day it is bought again. The newest purchase is expected to last as long as the one
            before it, or 30 days if it is the first. Things bought as just an amount count on the day they are bought.
            Your own count replaces the estimate for that night.
          </p>
        </div>
      )}
    </>
  );
}

// Food in the store at the end of the period, and the way in to the owner's own count.
export function StoreRow({ s, today, open }: { s: MoneySummary; today: string; open: () => void }) {
  const end = s.stock.end;
  return (
    <div className="i-card i-list mn-store">
      <button className="i-row i-go" onClick={open} data-testid="money-store">
        <span className="i-t">
          {s.to >= today ? 'Food in the store now' : `Food in the store on ${dm(s.to)}`}
          <small>
            {s.stock.endCounted
              ? `${inr(end)}, your count. Tap to change it.`
              : `About ${inr(end)}. The app worked this out. Tap if you have counted.`}
          </small>
        </span>
        <b className="i-v">{inr(end)}</b>
        <Chevron />
      </button>
    </div>
  );
}

// In a month's first 7 days, with no count for the night before it began: one quiet line, until
// counted or left for that month end.
export function CountAsk({ s, today, count }: { s: MoneySummary; today: string; count: (day: string) => void }) {
  const eve = lastOfLastMonth(today);
  const key = LEFT_KEY + eve.slice(0, 7);
  const [left, setLeft] = useState(() => read(key) !== null);
  if (left || Number(today.slice(8)) > 7 || s.from !== monthStart(today)) return null;
  if (s.stock.startCounted || s.stock.start <= 0) return null;
  return (
    <div className="i-ask" data-testid="mn-count-ask">
      <i />
      <div>
        Know roughly what food was left on {dm(eve)}? The app guessed {inr(s.stock.start)}.
      </div>
      <button onClick={() => count(eve)} data-testid="mn-count-ask-go">
        Count
      </button>
      <button
        onClick={() => {
          keep(key);
          setLeft(true);
        }}
        data-testid="mn-count-leave"
      >
        Leave it
      </button>
    </div>
  );
}

// Once on each phone: food is counted when it is used, so past months read differently.
export function Intro() {
  const [seen, setSeen] = useState(() => read(INTRO_KEY) !== null);
  if (seen) return null;
  return (
    <div className="i-ask mn-intro" data-testid="money-intro">
      <i />
      <div>
        <b>Food now counts when it is used.</b> Rice bought in November and cooked in December counts in December.
        Figures for past months have changed because of this.
      </div>
      <button
        onClick={() => {
          keep(INTRO_KEY);
          setSeen(true);
        }}
        data-testid="money-intro-ok"
      >
        OK
      </button>
    </div>
  );
}
