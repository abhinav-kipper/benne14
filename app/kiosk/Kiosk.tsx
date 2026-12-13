'use client';
// The kiosk: holds the cart and which screen is showing; each screen lives in ./screens.
import { PinGate } from '@/components/PinGate';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CatalogProvider } from '@/components/Catalog';
import {
  api,
  markKiosk,
  mayBeKiosk,
  ApiError,
  newKey,
  useAutoReload,
  useChallengeHeal,
  useAwake,
  useNightlyReload,
  usePoll,
  useServerUp,
  useWatch,
} from '@/lib/client';
import { cleanPhone, type DiscountRule, type KioskSays } from '@/lib/discounts';
import { asRule, offerWords, priceWithOffers } from '@/lib/offer';
import { hasReward, MIN_BILL, withReward } from '@/lib/loyalty';
import type { Order, OrderType, PayMethod } from '@/lib/orders';
import type { CartLine } from '@/lib/pricing';
import { useIdleWatch } from './idle';
import { useKioskMenu } from './menu';
import { note, useVisit } from './visit';
import { sameChoices, stillOffered } from './lines';
import { Cart } from './screens/Cart';
import { Done } from './screens/Done';
import { Home } from './screens/Home';
import { Idle } from './screens/Idle';
import { OfferCheer, useOfferCheer } from './screens/OfferCheer';
import { ItemSheet } from './screens/ItemSheet';
import { MenuScreen } from './screens/Menu';
import { Pay } from './screens/Pay';
import { forgetNudges, type Line, type Screen } from './screens/shared';
import { AtCounter } from './screens/AtCounter';
import { useStampCard } from './screens/StampAsk';
import { Upi } from './screens/Upi';
import { TestBanner, useTestPin } from './TestRun';

const UPI_RETRY_MS = 60_000;

// A fresh answer taken while a customer is paying: everything but what the number box said. The
// number was typed under the words the cart showed, and the order must say those, not newer ones.
const asShown = (cur: KioskSays, k: KioskSays): KioskSays => ({ ...k, waBill: cur.waBill, waReview: cur.waReview });
const TEST_RUN_MS = 20_000; // how often an idle or browsing kiosk asks whether a test run is on
const PAY_WAYS_MS = 4000; // how often the pay screens re-read the owner's Card and Cash switches

