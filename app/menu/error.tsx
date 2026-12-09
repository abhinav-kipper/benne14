'use client';
// The menu page could not be drawn. Say so plainly and send the customer to the kiosk, which has
// the same menu: never the framework's own error page on a customer's phone.
import './menu.css';

export default function MenuError() {
  return (
    <div className="pmenu">
      <header>
        <img className="logo" src="/brand/benne14-logo.webp" alt="benne 14 — Authentic Bangalore Dosa" />
      </header>
      <p className="down" data-testid="menu-down">
        The menu could not load just now. Please see it on the kiosk.
      </p>
      <div className="bar" data-testid="menu-bar">
        <b>Order at the kiosk</b>
        <span>Get your token. We&rsquo;ll call it.</span>
      </div>
    </div>
  );
}
