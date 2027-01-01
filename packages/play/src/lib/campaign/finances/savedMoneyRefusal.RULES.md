# What the server checks before it stores a campaign

A campaign is one record that the page saves whole. Days, repairs and trades are worked out in the page. Before the [item route](../../../../../../src/pages/api/campaigns/%5Bid%5D.ts) stores a save, [`savedMoneyRefusal`](savedMoneyRefusal.ts) compares it with the stored record. A refusal answers 403 with code `MONEY_MISMATCH`, names the reason and stores nothing. A save built on an older version gets the ordinary conflict answer instead.

- **Payment identity.** [Each payment](savedLedger.ts) keeps its ID, type and exact amount. A save can add an ID once. Equal amounts for different sales or orders have different IDs. Older saves may already contain repeated IDs. Every old entry must still match, and the save cannot add another copy. A retry of the same write gets the original receipt before these checks run. A new save that includes the same payment twice is refused in full because its balance and inventory may already include both copies.
- **Ledger order.** In a solo campaign, stored entries keep their positions. New entries follow, and the balance is the stored one with those entries applied. Before sending unsaved edits, [the browser checks the same history](../persistence/campaignPendingWrite.ts). An older browser could undo a payment after losing its receipt, even when it knew the right version. In that case the player chooses whether to take the server copy. The local edits stay available until then.
- **Purchase.** The unit was offered in the stored market and its price was paid, by the same `purchaseUnit` as in the page. A unit from the market without a payment is refused, unless the campaign gets units for free.
- **Unit sale.** The unit was on the stored roster, has left it and brings no more than the design kept on the server is worth (`storedSalePrice`).
- **Part sale.** It brings no more than the lots that left the stores.
- **Order.** A part ordered on the stored day was paid at its price. The lower price counts when options or repairs changed in the same save. The parts a refit ordered are left out: the refit's price paid for them and they never enter stores. An order and the batches split off it are judged together: what they still wait for of each part may be split or arrive, but whatever it grows by has to be paid. Units in stores do not go back on their way.
- **Refit.** [`savedRefitCheck`](../refit/savedRefitCheck.ts) works a new order out again from the unit's stored copy and the library version it names, with the page's own functions ([`storedRefitWork`](../../../../../server/src/services/campaignPersistence/storedRefitWork.ts)). It may not claim fewer hours, an easier roll, no loss of quality or more spares than that work gives, and on the day it was ordered the ledger holds its price. A running order keeps the hours, roll, loss of quality and spares it was stored with, whatever rules it was ordered under.
- **Refund.** It follows a payment of the same order, at the campaign's refund share, once, and the order is closed. Units found before the rest are a batch with a refund of their own; all refunds of one order stay within its payment. Each unit is an equal part of the payment, and only units that left the list are refunded; units already in stores are not.
- **Recruit.** The person cost what the stored offer says.
- **Training.** The step cost its price and the balance covers it. The experience is taken in the transaction that stores the save (`trainSavedPilots`), so neither happens without the other.

Every trade of the page first saves what is unsaved (`saveBeforeTrade`, `saveTrade`), then saves the trade on its own. So the stored record is the one whose price the player saw, and a refused trade is taken back, unless the campaign changed since or the server may have stored it already.

In a co-op campaign, and in any campaign a live host holds, the host's commands also move the money, and the stored row can lag behind them. The server accepts a different order of entries and checks each payment and trade. It leaves the running balance to the host.

Not checked: what a campaign day earns and costs, contract payments, loans, and orders placed on a day that passed before the save, a refit's price included. The page works these out, and the server sees only that they add up. Nor is it checked where the parts in stores come from: deliveries, salvage and repairs all move them.

Of a refit, these stay with the page:

- how many hours are done and whether its parts have arrived;
- where its stored parts came from, as with all stores;
- a planet's cost reduction: with the option on, half the price is enough, because the server does not read the star map here;
- a refit it cannot compare: the unit has no stored copy (older saves) or another refit of it finished since the stored save, or a three-legged cockpit turned the 'Mech into a Tripod when it was saved.
