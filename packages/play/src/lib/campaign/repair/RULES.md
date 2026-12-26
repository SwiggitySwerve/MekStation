# Campaign repair tickets

This module owns campaign ticket repair application, active-work classification and safe terminal pruning. It does not own salvage acceptance, roster readiness caches, prices or the standalone repair store.

## Pinned completion behavior

Rules follow MekHQ e7adc2c6f3b17ec8ad243d30843e22207fe935e4:

- `MekHQ/src/mekhq/gui/adapter/TaskTableMouseAdapter.java:168-175,249-259` routes normal GM fix through `succeed()` just like normal successful work.
- `MekHQ/src/mekhq/campaign/parts/Part.java:1433-1435,1515-1525` clears hits/settings through `fix()` on success.
- `MekHQ/src/mekhq/campaign/parts/Armor.java:365-374,463-468` limits the armor restored to stock available and consumes only that stock. With zero stock, normal GM fix restores zero armor; it does not conjure parts.
- `MekHQ/src/mekhq/gui/adapter/TaskTableMouseAdapter.java:221-245` separately handles `FIX_GM_ACQUIRE`, explicitly supplying armor/ammunition/replacements. That acquire operation is not K7 completion.

Therefore GM completion bypasses elapsed work time but blocks an atomic ticket when required parts are missing. It must have the target unit state. It reuses `applyCompletedRepair`, including the existing caps, missing-max fallbacks and per-kind behavior. Existing matched/reserved-part consumption rules remain owned by partsInventory; K8 owns changes there.

## Paying for supplies

Labor is free. Parts are paid for when they are ordered, at the [supply prices](supplyPrice.ts) the Solo workshop charges (owner decision of 24 December 2026): a component costs its equipment catalog price (`costCBills`) and a round its share of its bin's `costPerTon`. Armor, structure and whatever the catalog prices at nothing are priced from the unit they are for, as MekHQ prices a spare part ([system part cost](../../../../../engine/src/lib/unit-cost/systemPartCost.ts)): a point of armor is its type's price per ton over its points per ton, a point of structure its location's MekHQ price over the location's points, and engine, gyro, cockpit, sensors, life support, actuators, jump jets and items priced by the unit follow their MekHQ or MegaMek formula. Only BattleMechs are priced this way, combat vehicles for armor and engine, and battle armor for suits and their armor. Flat stand-in rates (625 a point of armor, 1,250 of structure, 100 a round, 10,000 a component) remain for an order for no unit, a part MekHQ does not sell alone (hip, shoulder), patchwork armor, a design that lacks the data and every other unit type; `isStandInPrice` says which. Part sales, restocking, employer support and the value of salvaged parts use the same prices. Orders are paid under `payForRepairs`, `payForAmmunition` and `acquisitionCostMultiplier`. An order for stores belongs to no unit, so only the part's own technology raises its price. An order the campaign cannot pay for is refused. The [order](orderPayment.ts) keeps what was paid, and cancelling it before it arrives returns the share the campaign option `cancelledOrderRefundMultiplier` sets. The day step never charges, so a day played twice cannot charge twice. Orders from older saves were free and return nothing.

## Second battles

[Settlement](../processors/repairQueueBuilderProcessor.ts) considers the newly applied match, and the day processor every retained one. Before the existing ticket builder computes the deficit, [reconciliation](repairQueueBuilder.reconcile.ts) offsets the points already reserved by active tickets for that unit, location and kind or ammunition bin. A component replacement covers one matching destroyed component. The offset uses a temporary view capped at the recorded maxima. It changes neither saved condition nor existing tickets.

A second battle with no additional damage creates no duplicate work, in Solo or on a campaign day. The day processor also cancels a battle ticket that repeats another battle's ticket and has no damage left to cover, which clears the full shortages older saves queued again after each battle. Cancelled and completed tickets reserve nothing. A physically Ready unit can still have an ammunition ticket. The [readiness rules](../readiness/selectUnitReadiness.RULES.md) distinguish queued warnings from blocking work.

