import type { Viewport } from 'next';
import { mergeCatalog, photoFor, placeholderFor, type MenuItem } from '@/lib/menu';
import { menuPage } from '@/lib/menupage';
import { getStore } from '@/lib/store';
import { timed } from '@/lib/server';
import { Seen } from './Seen';
import './menu.css';

// The menu on a customer's own phone, from the QR on the table card. Open to anyone on purpose: it
// shows what the kiosk shows and takes nothing in. No order can be placed from here (orders need the
// kiosk's key, lib/kioskkey.ts); the bar at the foot sends people to the kiosk.
export const dynamic = 'force-dynamic'; // the owner's prices and "sold out" as they are now

// A phone page may be pinch-zoomed (the kiosk, kitchen and TV stay locked: see app/layout.tsx).
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  userScalable: true,
  themeColor: '#FBF7EF',
};

// Reached from the table card, not from a search: keep it out of search results.
export const metadata = {
  title: 'benne 14 — Menu',
  description: 'The menu at benne 14, Authentic Bangalore Dosa. Order at the kiosk in the shop.',
  robots: { index: false, follow: false },
};

const Logo = () => <img className="logo" src="/brand/benne14-logo.webp" alt="benne 14 — Authentic Bangalore Dosa" />;

function Photo({ item }: { item: MenuItem }) {
  const src = photoFor(item);
  return src ? <img src={src} alt="" loading="lazy" /> : <div className="nophoto">{placeholderFor(item)}</div>;
}

const Bar = () => (
  <div className="bar" data-testid="menu-bar">
    <b>Order at the kiosk</b>
    <span>Get your token. We&rsquo;ll call it.</span>
  </div>
);

export default async function MenuPage() {
  let page: ReturnType<typeof menuPage>;
  try {
    const o = await timed('menu.page', () => getStore().getOverrides(), true);
    // Drafts are the owner's own business until published, as in GET /api/menu.
    page = menuPage(mergeCatalog({ ...o, custom: (o.custom ?? []).filter((c) => c.live) }));
  } catch {
    // Without the owner's changes the prices could be wrong: say so and point to the kiosk.
    return (
      <div className="pmenu">
        <header>
          <Logo />
        </header>
        <p className="down" data-testid="menu-down">
          The menu could not load just now. Please see it on the kiosk.
        </p>
        <Bar />
      </div>
    );
  }
  const { hero, sections } = page;
  return (
    <div className="pmenu" data-testid="phone-menu">
      <header>
        <Logo />
        <span className="gst">Prices + 5% GST</span>
      </header>
      <nav aria-label="Sections">
        {sections.map((s) => (
          <a key={s.id} href={`#sec-${s.id}`}>
            {s.name}
          </a>
        ))}
      </nav>
      {hero && (
        <section className={`hero ${hero.soldOut ? 'out' : ''}`} data-testid="menu-hero">
          <Photo item={hero} />
          <span className="tag">House special</span>
          <div className="hb">
            <h1>{hero.name}</h1>
            <div className="amt">
              <span className="price">₹{hero.price}</span>
              {hero.soldOut && <span className="soldout">Sold out</span>}
            </div>
          </div>
        </section>
      )}
      {sections.map((s) => (
        <section key={s.id} id={`sec-${s.id}`} className="sec">
          <h2>{s.name}</h2>
          {s.items.map((i) => (
            <div key={i.id} className={`row ${i.soldOut ? 'out' : ''}`} data-testid={`dish-${i.id}`}>
              <div className="ph">
                <Photo item={i} />
              </div>
              <div className="t">
                {i.special && <span className="tag">House special</span>}
                <h3>{i.name}</h3>
                {i.desc && <p>{i.desc}</p>}
              </div>
              <div className="amt">
                <span className="price">₹{i.price}</span>
                {i.soldOut && <span className="soldout">Sold out</span>}
              </div>
            </div>
          ))}
        </section>
      ))}
      <Bar />
      <Seen />
    </div>
  );
}
