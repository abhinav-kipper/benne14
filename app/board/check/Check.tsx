'use client';
// The TV sound check (/board/check): the sounds the board can play, a speaker test, and a report of
// what this browser allows, to pick a sound and find out why one is not heard.
import { useEffect, useRef, useState } from 'react';
import { bell, dingDong, softNote, words } from '../voice';

type Row = [string, string, 'ok' | 'bad' | 'warn' | ''];
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export default function Check({ net }: { net: { ip: string; city: string } }) {
  const ctx = useRef<AudioContext | null>(null);
  const master = useRef<GainNode | null>(null);
  const [state, setState] = useState('…');
  const [atLoad, setAtLoad] = useState('…'); // the sound's state before anyone clicked
  const [vol, setVol] = useState(1);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [server, setServer] = useState<Row>(['Server', 'checking…', '']);
  const [sent, setSent] = useState('');
  const [mounted, setMounted] = useState(false); // browser details exist only in the browser
  useEffect(() => setMounted(true), []);
  const say = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 12));

  useEffect(() => {
    const AC =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) {
      setState('no Web Audio');
      setAtLoad('no Web Audio');
      return;
    }
    const c = new AC();
    const g = c.createGain();
    g.connect(c.destination);
    ctx.current = c;
    master.current = g;
    setAtLoad(c.state);
    setState(c.state);
    c.onstatechange = () => setState(c.state);
    const wake = () => c.state !== 'running' && c.resume().catch(() => {});
    const kinds = ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'click'] as const;
    for (const k of kinds) window.addEventListener(k, wake, true);
    const sv = () => setVoices(window.speechSynthesis?.getVoices() ?? []);
    sv();
    window.speechSynthesis?.addEventListener?.('voiceschanged', sv);
    // can the box reach the shop's server, or does a security check page stand in the way?
    fetch('/api/health', { cache: 'no-store' })
      .then(async (r) => {
        const type = r.headers.get('content-type') ?? '';
        if (!type.includes('json'))
          setServer(['Server', `blocked: got a web page (${r.status}), not the app: a security check?`, 'bad']);
        else setServer(['Server', r.ok ? 'reached' : `answered ${r.status}`, r.ok ? 'ok' : 'bad']);
      })
      .catch(() => setServer(['Server', 'not reached (no internet?)', 'bad']));
    return () => {
      for (const k of kinds) window.removeEventListener(k, wake, true);
      c.close().catch(() => {});
    };
  }, []);
  useEffect(() => {
    if (master.current) master.current.gain.value = vol;
  }, [vol]);

  // every sound goes through `out`, so the volume slider applies to it
  const run = async (name: string, f: (c: AudioContext) => Promise<void>) => {
    const c = ctx.current;
    if (!c) return say(`${name}: no Web Audio here`);
    if (c.state !== 'running') await c.resume().catch(() => {});
    if (c.state !== 'running') return say(`${name}: sound is still OFF (${c.state})`);
    say(`${name}: playing`);
    await f(c);
  };
  // the voice.ts sounds draw to c.destination: route them through the volume by a proxy context
  const viaVolume = (c: AudioContext) =>
    new Proxy(c, {
      get: (t, k) => {
        if (k === 'destination') return master.current;
        const v = Reflect.get(t, k, t) as unknown;
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    }) as AudioContext;
  const tone = (pan: number) => (c: AudioContext) => {
    const o = c.createOscillator();
    const p = c.createStereoPanner();
    const g = c.createGain();
    o.frequency.value = 440;
    p.pan.value = pan;
    g.gain.setValueAtTime(0.0001, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.4, c.currentTime + 0.05);
    g.gain.setValueAtTime(0.4, c.currentTime + 1.8);
    g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + 2);
    o.connect(g).connect(p).connect(master.current!);
    o.start();
    o.stop(c.currentTime + 2.05);
    return wait(2100);
  };
  const speak = (text: string, v?: SpeechSynthesisVoice) =>
    new Promise<void>((done) => {
      const s = window.speechSynthesis;
      if (!s) {
        say('no voice in this browser');
        return done();
      }
      const u = new SpeechSynthesisUtterance(text);
      if (v) u.voice = v;
      u.lang = v?.lang ?? 'en-IN';
      u.rate = 0.92;
      u.volume = Math.min(1, vol);
      const t = setTimeout(() => {
        s.cancel();
        say('voice did not finish in 6 s');
        done();
      }, 6000);
      u.onend = () => (clearTimeout(t), done());
      u.onerror = (e) => (clearTimeout(t), say(`voice error: ${e.error}`), done());
      s.speak(u);
    });
  const pick = () =>
    voices.find((x) => /en[-_]IN/i.test(x.lang)) ?? voices.find((x) => /^en/i.test(x.lang)) ?? voices[0];

  if (!mounted) return null;
  const ua = navigator.userAgent;
  const chrome = /Chrome\/(\d+)/.exec(ua)?.[1];
  const rows: Row[] = [
    ['Sound now', state === 'running' ? 'ON' : `OFF (${state}) — click anywhere`, state === 'running' ? 'ok' : 'bad'],
    [
      'Sound when the page opened',
      atLoad === 'running' ? 'ON without a click (autoplay allowed)' : `${atLoad}: needs a click after every restart`,
      atLoad === 'running' ? 'ok' : 'warn',
    ],
    [
      'Voices in this browser',
      voices.length
        ? `${voices.length} (${pick()?.name ?? ''} ${pick()?.lang ?? ''})`
        : 'none: the voice cannot speak, only the bells',
      voices.length ? 'ok' : 'warn',
    ],
    server,
    ['Secure page (https)', window.isSecureContext ? 'yes' : 'no', window.isSecureContext ? 'ok' : 'bad'],
    ['Browser', chrome ? `Chrome ${chrome}` : ua.slice(0, 60), ''],
    [
      'Keeps settings after power-off',
      (() => {
        try {
          localStorage.setItem('b14.check', '1');
          return localStorage.getItem('b14.check') ? 'storage works now (lost if the box wipes it)' : 'no';
        } catch {
          return 'no storage';
        }
      })(),
      '',
    ],
    ['Screen', `${screen.width}×${screen.height}, page ${innerWidth}×${innerHeight}, zoom ${devicePixelRatio}`, ''],
    ['Shop address on the internet', `${net.ip}${net.city ? ` (${net.city})` : ''}`, ''],
    ['Online', navigator.onLine ? 'yes' : 'no', navigator.onLine ? 'ok' : 'bad'],
  ];

  const send = async () => {
    const detail = [
      ...rows.map(([k, v]) => `${k}: ${v}`),
      `Volume: ${Math.round(vol * 100)}%`,
      `UA: ${ua}`,
      `Voices: ${voices.map((v) => `${v.name} (${v.lang})`).join('; ') || 'none'}`,
      'Log:',
      ...log,
    ].join('\n');
    try {
      const r = await fetch('/api/log', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ source: 'board', message: 'NOTE: TV sound check report', detail }),
      });
      setSent(r.ok ? 'Sent. Tell Claude it is sent.' : `Not sent (${r.status})`);
    } catch {
      setSent('Not sent: no internet');
    }
  };

  return (
    <main className="tvcheck">
      <header>
        <h1>TV sound check</h1>
        <span className={`big ${state === 'running' ? 'on' : 'off'}`}>
          {state === 'running' ? 'Sound ON' : 'Sound OFF — click once anywhere'}
        </span>
      </header>
      <section className="grid">
        <div className="card">
          <h2>1 · Is the speaker working?</h2>
          <button onClick={() => run('Beep both sides', tone(0))}>Beep (2 s)</button>
          <button onClick={() => run('Beep left', tone(-1))}>Beep left only</button>
          <button onClick={() => run('Beep right', tone(1))}>Beep right only</button>
          <label>
            Volume {Math.round(vol * 100)}%
            <input
              type="range"
              min={0.1}
              max={2}
              step={0.1}
              value={vol}
              onChange={(e) => setVol(Number(e.target.value))}
            />
          </label>
        </div>
        <div className="card">
          <h2>2 · Which sound?</h2>
          <button onClick={() => run('A Ding-dong', (c) => dingDong(viaVolume(c)))}>A · Ding-dong</button>
          <button onClick={() => run('B Soft note', (c) => softNote(viaVolume(c)))}>
            B · Soft note (one dish ready)
          </button>
          <button
            onClick={() =>
              run('C Single bell', async (c) => {
                bell(viaVolume(c), 880, c.currentTime + 0.05, 1.4, 0.3);
                await wait(1400);
              })
            }
          >
            C · Single bell
          </button>
          <button
            onClick={() =>
              run('Full call', async (c) => {
                await dingDong(viaVolume(c));
                await speak(words('23'), pick());
                await wait(2000);
                await speak(words('23'), pick());
              })
            }
          >
            Full call: ding-dong + “Order 23, ready” ×2
          </button>
        </div>
        <div className="card">
          <h2>3 · The box’s voices</h2>
          {voices.length === 0 && <p>No voices: the TV can only play the bells until the recorded voice is added.</p>}
          {voices.slice(0, 6).map((v) => (
            <button key={v.voiceURI} onClick={() => run(`Voice ${v.name}`, () => speak(words('23'), v))}>
              {v.name} · {v.lang}
            </button>
          ))}
        </div>
        <div className="card wide">
          <h2>4 · Report</h2>
          <table>
            <tbody>
              {rows.map(([k, v, s]) => (
                <tr key={k} className={s}>
                  <td>{k}</td>
                  <td>{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button className="send" onClick={send}>
            Send report
          </button>
          {sent && <b className="sent">{sent}</b>}
        </div>
        <div className="card wide">
          <h2>What happened</h2>
          <ol>
            {log.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ol>
        </div>
      </section>
    </main>
  );
}
