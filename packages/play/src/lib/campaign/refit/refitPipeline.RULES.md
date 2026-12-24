# Refit order lifecycle

The refit package owns order status, admission and conflict rules. Consumers
use its predicates instead of repeating status classifications.

- Active means `in-progress`, preserving K6 deployment readiness exactly.
- Open means `proposed` or active. A new order requires no other open order
  for the owned campaign unit. Terminal history does not reserve the unit.
- Cancellation changes only an open order's status to `cancelled`.
  Completed and cancelled orders are terminal no-ops. Hours, validation
  history, estimates and targets remain intact. Cancelled orders cannot
  advance, consume hours or apply their target configuration.
- An order names the complete design the unit becomes (`targetDesign`), saved
  to the library when it is ordered. The server keeps a copy from that save on,
  so later library edits cannot change or stop the refit. On completion the
  roster unit, its repair limits and its stored copy move to that design
  together. Damage from before the refit stays with the locations, bins and
  parts the new design keeps or moves. A part the design no longer has takes
  its damage with it, and its open repair ticket is cancelled. An order that
  recorded no parts keeps all damage and tickets.
- Orders from before designs were recorded cannot be finished without guessing
  weapons and armor placement. The day step cancels them with a warning.
- Work is paid for when it is ordered, in the same campaign change, at the
  order's estimate under the campaign's price options
  ([prices](../repair/supplyPrice.ts), [payment](../repair/orderPayment.ts)).
  An order the campaign cannot pay for is refused before its design is saved.
  The order keeps what was paid (`price`); an older order has none.
  Cancelling before any hour of work returns it. Afterwards nothing comes
  back, as in MekHQ. Orders reserve no parts.
- A refit that must still buy a part the campaign may not order is refused,
  naming each part once; parts in stores can still be fitted
  (`refitPartsRefusal`, which asks `partOrderRefusal`). It is checked when the
  order is placed, from the saved design's critical slots, so the design stays
  in the library. A running order is not asked again. The server has no refit
  admission check.
- Old saves may contain duplicate open orders. Reads and serialization
  preserve every order. The day processor pauses all orders for that unit,
  reports a warning and continues unrelated units. Explicit cancellation
  by order ID resolves the conflict without choosing a target implicitly.
- Campaign actions refuse guest writes and stale campaign contexts before
  mutation. Host changes use the existing versioned campaign save path.
  Refits have no dedicated journal intent; no protocol is introduced here.

## Pinned MekHQ

At `e7adc2c`, `MekHQ/src/mekhq/campaign/parts/Refit.java`:
`begin` (1173) refuses an already refitting unit; `cancel` (1919) clears
the refit, releases parts and removes procurement without a cash refund;
`releaseNewPart` (1950) returns acquired spares through the quartermaster,
retains arrival/brand-new data and avoids unobtained parts. Installed parts
remain installed and ammunition is unloaded. `ForceShoppingList.java`
`removeOrdersForRefit` (195) retains purchased parts in transit. `Unit.java`
(8297) holds one nullable refit per unit.

MekStation does not yet represent those reservations or purchases; K8
implements the lifecycle rules over facts actually recorded on its orders.
