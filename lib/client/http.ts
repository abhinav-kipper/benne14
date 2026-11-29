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
// For the lists the screens draw: an answer of the wrong shape is refused here, where it is a failed
// request, and not left to crash the screen that tries to draw it.
export async function callList<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T[]> {
  const body = await call<unknown>(url, init);
  if (!Array.isArray(body)) throw new ApiError('The answer did not come from the shop’s server', 502);
  return body as T[];
}
export async function call<T>(url: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs, ...rest } = init ?? {};
  const r = await fetch(url, {
    ...rest,
    signal: rest.signal ?? timeLimit(timeoutMs ?? TIMEOUT_MS),
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
  });
  // Not JSON at all: on a failing connection something in between (a router's "no internet" page,
  // a sign-in page, a TV box's own offline screen) can answer 200 with a page of its own. That is
  // not the shop's server speaking, and must fail like a lost connection, never pass as an answer.
  const body = await r.json().catch(() => NOT_JSON);
  if (!r.ok) throw new ApiError((body as { error?: string } | null)?.error ?? `HTTP ${r.status}`, r.status);
  if (body === NOT_JSON) throw new ApiError('The answer did not come from the shop’s server', 502);
  return body as T;
}
