'use client';
// What the TV plays (app/board/sound.ts decides when). Everything goes through one Web Audio context,
// the one a click on the page switches on, and one queue, so two orders ready together are called in
// turn instead of over each other.
//  - The ding-dong and the soft note are drawn here, as bells: nothing to download.
//  - "Order 23, ready" is recorded clips when the shop has put them in public/voice: index.json saying
//    {"upTo": 150}, order.mp3, ready.mp3 and n/1.mp3 … n/150.mp3, stitched together. A number past
//    `upTo`, or no clips at all, uses the box's own voice when it has one, else the ding-dong alone.

const GAP_MS = 2000; // between the two times the number is said

function tone(c: AudioContext, f: number, t: number, len: number, vol: number) {
  const o = c.createOscillator(),
    g = c.createGain();
  o.type = 'sine';
  o.frequency.value = f;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + len + 0.05);
}
// a bell: a fundamental and a few higher partials that die away sooner
export function bell(c: AudioContext, f: number, t: number, len: number, vol: number) {
  for (const [m, v] of [
    [1, 1],
    [2.76, 0.5],
    [5.4, 0.25],
    [8.93, 0.12],
  ])
    tone(c, f * m, t, len / Math.sqrt(m), vol * v);
}
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export function dingDong(c: AudioContext): Promise<void> {
  const t = c.currentTime + 0.05;
  bell(c, 659, t, 1.6, 0.3);
  bell(c, 523, t + 0.55, 2.0, 0.3);
  return wait(1700);
}
export function softNote(c: AudioContext): Promise<void> {
  bell(c, 784, c.currentTime + 0.05, 1.1, 0.13);
  return wait(900);
}

// What is said, for the box's own voice; the clips say the same.
export const words = (token: string) => `Order ${token}, ready.`;

export interface Voice {
  say: (token: string) => Promise<void>;
}

export function makeVoice(c: AudioContext): Voice {
  let upTo = 0;
  const cache = new Map<string, Promise<AudioBuffer | null>>();
  const clip = (path: string) => {
    if (!cache.has(path))
      cache.set(
        path,
        fetch(path)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
          .then((b) => c.decodeAudioData(b))
          .catch(() => null),
      );
    return cache.get(path)!;
  };
  fetch('/voice/index.json', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { upTo?: unknown } | null) => {
      if (j && typeof j.upTo === 'number' && j.upTo > 0) {
        upTo = Math.floor(j.upTo);
        void clip('/voice/order.mp3');
        void clip('/voice/ready.mp3');
      }
    })
    .catch(() => {});

  const play = (b: AudioBuffer, at: number) => {
    const s = c.createBufferSource();
    s.buffer = b;
    s.connect(c.destination);
    s.start(at);
    return at + b.duration;
  };
  const recorded = async (token: string) => {
    const n = Number(token);
    if (!upTo || !Number.isInteger(n) || n < 1 || n > upTo) return false;
    const parts = await Promise.all([clip('/voice/order.mp3'), clip(`/voice/n/${n}.mp3`), clip('/voice/ready.mp3')]);
    if (parts.some((p) => !p)) return false;
    let at = c.currentTime + 0.05;
    for (const p of parts) at = play(p!, at) + 0.08;
    await wait((at - c.currentTime) * 1000);
    return true;
  };
  const spoken = (token: string) =>
    new Promise<void>((done) => {
      const s = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
      const voices = s?.getVoices() ?? [];
      if (!s || !voices.length) return done();
      const u = new SpeechSynthesisUtterance(words(token));
      const v = voices.find((x) => /en[-_]IN/i.test(x.lang)) ?? voices.find((x) => /^en/i.test(x.lang));
      if (v) u.voice = v;
      u.lang = v?.lang ?? 'en-IN';
      u.rate = 0.92;
      // a voice that never says it finished is stopped, so nothing piles up to play late
      const stuck = setTimeout(() => {
        s.cancel();
        done();
      }, 6000);
      u.onend = u.onerror = () => {
        clearTimeout(stuck);
        done();
      };
      s.speak(u);
    });
  return {
    say: async (token) => {
      if (!(await recorded(token))) await spoken(token);
    },
  };
}

// One queue for the whole page. A call waiting its turn is merged with the next, not queued behind
// it: in a rush the TV calls the newest few numbers once, instead of working through a backlog and
// calling numbers that were collected minutes ago. `still` says whether a number is still waiting.
const MAX_WAITING = 3;
// numbers waiting to be called, with new ones: each once, the newest few
export const merge = (waiting: string[], fresh: string[]) =>
  [...waiting.filter((t) => !fresh.includes(t)), ...fresh].slice(-MAX_WAITING);
let waiting: string[] = [];
let softWaiting = false;
let busy = false;
export function announce(
  c: AudioContext,
  v: Voice | null,
  whole: string[],
  part: boolean,
  still: (token: string) => boolean = () => true,
) {
  waiting = merge(waiting, whole);
  softWaiting = softWaiting || part;
  if (busy) return;
  busy = true;
  void (async () => {
    try {
      while (waiting.length || softWaiting) {
        const now = waiting.filter(still);
        waiting = [];
        const soft = softWaiting;
        softWaiting = false;
        // a whole order called out says all there is; a dish alone gets the soft note
        if (!now.length) {
          if (soft) await softNote(c);
          continue;
        }
        await dingDong(c);
        for (const t of now) {
          if (!v || !still(t)) continue;
          await v.say(t);
          await wait(GAP_MS);
          if (still(t)) await v.say(t);
          await wait(700);
        }
      }
    } catch {
      // a sound that fails never stops the next one
    } finally {
      busy = false;
    }
  })();
}
