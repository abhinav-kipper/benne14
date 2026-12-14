// The dial's click (StoreDial.tsx): a short tick, made by the browser itself (no sound file), for
// each mark the ruler passes; a set of five clicks a little deeper, like a detent. iPhones have no
// buzz for web pages, so this is what they feel. It plays only after a touch (the browser's rule),
// and a phone on silent stays silent.
let ctx: AudioContext | null = null;
let last = 0;

// the first touch on a dial makes the sound possible
export function wake() {
  try {
    const A =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!A) return;
    ctx ??= new A();
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null; // no sound on this phone; the dial works the same
  }
}

export function click(major: boolean) {
  if (!ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  if (now - last < 0.028) return; // a fast flick passes marks quicker than ears can count
  last = now;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(major ? 1250 : 2100, now);
  o.frequency.exponentialRampToValueAtTime(major ? 700 : 1300, now + 0.02);
  g.gain.setValueAtTime(major ? 0.22 : 0.13, now);
  g.gain.exponentialRampToValueAtTime(0.0001, now + (major ? 0.035 : 0.022));
  o.connect(g).connect(ctx.destination);
  o.start(now);
  o.stop(now + 0.05);
}
