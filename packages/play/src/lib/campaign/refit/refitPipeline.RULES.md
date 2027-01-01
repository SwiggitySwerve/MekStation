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
- A refit starts from a design on record: the unit's design reference, or for a
  unit without one the configuration the campaign holds for it. A unit with
  neither cannot be refit, as there is nothing to price it against; the refit
  editor says so and builds nothing.
- An order names the complete design the unit becomes (`targetDesign`), saved
  to the library when it is ordered. The server keeps a copy from that save on,
  so later library edits cannot change or stop the refit. On completion the
  roster unit, its repair limits and its stored copy move to that design
  together. Damage from before the refit stays with the locations, bins and
  parts the new design keeps or moves. A part the design no longer has takes
  its damage with it, and its open repair ticket is cancelled. An order that
  recorded no parts keeps all damage and tickets.
- Battles from before the refit still open with the design they were fought
  with. The server keeps the replaced built-in copy and gives it out only for
  the digest the battle recorded; a battle holds its own custom designs.
- A refit can finish while the unit's battle is still open. Its hits then
  follow the parts through every refit since the launch
  (`refitsToCarryHitsThrough`), by the same rule as damage from before.
- Orders from before designs were recorded cannot be finished without guessing
  weapons and armor placement. The day step cancels them with a warning.
- Work is paid for when it is ordered, in the same campaign change, at the
  price of the parts it fits under the campaign's price options
  ([prices](../repair/supplyPrice.ts), [payment](../repair/orderPayment.ts)).
  An order the campaign cannot pay for is refused before its design is saved.
  The order keeps what was paid (`price`); an older order has none.
  It is saved on its own (`saveTrade`). One the server refuses, or that cannot
  be saved, is taken back whole: money, stored parts and ordered parts. So no
  refused order is ever worked on, when cancelling would return nothing.
  Cancelling before any hour of work returns it. Afterwards nothing comes
  back, as in MekHQ. An order takes the stored parts it uses at once.
- A refit that must still buy a part the campaign may not order is refused,
  naming each part once; parts in stores can still be fitted
  (`refitPartLimits`, which asks `partOrderRefusal` and `systemPartRefusal`).
  The refit bar, the editor's issue list and the order read the same answer.
  In a campaign refit it takes the place of the editor's check against the
  design's own year (`BattleMechIntroductionYear`), so with the campaign's year
  limit off no year is asked about. A running order is not asked again. The server does not ask it
  either; it checks the work and the price
  ([what it checks](../finances/savedMoneyRefusal.RULES.md)).
- Old saves may contain duplicate open orders. Reads and serialization
  preserve every order. The day processor pauses all orders for that unit,
  reports a warning and continues unrelated units. Explicit cancellation
  by order ID resolves the conflict without choosing a target implicitly.
  The server refuses a save that opens a second refit for a unit
  (`savedRefitRefusal`); duplicates it already stores stay savable.
- Campaign actions refuse guest writes and stale campaign contexts before
  mutation. Host changes use the existing versioned campaign save path.
  Refits have no dedicated journal intent; no protocol is introduced here.

## Class, time and price

[refitWork](refitWork.ts) compares the unit as it is with its new design and
answers all three, as MekHQ does (`Refit.java` 544-1137, 1735-1833,
`RefitClassGrader.java`). An order keeps the answer it was placed with, so a
later rule never changes a running refit. Orders from before MekHQ's classes
keep their old class, price and time.

- The class is that of the biggest change. A: parts off, armor. B: a part where
  another came out, a turned part, the heat sinks inside the engine. C: a part
  where nothing came out, or moved to another location. D: a part across
  locations, CASE where there was none, the gyro. E: the engine or the cockpit.
  F: the internal structure, the myomer, or a fixed part of an Omni. An Omni
  that changes only pods is a pod swap: 30 minutes for each location.
- The time is every part's own time, in and out, times the class: 2, 3, 5, 8, 9
  and 10 for A to F, in whole hours.
- The price is that of the parts the unit did not have
  ([refitParts](refitParts.ts)). Taking off, moving and labor are free. Armor
  is bought only for the points the whole unit gains.
- Work beyond Class B costs the unit one quality level when it is done, as no
  refit kit is used (`Refit.java` 1670-1701), whether or not the campaign
  checks maintenance: quality also sets the price the unit sells for. The order
  records it (`costsQuality`), so older orders cost nothing.
- Quirks, and other slots inside the same location, need no work. A refit that
  changes nothing else is refused, as MekHQ grades it as no change.
- A new engine, gyro, cockpit, armor or structure obeys the same limits as a
  part order: price groups, technology, level and year. With the matching
  options the level follows the year and the year follows the faction, by
  MegaMek's facts of that type (`systemTechnology.ts`). The bar says so before
  the order.