The [Solo workshop](../recovery/RULES.md) uses the same ticket completion and stock rules. A generated component ticket identifies a single destroyed slot. Manual tickets without a slot replace one matching component. Reconciliation and completion use the same matcher. The [shift processor](../processors/repairProgressProcessor.ts) absorbs only subtraction noise at a shift boundary. For example, two armor jobs of 14 and 26 points plus one replacement finish in eight hours. One additional point needs another shift.

Rebuilding a location restores `combatReady` only when that location is the center torso. Any other repair leaves the flag as it was, so an arm cannot bring back a unit with a destroyed engine.

A vehicle's motive system and its wounded crew positions are component tickets without a part: they take the hours of a component and nothing from stores. MekHQ has no replacement for a motive system either (`MekHQ/src/mekhq/campaign/parts/MotiveSystem.java:163-166`).

## One job for each place

A unit has one open job for each location's armor, each location's structure and each ammunition bin ([`oneJobPerPlace.ts`](oneJobPerPlace.ts)). New damage there makes the job larger; it does not add another. Before December 2026 every failed maintenance check added one. The next day that is advanced joins them, on the campaign's one device that advances the day; loading a save changes nothing.

- The job that stays is the one already begun, or else the first in work order. Hours worked on any of them count, and the points add up, to no more than the damage there. Jobs left at a place without any damage keep the points they ask for, as before. No parts were taken for an unfinished job, so none are lost.
- Armor and ammunition are done as far as the parts in stores go, in the hours of those points or one load of the bin; the rest waits (`Armor.java:365`, `:510-515`, `:545`; `AmmoBin.java:435-461`, `:784-800`).
- Structure is one job for the whole location, as in MekHQ (`MekLocation.java:482-560`), and waits for everything it needs. Our own rule is that it takes a part for each point.
- The log has one line for each unit whose repairs wait, with their number.

## Lost locations

A location destroyed in a battle takes everything mounted in it ([`withPartsLostIn`](damagedParts.ts)): each weapon, heat sink, jump jet, actuator and other item is on the repair list and needs a new part, and its ammunition bins are empty. A side torso takes its arm, so what the arm held goes too. Engine, gyro, sensor and life support slots there count as hits on that one system. Structure such as Endo Steel or Ferro-Fibrous is no part and is never asked for.

