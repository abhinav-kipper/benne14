// One way to call the server from a browser: JSON in and out, a time limit, errors with their status.

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

// No request waits forever: on a weak connection a hung request would leave "Placing your order…"
// on screen with no way out. A timeout fails like any lost connection, and every write can be retried.
const TIMEOUT_MS = 12_000;
const NOT_JSON = Symbol('not json');
// AbortSignal.timeout() where the browser has it; a plain timer on an older tablet that does not,
// where calling it would throw and every request would look like "no internet".
export function timeLimit(ms: number): AbortSignal {
  if (typeof AbortSignal.timeout === 'function') return AbortSignal.timeout(ms);
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}
// What a screen says when the answer was not the shop's server's: the same as for a lost connection.
const FOREIGN = 'No internet. Try again.';
const foreign = () => new ApiError(FOREIGN, 502);

// For the lists the screens draw: an answer of the wrong shape is refused here, where it is a failed
// request, and not left to crash the screen that tries to draw it.
export async function callList<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T[]> {
  const body = await call<unknown>(url, init);
  if (!Array.isArray(body)) throw foreign();
  return body as T[];
}
// For an order: it must look like one. A stray JSON answer read as an order has no "waiting for
// payment" status, and the kiosk would take that for "paid".
const looksLikeOrder = (o: unknown) =>
  !!o &&
  typeof o === 'object' &&
  typeof (o as { id?: unknown }).id === 'string' &&
  typeof (o as { status?: unknown }).status === 'string';
export async function callOrder<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const body = await call<unknown>(url, init);
  if (!looksLikeOrder(body)) throw foreign();
  return body as T;
}
// The gateway's "is it paid yet?": an order inside, and a state.
export async function callPayCheck<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const body = await call<{ order?: unknown; state?: unknown }>(url, init);
  if (!body || typeof body !== 'object' || !looksLikeOrder(body.order) || typeof body.state !== 'string')
    throw foreign();
  return body as T;
}
// What the answers themselves say about the connection, for the screen's own report: how far this
// device's clock is from the server's, and how often the host answered with its "verify your
// browser" challenge in place of the shop's server.
// `streak` counts challenged answers in a row and `since` is when that run began: a real answer of
// any kind ends it. Screens read these to decide what to do about a challenge (lib/client/screen.ts).
export const net: {
  skewMs: number | null;
  challenged: number;
  lastChallenge: number;
  streak: number;
  since: number;
  foreign: number; // answers that were not the shop's server's, of any kind
  lastForeign: string; // what the last of those looked like, for the report
} = {
  skewMs: null,
  challenged: 0,
  lastChallenge: 0,
  streak: 0,
  since: 0,
  foreign: 0,
  lastForeign: '',
};
// An answer that was not ours: keep what it looked like. What the host really sends to a page that
// is already open is not written down anywhere, and the screens' handling of it was built on a
// guess; this is how the next one tells us. Kept across a reload too (FOREIGN_KEY), because the
// screen often reloads before it next gets a word through.
export const FOREIGN_KEY = 'benne14.foreign';
function noteForeign(r: Response) {
  try {
    const h = (k: string) => r.headers.get(k) ?? '-';
    net.foreign++;
    net.lastForeign = `${r.status} ${h('content-type')} · mitigated ${h('x-vercel-mitigated')} · server ${h('server')} · ${new Date().toISOString()}`;
    sessionStorage.setItem(FOREIGN_KEY, JSON.stringify({ n: net.foreign, last: net.lastForeign }));
  } catch {
    // nowhere to keep it: nothing lost but the note
  }
}
// What kind of answer the host put in the shop's place, if it did. 'challenge' is its "verify your
// browser" page, which a browser gets past by loading a page; 'refused' is anything else of the
// host's (a flat deny, "too many requests"), which no reload gets past.
export function mitigated(r: Pick<Response, 'status' | 'headers'>): 'challenge' | 'refused' | null {
  const said = r.headers.get('x-vercel-mitigated');
  const page = (r.headers.get('content-type') ?? '').includes('text/html');
  if (said === 'challenge' || (!said && r.status === 403 && page)) return 'challenge';
  return said || (r.status === 429 && page) ? 'refused' : null;
}
// The run of challenged answers is over: a real answer came, or no answer at all (the connection).
export function endStreak() {
  net.streak = 0;
  net.since = 0;
}
function listen(r: Response) {
  try {
    const at = Date.parse(r.headers.get('date') ?? '');
    if (!Number.isNaN(at)) net.skewMs = Date.now() - at;
    const kind = mitigated(r);
    if (kind) {
      net.challenged++;
      net.lastChallenge = Date.now();
    }
    if (kind === 'challenge') {
      if (!net.streak++) net.since = net.lastChallenge;
    } else endStreak();
  } catch {
    // a report about the connection must never be what breaks a request
  }
}
export async function call<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs, ...rest } = init ?? {};
  const r = await fetch(url, {
    ...rest,
    signal: rest.signal ?? timeLimit(timeoutMs ?? TIMEOUT_MS),
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  }).catch((e) => {
    endStreak(); // no answer at all is the connection, not the host's check: "in a row" ends here
    throw e;
  });
  // Not JSON at all: on a failing connection something in between (a router's "no internet" page,
  // a sign-in page, a TV box's own offline screen) can answer 200 with a page of its own. That is
  // not the shop's server speaking, and must fail like a lost connection, never pass as an answer.
  listen(r);
  const body = await r.json().catch(() => NOT_JSON);
  // An error the server did not write (a page, with any status) is not its word either: a stray
  // "404" must not read as "no such order", nor a stray "401" as "the PIN was changed".
  if (body === NOT_JSON) noteForeign(r);
  if (body === NOT_JSON)
    throw r.ok || r.status === 404 || r.status === 401 ? foreign() : new ApiError(`HTTP ${r.status}`, r.status);
  if (!r.ok) throw new ApiError((body as { error?: string } | null)?.error ?? `HTTP ${r.status}`, r.status);
  return body as T;
}