export default function Kiosk({ mock = false, testMode = false }: { mock?: boolean; testMode?: boolean }) {
  const [screen, setScreen] = useState<Screen>('home');
  const [type, setType] = useState<OrderType | null>(null); // asked at the end, in the cart
  const [cartLines, setLines] = useState<Line[]>([]);
  const [sheet, setSheet] = useState<{ itemId: string; editing?: string } | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState<DiscountRule | null>(null); // a discount code the server said works
  // What the cart asks for, as the owner switched it. Off until the server says otherwise.
  const [asks, setAsks] = useState<KioskSays>({ codes: false, phone: false, cash: false, card: false, stamps: false });
  const [offers, setOffers] = useState(false); // the stamp card's own tick box: offers on WhatsApp
  // Has staff set this tablet up as the shop's kiosk? null until the server has said. Only a clear
  // "no" shows the PIN pad: a failed request must not lock a working kiosk.
  const [enrolled, setEnrolled] = useState<boolean | null>(null);
  const [offerSetup, setOfferSetup] = useState(true);
  // UPI went unanswered a moment ago: the pay screen offers card and cash only until this time,
  // then tries UPI again (the gateway is usually back within minutes).
  const [upiOffUntil, setUpiOffUntil] = useState(0);
  const [popular, setPopular] = useState<string[]>([]); // best sellers, for the cart's suggestions
  const [orderId, setOrderId] = useState<string | null>(null);
  const [placed, setPlaced] = useState<Order | null>(null);
  const [idle, setIdle] = useState(false);
  const checkoutKey = useRef(newKey());
  const menuScroll = useRef<{ top: number; cat: string | null }>({ top: 0, cat: null });

  // The owner's menu, when it is read and whether it is here yet: ./menu.ts.
  const { catalog, known, noMenu, loadMenu } = useKioskMenu(screen);
  const lines = useMemo(() => stillOffered(cartLines, catalog), [cartLines, catalog]);
  // What the cart asks for and the best sellers are read each time the kiosk shows the start screen,
  // i.e. for every new customer.
  useEffect(() => {
    if (screen !== 'home') return;
    api
      .kiosk()
      .then((k) => {
        setAsks(k);
        setEnrolled(k.enrolled);
        // A working kiosk is remembered as one, so it is offered the PIN pad again if its key is ever
        // refused or lost; anything else is offered it only where mayBeKiosk says (a stranger's phone is not).
        if (k.enrolled) markKiosk();
        else setOfferSetup(mayBeKiosk());
      })
      .catch(() => {}); // keep the last answer if the request fails
    api
      .popular()
      .then((r) => setPopular(r.ids))
      .catch(() => {});
  }, [screen]);
  // While a customer is paying, keep asking which ways to pay the owner takes: when someone at the
  // UPI screen wants to pay by card, the owner switches Card on and it shows within seconds, with
  // the order as the customer built it. A failed request keeps the last answer.
  usePoll(
    async () => {
      const k = await api.kiosk();
      setAsks((cur) => asShown(cur, k));
    },
    PAY_WAYS_MS,
    screen === 'pay' || screen === 'upi',
  );
  // …and now and then on the other screens, so a test run started or ended by the owner shows on a
  // kiosk that is standing idle (TestRun.tsx). A failed request keeps the last answer.
  usePoll(
    async () => {
      const test = !!(await api.kiosk()).test;
      // only that one answer is taken here: the order a customer is building stays as they see it
      setAsks((cur) => (!!cur.test === test ? cur : { ...cur, test }));
    },
    TEST_RUN_MS,
    screen === 'home' || screen === 'menu' || screen === 'cart',
  );
  // Pick up a new version between customers, never mid-order; in a window between the kitchen's and the TV's.
  useAutoReload(screen === 'home', [20_000, 50_000]);
  useNightlyReload(screen === 'home', 5);
  useChallengeHeal(screen === 'home'); // shut out by the host's browser check: reload and pass it
  useAwake();
  useWatch('kiosk', screen);
  // While the shop can't take an order (Wi-Fi or database down) customers are sent to the counter.
  // Not on the payment and order-number screens: an order that exists must be seen through.
  const [up, serverSeen] = useServerUp(screen !== 'upi' && screen !== 'counter' && screen !== 'done');
  // Nor while an order is on its way to the server: a slow moment would otherwise flash "order at
  // the counter" between the customer's tap and their QR. That order answers for itself.
  const [placing, setPlacing] = useState(false);
  // …and a tablet that has never had the owner's menu and cannot get it has nothing to sell from.
  const closed = (!up || noMenu) && !placing && screen !== 'upi' && screen !== 'counter' && screen !== 'done';

  const testPay = useTestPin(); // a test run's pay step (TestRun.tsx)
  const closeTestPin = testPay.close;
  const reset = useCallback(() => {
    forgetNudges(); // the next customer has not seen the rows move
    setScreen('home');
    setType(null);
    setLines([]);
    setSheet(null);
    setName('');
    setPhone('');
    setOffers(false);
    setCode(null);
    setOrderId(null);
    setPlaced(null);
    setIdle(false);
    setAsking(false);
    setCartNote(null);
    closeTestPin();
    checkoutKey.current = newKey();
    menuScroll.current = { top: 0, cat: null };
  }, [closeTestPin]);

  // "Start over": with dishes chosen it asks first, so a slip of the finger can't wipe an order.
  const [asking, setAsking] = useState(false);
  const [cartNote, setCartNote] = useState<string | null>(null); // said once at the top of the cart
  const startOver = () => (lines.length ? setAsking(true) : reset());

  const lastTouch = useIdleWatch(screen, idle, setIdle);

  // Priced as the server will price it: a typed code or the open offer, whichever takes more off (lib/offer.ts).
  const offer = useMemo(() => asRule(asks.offer), [asks.offer]);
  const deal = useMemo(
    () => (lines.length ? priceWithOffers(lines, catalog, code, offer, type) : null),
    [lines, catalog, code, offer, type],
  );
  const priced = deal?.priced ?? null;
  // The order just reached the open offer: a popup says it is on the bill (screens/OfferCheer.tsx).
  // (closed for good, not hidden, when "Start over?" or "Still there?" comes up over it)
  const [cheer, endCheer] = useOfferCheer(
    deal?.from === 'open',
    () =>
      deal && (screen === 'menu' || screen === 'cart')
        ? {
            off: deal.priced.savings,
            was: priceWithOffers(lines, catalog, null, null, type).priced.total,
            now: deal.priced.total,
          }
        : null,
    asking || idle,
  );
  const count = priced?.itemCount ?? 0;
  // The visit's diary (./visit.ts): it reads these and gives nothing back. Not kept in a test run.
  useVisit({
    screen,
    idle,
    off: !!asks.test,
    orderId,
    total: priced?.total ?? 0,
    items: count,
    reached: deal?.from === 'open',
  });
  // The stamp card (only while the owner has it on): this number's card, and the free dish the
  // order will carry if the card has earned it. The server decides; this is what it will do.
  const stamp = useStampCard(asks.stamps, phone);
  const free = useMemo(
    () => (priced && stamp.card?.rewardDue ? (withReward(priced, catalog).lines.find((l) => l.reward) ?? null) : null),
    [priced, stamp.card, catalog],
  );
  // Does the placed order's bill have something to scratch: today's friend, or the free dish? Decided
  // when the order is placed, from the card as it was then.
  const [scratch, setScratch] = useState(false);

  const addLine = (l: CartLine) =>
    setLines((cur) => {
      const same = cur.find((x) => sameChoices(x, l));
      return same
        ? cur.map((x) => (x === same ? { ...x, qty: Math.min(20, x.qty + l.qty) } : x))
        : [...cur, { ...l, uid: newKey() }];
    });
  // The cart's suggestions add a dish as it comes: every pick-one choice at its default, no extras, no notes.
  // Written out in full so it merges with the same dish added from the sheet without changes.
  const quickAdd = (itemId: string, qty = 1) => {
    const item = catalog.items.find((i) => i.id === itemId);
    const choices: Record<string, string[]> = {};
    for (const g of item?.groups ?? [])
      if (catalog.groups[g].kind === 'one') choices[g] = [catalog.groups[g].defaultId!];
    addLine({ itemId, qty, choices, notes: [] });
  };
  const setQty = (uid: string, qty: number) =>
    setLines((cur) =>
      qty <= 0
        ? cur.filter((l) => l.uid !== uid)
        : cur.map((l) => (l.uid === uid ? { ...l, qty: Math.min(20, qty) } : l)),
    );
  const qtyOf = (itemId: string) => lines.filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);

  return (
    <CatalogProvider value={catalog}>
      <div className={`kiosk ${asks.test ? 'testing' : ''}`}>
        {asks.test && <TestBanner />}
        {testPay.sheet}
        {enrolled === false && !offerSetup && (
          <div className="k-setup" data-testid="kiosk-nothing">
            <div style={{ textAlign: 'center', padding: 40 }}>
              <h1 className="disp" style={{ fontSize: 64, lineHeight: 0.9 }}>
                Page not found
              </h1>
              <p style={{ color: 'var(--cream-3)', marginTop: 16, fontSize: 24 }}>There is nothing at this address.</p>
            </div>
          </div>
        )}
        {enrolled === false && offerSetup && (
          <div className="k-setup" data-testid="kiosk-setup">
            <PinGate
              title="Set up this kiosk"
              ask="Staff: enter the staff PIN once. Customers can then order on this tablet."
              note={null}
              onPin={(pin) =>
                api
                  .enrolKiosk(pin)
                  .then(() => setEnrolled(true))
                  .catch(() => {})
              }
            />
          </div>
        )}
        {closed && (
          <div className="k-counter" data-testid="counter-please">
            <div className="logo">
              Benne <i>14</i>
            </div>
            <h1 className="disp">
              Please order
              <br />
              at the <em>counter.</em>
            </h1>
            <p>This screen will be back in a moment.</p>
          </div>
        )}
        {screen === 'home' && <Home ready={known} onStart={() => setScreen('menu')} />}
        {screen === 'menu' && (
          <MenuScreen
            testMode={testMode}
            scrollMemo={menuScroll}
            qtyOf={qtyOf}
            onOpen={(id) => setSheet({ itemId: id })}
            lines={lines}
            setQty={setQty}
            count={count}
            total={priced?.total ?? 0}
            // (an order with a combo in it gets no offer)
            nudge={deal && offer && deal.from !== 'typed' && !deal.combos ? offerWords(deal.gross, offer).bar : ''}
            onCart={() => setScreen('cart')}
            onStartOver={startOver}
          />
        )}
        {screen === 'cart' && priced && (
          <Cart
            lines={lines}
            type={type}
            setType={setType}
            name={name}
            setName={setName}
            asks={asks}
            popular={popular}
            phone={phone}
            setPhone={setPhone}
            offers={offers}
            setOffers={setOffers}
            stampCard={stamp.card}
            free={free}
            code={code}
            onCode={async (typed) => {
              // The server decides; the cart only shows what it will charge.
              const r = await api.checkCode(
                typed,
                lines.map(({ uid: _u, ...l }) => l),
              );
              setCode(r.rule);
            }}
            onCodeRemove={() => setCode(null)}
            priced={priced}
            offer={offer}
            from={deal!.from}
            gross={deal!.gross}
            combos={deal!.combos}
            qtyOf={qtyOf}
            setQty={setQty}
            onEdit={(uid) => {
              const l = lines.find((x) => x.uid === uid)!;
              setSheet({ itemId: l.itemId, editing: uid });
            }}
            onAdd={quickAdd}
            onBack={() => setScreen('menu')}
            onStartOver={startOver}
            note={cartNote}
            onPay={() => {
              setCartNote(null);
              setScreen('pay');
            }}
          />
        )}
        {screen === 'cart' && !priced && <EmptyRedirect go={() => setScreen('menu')} />}
        {screen === 'pay' && priced && type && (
          <Pay
            priced={priced}
            lines={lines}
            type={type}
            name={name}
            free={free?.name}
            onBack={() => setScreen('cart')}
            noUpi={Date.now() < upiOffUntil}
            cash={asks.cash}
            card={asks.card}
            onChoose={async (m: PayMethod) => {
              let o: Order;
              note('method', m);
              // A test run: the staff PIN in place of a payment, then straight to the order number.
              const testPin = asks.test ? await testPay.ask() : null;
              setPlacing(true);
              try {
                if (testPin !== null) {
                  o = await api.placeTestOrder(
                    {
                      key: checkoutKey.current,
                      type,
                      name: name.trim() || null,
                      lines: lines.map(({ uid: _u, ...l }) => l),
                      code: deal!.from === 'typed' ? priced.discountCode : null,
                      expectTotal: priced.total,
                    },
                    testPin,
                  );
                  serverSeen();
                  setScratch(false);
                  setOrderId(o.id);
                  setPlaced(o);
                  setScreen('done');
                  return;
                }
                o = await api.placeOrder({
                  key: checkoutKey.current,
                  type,
                  name: name.trim() || null,
                  payMethod: m,
                  lines: lines.map(({ uid: _u, ...l }) => l),
                  // only a typed code that is actually taking money off (the open offer needs no code sent)
                  code: deal!.from === 'typed' ? priced.discountCode : null,
                  phone: asks.phone ? cleanPhone(phone) : null,
                  expectTotal: priced.total,
                  // sent only with the stamp card on, so an order without it is the request it always was
                  offers: (asks.stamps || asks.waBill) && cleanPhone(phone) ? offers : undefined,
                  // the number was typed under "Get your bill on WhatsApp": only then is a bill sent
                  bill: asks.waBill && !asks.stamps && asks.phone && cleanPhone(phone) ? true : undefined,
                  reward: free ? true : undefined,
                });
              } catch (e) {
                if (e instanceof ApiError) note('fail', e.status);
                // Something sold out meanwhile (the cart will show which), the stamp card moved on, or the
                // open offer was switched on or off: ask again, so what is shown is what will be charged.
                if (e instanceof ApiError && e.status === 409) {
                  loadMenu();
                  stamp.refresh();
                  void api.kiosk().then(setAsks, () => {});
                }
                // The server no longer offers something in this order as the kiosk sent it (the
                // owner changed the dish a moment ago). Fetch the menu and go back to the order, so
                // the customer sees it as it now is instead of a refusal they can do nothing about.
                if (e instanceof ApiError && e.status === 400) {
                  loadMenu();
                  setCartNote('The menu just changed. Please check your order, then continue.');
                  setScreen('cart');
                }
                if (e instanceof ApiError && e.status === 401) setEnrolled(false); // the staff PIN was changed: set up again
                throw e;
              } finally {
                setPlacing(false);
              }
              serverSeen(); // it just took an order: it is up, whatever the last check said
              const firstToday = !stamp.card || (stamp.card.today === 'none' && !stamp.card.rewardDue);
              setScratch(asks.stamps && !!cleanPhone(phone) && (hasReward(o) || (o.total >= MIN_BILL && firstToday)));
              setOrderId(o.id);
              setPlaced(o);
              // Card and cash wait for staff to confirm before any order number is shown. In test mode
              // cash counts as paid at once, so there is nothing to wait for.
              setScreen(m === 'upi' ? 'upi' : o.status === 'awaiting_cash' ? 'counter' : 'done');
            }}
          />
        )}
        {screen === 'counter' && placed && (
          <AtCounter
            order={placed}
            onPaid={(paid) => {
              setPlaced(paid);
              setScreen('done');
            }}
            onOther={() => {
              checkoutKey.current = newKey();
              setOrderId(null);
              setPlaced(null);
              setScreen('pay');
            }}
            onCancel={reset}
          />
        )}
        {screen === 'upi' && placed && (
          <Upi
            order={placed}
            mock={mock}
            onPaid={() => setScreen('done')}
            onOther={() => {
              checkoutKey.current = newKey();
              setOrderId(null);
              setPlaced(null);
              setScreen('pay');
            }}
            onCancel={reset}
            onDown={() => {
              checkoutKey.current = newKey();
              setOrderId(null);
              setPlaced(null);
              setUpiOffUntil(Date.now() + UPI_RETRY_MS);
              setScreen('pay');
            }}
          />
        )}
        {screen === 'done' && orderId && <Done orderId={orderId} first={placed} onDone={reset} scratch={scratch} />}

        {sheet && catalog.items.some((i) => i.id === sheet.itemId) && (
          <ItemSheet
            key={sheet.itemId + (sheet.editing ?? '')}
            itemId={sheet.itemId}
            editing={lines.find((l) => l.uid === sheet.editing)}
            inCart={lines.map((l) => l.itemId)}
            onClose={() => setSheet(null)}
            onAdd={(l, drinks) => {
              if (sheet.editing)
                setLines((cur) => cur.map((x) => (x.uid === sheet.editing ? { ...l, uid: x.uid } : x)));
              else {
                note('add', 'menu');
                addLine(l);
              }
              for (const [id, n] of Object.entries(drinks)) quickAdd(id, n);
              setSheet(null);
            }}
          />
        )}
        {cheer && offer && !closed && <OfferCheer cheer={cheer} offer={offer} onClose={endCheer} />}
        {asking && !idle && (
          <div className="k-idle" data-testid="start-over-ask">
            <div className="box">
              <h2 className="disp">Start over?</h2>
              <p>This clears your order and takes you back to the start.</p>
              <div className="btns">
                <button className="no" onClick={reset} data-testid="start-over-yes">
                  Yes, start over
                </button>
                <button className="yes" onClick={() => setAsking(false)} data-testid="start-over-no">
                  Keep my order
                </button>
              </div>
            </div>
          </div>
        )}
        {idle && (
          <Idle
            onStay={() => {
              lastTouch.current = Date.now();
              setIdle(false);
            }}
            onReset={reset}
          />
        )}
      </div>
    </CatalogProvider>
  );
}

function EmptyRedirect({ go }: { go: () => void }) {
  useEffect(() => {
    go();
  }, [go]);
  return null;
}