- MegaMek marks the mounts of a destroyed location destroyed and those of a limb that was blown off missing (`MULParser.java:3454-3512`); MekHQ wants a new part for both (`EquipmentPart.java:459-491`). It re-attaches a blown-off limb without a new one in 180 minutes (`MekLocation.java:494-500`). See "Blown-off limbs" below.
- Blowing a limb off hits every slot in it. Those hits ask for each part once and for no structure ([`listedOnce`](damagedParts.ts)).
- A part already on the list is not added again, and a location lost before the battle adds nothing. Units damaged before 25 December 2026 therefore keep the shorter list they have.
- Repairing the location brings back its structure only. A rebuilt arm has no laser until the laser is replaced.
- A weapon split between two locations (118 catalog 'Mechs) is lost with either of them. The save names only the inner one; the other is read from the design at each load and settlement and kept in memory for each unit and version of its design ([`splitWeapons.ts`](../maxState/splitWeapons.ts)).
- A wreck taken as salvage joins with the same losses and with repair orders for all of its damage ([`salvageUnitEnrollment.ts`](../../../../../../src/stores/campaign/salvageUnitEnrollment.ts)). Its salvage value and the employer's share go by its damage level, which counts lost locations and no single parts.

## Lost troopers

Lost troopers are replaced by unnamed ones between battles (owner decision of 24 December 2026). MekHQ keeps a person for each trooper and hires another in place of the dead (`Unit.java:6546-6554`); here no trooper has a name or a record, and only the unit's named crew earns experience or wounds.

- A platoon is one location whose structure is its troopers. Each one lost needs a `replacement-trooper`, priced as a recruit: two months of a soldier's salary (`RecruitmentCosts.java:42`, `CampaignOptions.java:159-160`), under `payForRecruitment` and not the repair switches.
- Each trooper of a squad is a location. A dead one needs a [battle suit](../../../../../engine/src/lib/unit-cost/smallUnitParts.ts) of the same design and the full armor of one suit, as two tickets. Together they cost what MekHQ asks for a new suit (`BattleArmorSuit.java`, `initializeExtraCostsAndTons`; `BattleArmor.java:1175`), without the training and Clan multipliers of a whole new squad.
- Each new suit also pays for the recruit who wears it: two months of a battle armor trooper's salary (`RecruitmentCosts.java:42`), under `payForRecruitment`. A suit sold from stores brings only the suit's share.
- A suit fits only squads that carry the same design name (`MissingBattleArmorSuit.java`, `isAcceptableReplacement`), of any squad size.
- The hours are those of a point of structure and of armor on any unit.
- The unit is lost only with its last trooper, also on a field the player held. Until then it can fight, however few are left (`Unit.java:1012-1105` asks nothing of infantry).
- Maintenance checks never cost a trooper or a suit (`needsMaintenance()` is false for both parts).

## Orders for parts priced by the unit

An order names no unit. [`unitPartOrder`](supplyPrice.ts) gives an armor point, structure point, engine, gyro or other part priced by the unit the dearest price among the units whose open repairs need it, from `unitMaxStates[].newPrice.partPrices`. With no such repair the order is refused, so the order list leaves the part out and the restock skips it, spare armor included. A needed part its unit cannot price, and every part of a save without `partPrices`, keep the stand-in price. Orders already placed keep their price.

Part ids do not name the unit. A part bought at one unit's price fits any repair that asks for the same id, such as an engine of another rating.

## Spares off a refit

A gyro, cockpit or frame that a refit took off has a name that says what it fits ([`spareSystem.ts`](../../../../../engine/src/lib/unit-cost/spareSystem.ts)). A repair ticket names the one its unit takes (`spare`, from `newPrice.spares`; for a save without those names a load reads them from the design and writes nothing, [`knownSpares.ts`](../maxState/knownSpares.ts)), and that is used before a part of no recorded kind ([`takeSpare`](../partsInventory.ts)). A frame replaces a location that is gone, in place of all its structure points; a damaged location still takes points. Open tickets of older saves name no spare. Left without a frame: a 'Mech built from several, and one whose myomer is not triple-strength.

## Blown-off limbs

An arm, leg or head taken off whole, by a critical roll of 12 or an arm with its side torso, keeps the armor and structure it had (MegaMek 48fcb2f64 `Entity.java:13871-13892`, [`blownOffLimbs.ts`](../../../../../engine/src/lib/battle-session/outcome/blownOffLimbs.ts)). The record lists it as lost and keeps its structure points, which is what tells it from a destroyed one; results from before December 2026 say 0 and stay rebuilt.

- Putting it back on takes 180 minutes, 200 for a head, and no part (`MekLocation.java:494-500`). Its armor and structure are repaired separately, and that work does not put it back on ([`blownOffLimb.ts`](blownOffLimb.ts)).
- Whoever holds the field finds the limb, and what was mounted in it works again with it. Only what a hit broke before is repaired or replaced (`ResolveScenarioTracker.java:792-818`). The winner stands for whoever holds the field, as for wrecks.
- Otherwise it is lost like a destroyed location: a new limb and new parts, also for a unit that got away.
- Until then every battle starts without it.
- An arm is put back on or rebuilt only once its side torso is ([`torsoToRebuildFirst`](blownOffLimb.ts); `MekLocation.java:708-711`, `MissingMekLocation.java:227-235`). Until then its order waits, and the Solo desk sells it only together with the torso.

## Battle wrecks

[`isBeyondRepair`](../../../../../engine/src/lib/finances/beyondRepair.ts) is the one answer to whether a unit can ever be repaired. Orders, reconciliation and battle loss compensation ask it.

- A destroyed player unit on a field the player did not hold stays there and is lost (`ResolveScenarioTracker.java:637`), as is a unit whose pilot ejected there. It is saved with `leftOnField` and stays on the roster as a record, but it can be neither sold nor refitted (`wreckClaimRefusal`). A record from before 24 December 2026 has no such mark and can still be sold.
- A recovered 'Mech is lost without its center torso. A vehicle is lost without any location but a turret, the rotor or the body (`Unit.java:1073-1100`). Engine hits, a dead pilot or an ammunition explosion do not lose a unit whose frame holds.
- A recovered wreck is saved with `wreckRecovered` and cannot deploy until no location, part or structure point is missing; armor and ammunition may stay short, as on any damaged unit. With nothing broken (only the pilot was lost) it can fight at once.
- A record that cannot fight and has no `wreckRecovered` is written off, which keeps every unit destroyed in an older save lost, paid or not.
- A wreck the player keeps instead of the employer's money counts as recovered (`keepBattleLossWreck`), also from a lost field.

## Conditions the game master sets

The Unit Condition Fix of the GM Ledger ([rules](unitConditionCorrection.ts)) sets armor, structure, ammunition and readiness between battles. It is a table ruling of our own; MekHQ has no such form.

- Values are whole numbers from 0 to the design's. Without known limits only readiness can be set. A unit in a battle that is not applied yet is refused.
- Structure at 0 destroys the location as a battle does: the armor of both sides goes, a side torso takes its arm, and the next battle starts without its equipment. The ammunition there goes too and is bought again. Structure above 0 brings the location back. Destroyed equipment and critical hits stay as they are.
- A unit whose frame is lost cannot fight and has no open repairs. Another correction can bring it back, with "Set Ready For Battle".
- An open repair of a changed place takes over what is missing now and keeps the hours worked; further ones for that place are cancelled, and a place without one gets a manual one. A unit that was beyond repair and no longer is gets one for everything still damaged. At least a tenth of an hour stays on a repair that is taken over. Repairs hold no money and no parts before they are finished, so nothing is paid back or paid twice.
- The ledger stores the unit's new condition and the changed tickets, the kinds older versions already read.

## Lifecycle and pruning

Active work is queued, in-progress or parts-needed. Completed and cancelled tickets are terminal. Terminal work is excluded from active bay rows, counts, totals and warnings immediately.

MekHQ derives outstanding work using `MekHQ/src/mekhq/campaign/unit/Unit.java:1237-1249` (parts still needing fixing); it has no matching persisted RepairTicket history. The following retention policy is MekStation compatibility behavior, not an upstream time limit:

- A repair pass may remove tickets already terminal at its start, but not tickets newly completed in that pass.
- Any pendingBattleOutcomes or recentlyAppliedOutcomes reference to a source match protects that match's terminal tickets as deduplication records. An applied outcome stays in recentlyAppliedOutcomes for 31 in-game days from its `appliedOn` (the campaign date it was applied on; see `lib/campaign/appliedOutcomes.ts`), so that is how long the protection lasts. It is counted in campaign days, never against the outcome's wall-clock `capturedAt`. This adds no persisted field to the tickets.
- processedBattleIds remains the outcome-application ledger. Pruning never erases it, repairs a unit or spends parts.
- Legacy saves load unchanged. Active projections ignore their terminal rows immediately; a later processing/save persists eligible cleanup. A historically broken GM completion is not automatically replayed or charged again.

## Ledger and authority

New GM approvals capture concrete unit and inventory changes using existing base-unit-state and inventory-lot effects plus the completed ticket effect. Absolute after-values preserve replay equality across JSON persistence. Old status-only effects are not reinterpreted. Co-op retains existing campaign save and journal authority fences; ApplyGmIntervention remains funds-only and this module adds no repair wire intent.
