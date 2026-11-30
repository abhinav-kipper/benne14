# When UPI is not working

One page for the owner and whoever runs the counter. The owner's phone gets a notification, "UPI is not working on the kiosk", when the payment provider fails to make a QR twice in a row for one customer (a single hiccup is tried again quietly and the customer just gets their QR).

## What customers see

The kiosk does not show a broken QR. The UPI tile turns grey and says "Not working right now". Nobody is charged and nothing reaches the kitchen unpaid. The UPI tile comes back after a minute for the next try.

- Card and Cash both off (the usual setting): the kiosk says "Please ask at the counter". The customer's order stays in the cart.
- Cash or Card on: the kiosk says "Please pay by cash below" (or card).

## What to do

1. Owner app → **Offers** → On the kiosk → turn **Cash** on. The kiosk shows it within a few seconds.
2. The customer orders on the kiosk as usual, picks Cash and comes to the counter.
3. Take the money (cash, or the shop's printed QR / soundbox).
4. Owner app → **Today** → the order waiting at the top → **Paid**. Only then does the kitchen get it, and the customer's number shows on the kiosk and the TV.
5. When the phone says "UPI is working again" (the first QR made after the trouble), turn **Cash** off.

## If the internet itself is down

The kiosk says "Please order at the counter" and the kitchen screen says orders are not arriving. Write orders on paper with a number, take payment on the printed QR or in cash, and enter nothing later: those sales are not in the app, so note the totals for the day's books.

## Good to know

- A customer who paid just before UPI stopped is not lost: the screens keep asking the payment provider, and the order goes to the kitchen when it answers.
- "Refund" in the owner app records the refund. The money itself is sent back from the Easebuzz dashboard.
- Why UPI stopped is in the owner app → System → Technical detail → Copy report.
