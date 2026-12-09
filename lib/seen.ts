// How many customers open the menu from the table card (app/menu, docs/state.md). One line is kept
// per phone per day: no name, number, address or device id, only "a menu was opened, from where".
// Pure, so the rules can be tested without a clock or a database.

// Where the link was opened from. The printed card's QR is the plain address; a link put anywhere
// else carries ?from= so the two can be told apart (https://…/menu?from=google).
export const SEEN_FROM = ['google', 'instagram', 'whatsapp'] as const;
export type Seen = 'menu' | `menu-${(typeof SEEN_FROM)[number]}`;
export const SEEN: readonly Seen[] = ['menu', ...SEEN_FROM.map((f) => `menu-${f}` as const)];
export const isSeen = (v: unknown): v is Seen => SEEN.some((s) => s === v);
// An unknown or missing ?from= is the card: a stranger's made-up value never becomes a row of its own.
export const seenFrom = (from: unknown): Seen => {
  const f = SEEN_FROM.find((x) => x === String(from ?? '').toLowerCase());
  return f ? `menu-${f}` : 'menu';
};

export interface SeenCounts {
  today: number; // phones that opened the menu today (IST), from the card
  week: number; // …in the last seven days, today included
  elsewhere: number; // …in those seven days, from a link that said where it was (Google, Instagram, WhatsApp)
  lastAt: string | null; // when a menu was last opened, from anywhere
}
export const NO_SEEN: SeenCounts = { today: 0, week: 0, elsewhere: 0, lastAt: null };

// The IST day six days before this one: the first day of "the last seven days".
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 6);
  return d.toISOString().slice(0, 10);
}
// The moment an IST day begins.
export const dayStartIso = (day: string) => new Date(`${day}T00:00:00+05:30`).toISOString();

// From the opens of the last seven days (any order): the numbers the owner app shows.
export function seenCounts(rows: { at: string; what: string }[], today: string): SeenCounts {
  const from = Date.parse(dayStartIso(today));
  const week = Date.parse(dayStartIso(weekStart(today)));
  const out: SeenCounts = { ...NO_SEEN };
  for (const r of rows) {
    const t = Date.parse(r.at);
    if (!isSeen(r.what) || !(t >= week)) continue;
    if (!out.lastAt || r.at > out.lastAt) out.lastAt = r.at;
    if (r.what !== 'menu') out.elsewhere++;
    else {
      out.week++;
      if (t >= from) out.today++;
    }
  }
  return out;
}
