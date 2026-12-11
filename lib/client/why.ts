// Why a screen's page loaded. A screen reloads itself for a handful of reasons (a new version, the
// nightly restart, the host's check, staff holding the logo, a crash), and a page can also load
// because somebody refreshed it or the tablet's browser restarted it. From the server's side these
// all look alike, so on 2026-12-11 three loads of the kiosk in one evening could not be told apart.
// A screen that reloads itself leaves its reason behind, and the load that follows reports it
// (watch.ts, in the "browser" note the technical report prints).
const WHY = 'benne14.why';
const FRESH_MS = 60_000; // a reason older than this belongs to some earlier load

export type Why = 'version' | 'nightly' | 'check' | 'held' | 'crash' | 'crash-tap';
const WORDS: Record<Why, string> = {
  version: 'the screen reloaded itself for a new version',
  nightly: 'the screen’s own nightly restart',
  check: 'the screen reloaded itself to pass the host’s check',
  held: 'somebody held the logo to restart the screen',
  crash: 'the screen reloaded itself after a crash',
  'crash-tap': 'somebody tapped "Start again" on the crash screen',
};

// Reload this page, leaving the reason for the load that follows. The reload happens whether or not
// the reason could be written.
export function reloadFor(why: Why) {
  try {
    sessionStorage.setItem(WHY, JSON.stringify({ why, at: Date.now() }));
  } catch {
    // no storage: this load will be reported as one nobody explained
  }
  window.location.reload();
}

// What to say about a load. `raw`: what the page before left, if anything. `nav`: how the browser
// says the load began ("reload", "navigate", "back_forward"). `discarded`: the browser says it had
// thrown the page away to save memory and has now brought it back.
export function saidWhy(raw: string | null, nav: string | undefined, discarded: boolean, now: number): string {
  try {
    const left = raw ? (JSON.parse(raw) as { why?: unknown; at?: unknown } | null) : null;
    if (
      left &&
      typeof left.why === 'string' &&
      Object.hasOwn(WORDS, left.why) &&
      typeof left.at === 'number' &&
      now - left.at >= 0 &&
      now - left.at < FRESH_MS
    )
      return WORDS[left.why as Why];
  } catch {
    // unreadable: the same as nothing left
  }
  if (discarded) return 'not the screen’s doing: the browser had put the page away to save memory and brought it back';
  if (nav === 'reload') return 'not the screen’s doing: the page was refreshed (by hand, or by the browser)';
  if (nav === 'navigate') return 'opened fresh (the browser or the app was started, or the address was opened)';
  if (nav === 'back_forward') return 'the browser’s back or forward button';
  return 'not told';
}

// Read what the page before left, once: it is removed, so a later refresh by hand is not explained
// by an old reason.
export function takeWhy(now = Date.now()): string {
  let raw: string | null = null;
  try {
    raw = sessionStorage.getItem(WHY);
    sessionStorage.removeItem(WHY);
  } catch {
    // no storage
  }
  let nav: string | undefined;
  let discarded = false;
  try {
    nav = (performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined)?.type;
    discarded = !!(document as Document & { wasDiscarded?: boolean }).wasDiscarded;
  } catch {
    // an old browser: the reason left behind, if any, is all there is
  }
  return saidWhy(raw, nav, discarded, now);
}