- Parts in stores go in first and are not paid for ([refitStores](refitStores.ts),
  `Refit.java` 1373-1405); the part limits ask only about what is bought. The
  order takes them out of stores at once and puts them back when it is
  cancelled before work starts. A stored part must say that it fits: equipment,
  heat sinks, armor points of the type, an engine with its rating and tons, a
  gyro with its type and tons, a cockpit with its type, a frame with its
  location, unit tons, structure and myomer, an actuator of a unit of the same
  weight, and rounds of the same ammunition from any bin (never converted from
  another kind).
- A repair asks for an actuator of the unit's weight
  (`MekActuator.java` 130-133). One of unknown weight, from an older save, still
  fits and is used last; a ticket of an older save takes any weight.
- [refitTakenOff](refitTakenOff.ts) records the parts to remove when planning
  a refit. When work ends, [refitSpares](refitSpares.ts) checks which parts
  can enter stores (MekHQ e7adc2c6f `Refit.java:2207-2289`). These include weapons and
  other items, actuators, heat sinks (also those out of the engine), the
  engine, gyro, cockpit and frames. Engine, gyro, cockpit and frames are named
  for what they fit; items and actuators record the unit's weight. Not kept: a
  center torso, a limb with a bad hip or shoulder, what was in a lost location,
  and anything damaged, as stores record no damage
  (an item is matched to damage by its slots, then by its name). The order lists the parts
  (`toStores`), so an older order puts there only what it lists.
- A part is counted once. It enters stores only on the day the work ends, so a
  cancelled refit adds none; the lot is named by order and part, so adding it
  again changes nothing; and an item that only moves is not taken off.
- Not kept yet: the rounds in a removed bin, CASE and armor points of a type
  the unit gives up. A part from an Omni pod is kept as the plain part.
- What stores lack is taken next from orders on their way there
  (`Refit.java` 1408-1446). The share of the order is set aside for the refit
  (`takenOver`), is not paid for again and is waited for. Cancelled before work
  starts, it is an ordinary order again, or a spare in stores if it has
  arrived. An order still looked for is not taken. A share never takes the ID
  of one refunded that day (`setAsideForRefit`), as the server takes one refund
  for each ID.
- Ammunition that is still missing is bought in whole tons of each kind, and
  armor in lots of five tons. What the unit does not hold goes into stores with
  the finished refit, as in MekHQ (`Refit.java` 1229-1237, 1273-1290,
  2358-2363). Armor other than standard is kept under its type; a repair of a
  unit with that type uses it first where it covers the whole location.
- The bought parts go on the campaign's shopping list, one order for each kind,
  rated by its own technology and marked with the refit
  ([refitDelivery](refitDelivery.ts)). They are searched for and delivered like
  other orders; a failed search is tried again. No hour is worked until all
  have arrived, and what arrives goes to the refit, not to stores. Their orders
  cost nothing themselves, cannot be cancelled on their own, and are removed
  when the refit is cancelled before work starts (the refund covers them).
  Orders saved before this have no such orders and go on as before.
- In a campaign that bars extinct parts a refit can still order one and then
  waits until it is cancelled, as in MekHQ. Only a part barred on the day of the
  order waits so (`barredWhenOrdered`): what was paid for while it could be had
  is looked for to the end. The refit bar names such parts before
  the order (`barredParts`).
- Each new order gets a technician of its own ([refitTechnicians](refitTechnicians.ts)):
  the most skilled one on duty who has no refit yet, as maintenance hands out
  its checks. With nobody free the workshop does the work. Who leaves duty is
  replaced by the best one free, and is back on the refit when back on duty.
  MekHQ pauses the refit until the player picks someone; nobody is picked by
  hand here. An older order records none and is finished by the best on duty.
- Refits still take no hours from repairs or maintenance, so their technicians
  go on doing both.
- When the hours are done that technician rolls
  ([refitCheck](refitCheck.ts)): skill, the class's difficulty, the
  [repair site](../maintenance/repairSite.ts) of the active contract and the
  unit's upkeep quirks. A failed roll starts the hours over, once; the second
  end needs no roll. The order records the difficulty, so older orders finish without a
  roll. Work done before a failed roll still counts as started: nothing is paid
  back.

## Pinned MekHQ

At `e7adc2c`, `MekHQ/src/mekhq/campaign/parts/Refit.java`:
`begin` (1173) refuses an already refitting unit; `cancel` (1919) clears
the refit, releases parts and removes procurement without a cash refund;
`releaseNewPart` (1950) returns acquired spares through the quartermaster,
retains arrival/brand-new data and avoids unobtained parts. Installed parts
remain installed and ammunition is unloaded. `ForceShoppingList.java`
`removeOrdersForRefit` (195) retains purchased parts in transit. `Unit.java`
(8297) holds one nullable refit per unit.

MekStation differs on cancel: an unstarted refit is refunded, so its ordered
parts are dropped, arrived or not.
