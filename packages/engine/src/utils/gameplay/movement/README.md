# Movement rules

## Per-turn state

`resetPerTurnMovementState` owns movement-mode cleanup and MASC/supercharger
prior-use advancement for the reducer and runner. It clears movement and
pending conversion/altitude MP accounting without changing position, posture,
or accumulated heat. Optional inactive sprint state can remain absent so an
otherwise unchanged unit does not acquire a new serialized flag.

Turn boundaries advance each booster's counter from the previous activation,
then clear activation. Movement entry uses `advanceBoosterCounters: false`
because the reducer already advanced counters at Initiative. Turn boundaries
reach the helper through `resetPerTurnUnitFields` (`../perTurnUnitFields.ts`),
which the reducer's `applyTurnStarted` and the runner's `resetTurnState` both
call; its `presence` option keeps each path's serialized shape. Normalization
and the represented maximum of six preserve the runner's existing contract.

The escalation and idle decay follow MegaMek commit `48fcb2f64`,
`megamek/src/megamek/common/units/Entity.java:16388–16414`, called by
`megamek/src/megamek/common/units/Mek.java:1240`. The first idle turn after an
escalation removes two levels; later idle turns remove one, bounded at zero.

## Ground path pricing

This movement module owns ground path MP arithmetic. The MP a unit has (walk,
run, jump and enhancements) is worked out in
`packages/engine/src/utils/construction/movementCalculations.ts`.
Consumers use `calculateGroundPathMpCost` for one final facing or
`prepareGroundPathMpCost` when pricing several final facings of the same path.

Both contracts sum entry costs in path order, giving first-step context to the
first entry of a move only, then add turning for the initial and final facings.
A non-finite entry gives `Infinity`; `searchedCost` may supply a searched sum.
`calculations.calculatePathMovementCost` has no such check and takes
`startsMove`, so the two are not interchangeable.

A prepared price is local to one unchanged grid, path, movement mode, initial
facing and context. Prepare again after any input changes. There is no global
cache or reuse across candidate destinations or calls. Path search, tie order,
candidate ordering and MP cutoffs belong to their existing callers and do not
change when a price is prepared.

`findPath` minimises entry MP only. `turnAwareGroundSearch.ts` owns the
comparison with turns priced: the ground projection and `validateMovement`
keep their entry-only path unless a (hex, facing) search finds a route their
own pricing makes strictly cheaper (MegaMek 48fcb2f64
`pathfinder/MovePathFinder.java:55`, `ShortestPathFinder.java:101`). A
destination-only commit prices the projection's route through
`validateSuppliedMovementPath`, the owner for supplied paths, so the turn to
the declared facing costs the same with or without a path. `planMovement`
returns the path `validateMovement` priced. Both AI paths record the distance
along it separately from MP. Older events without distance retain their
original MP fallback.

The search corpus runs the frozen projection and then checks a second
projection with a test-only search by successive MP budgets. It replaces a
frozen path only for a strictly cheaper legal route including turns, preserving
ties and diagnostic paths. The comparison includes the complete ordered list
of destinations, movement costs, heat and refusal details.

The frozen pre-optimization references in the adjacent tests independently
check the complete prices and ordered AI candidates. Runner equivalence tests
retain every event and result field, controlling only envelope UUID generation
and explicitly normalizing diagnostic timestamps and elapsed duration.

## Mines on the way

`walkMovementChecks` (`../gameSessionMidMoveChecks.ts`) walks a declared move
for the player, a hosted match, the computer and the simulator, and
`../gameSessionMoveMines.ts` sets its mines off hex by hex (MegaMek 48fcb2f64
`MovePathHandler.java:4053-4110`). In one step, skids, rubble and bog-down come
before the mines; water, walls, a collapsing floor and backing over a level come
after them.

- A field or vibrabomb makes every 'Mech it struck roll at once. The roll for
  20 damage in a phase still waits for the end of the phase.
- A mover that falls stops in the mined hex and may move on, as after any fall.
- One still up walks the rest of its route (`md.clear()` empties the path, but
  the loop runs over a copy), the drop of a Go Prone order included
  (`../gameState/movementPosture.ts`). If the blast came before its last step
  and it used less than its run MP, it acts again: `MovementInterrupted` with
  the cause `mine`, after any swarm shake-off roll the drop owes. A vehicle that then fails to back over a level stays put, but acts
  again all the same.
- With the advanced probe rule the unit searches for hidden mines from every hex
  it enters, before the mines of that hex. A find does not stop it either: it
  walks on and acts again (`:4042`, `:1888`), with the cause `probe`. MegaMek
  also gives that turn after a jump, and then counts the whole turn as a walk or
  run, so the heat and the to-hit penalty of the jump are gone. Decided on 25
  December 2026: that is a side effect, not a rule, so here a jump ends the
  unit's movement.
- An EMP mine makes no hovercraft or WiGE skid. MegaMek adds the roll
  (`EMPMineEffectResolver.java:321-351`), but `resolveControl` returns at once
  for every vehicle (`TWGameManager.java:18636-18643`), so it is never made.
- A jump meets only the mine it lands on, and its rolls wait.
- The extreme gravity roll is owed once the unit is in its last hex, even if it
  falls there (`:4022`). A blast in that hex rolls it at once, before the rolls
  for the blast (`TWGameManager.java:18246-18258`); otherwise it is rolled when
  the move is over. MegaMek rolls it once for a unit that acts again; here each
  of its moves that spends too much rolls.

Every battle says `minesMetOnTheWay` in its opening. One recorded before that
keeps the old order, all mines after the move. The field is on battles without
mines too, so that it never tells a player of hidden ones.

## Terrain PSRs and stuck recovery

`planMovementTerrainEffects` (`terrainPsrTriggers.ts`) is the only producer of
movement terrain PSRs. It returns, in step order, the PSRs to queue and any
jump-entry bog-down that sticks a BattleMech without a roll. Callers apply the
effects to their own state and event stream; none re-derives the triggers.
Water, rubble, skid and ice PSRs follow MegaMek `Mek.canFall`: only a
BattleMech-like unit that is not prone rolls them. Water entry also skips
hover, VTOL, naval, hydrofoil, submarine, UMU, swim and WiGE motive modes, so
callers pass the unit's motive mode when they know it.

The rules follow MegaMek 48fcb2f64: a water roll for every step into a water
hex (`Entity.checkWaterMove`, no exit roll), `+1` for ultra-rubble (rubble
level above 5), and ice as reckless movement (`Entity.checkRecklessMove`): one
roll per non-jump step taken in an ice hex. Ice over water may also break under
any unit but infantry (`iceStep.ts`, `../gameSessionIceStep.ts`): on a 6 for a
step, after the mines of that hex, and on 4 or more for a jump that lands on it.
When it holds under a jump, a 'Mech rolls to keep its feet, 4 harder for the
ice, and if it falls the ice breaks on a 6 (`MovePathHandler.java:1580-1612`,
`:4193-4225`). The order forecast shows only the piloting roll. There is no running-through-rough
roll. `planDisplacementTerrainPSRs` is the single producer for a unit forced
into a hex (domino today): bog-down and water entry only
(`TWGameManager.java:9694-9971`), with no movement-step stamp.

The runner applies the effects in `queueMovementTerrainPSRs`. Interactive paths
(the session, its AI, `GameEngine` movement and P2P host translation) apply them
through `gameSessionMovementTerrain`, right after `MovementDeclared` and before
the movement is locked; the end of the phase resolves them. Interactive
steps come from the canonical decomposition of the declared path, so
`movement-step:<n>` matches the runner's numbering without adding steps to the
declared payload.

`planRunningWithDamagePSR` (`runningDamagePsr.ts`) is the only producer of the
running-with-damaged-hip-or-gyro roll. MegaMek 48fcb2f64 rolls it once after
the whole path (`MovePathHandler.java` L1283-L1286, `TWRulesPSR.java` L62-L77)
for a Run, Sprint or Evade move by a unit that can fall, when the gyro damage
counts (a heavy-duty gyro ignores its first hit) or a leg that is not
destroyed has a hip crit. A hip and a gyro are one roll, and a Walk or Jump
never rolls. The PSR is stamped with the last step and queued ahead of the
terrain PSRs; the runner's `queueMovementDamagePSRs` and
`gameSessionMovementTerrain` both call the planner.

There is no controlled-sideslip or flanking-and-turning producer. MegaMek 48fcb2f64 calls
`Entity.checkSideSlip` only for VTOL, hover and WiGE movement (`MovePathHandler.java`
L3715-L3727), so a BattleMech never rolls them. The reason codes and factories stay
for older replays; vehicle production belongs to the vehicle combat matrix.

`stuckRecovery.ts` owns the movement-start recovery roll: which stuck units may
roll, the `swamp_unstuck` PSR for the unit's hex, and the roll itself. Event
emission and state changes stay with the caller. The runner rolls it at the
start of `runMovementPhase`; the interactive session and
`GameEngine.runToCompletion` roll it through `rollSessionStuckRecovery`
right after advancing from Initiative into Movement, with the session's dice.

## Alternating movement and forecasts

In an alternating battle (producer 4) every unit ends its move on ground free of other live units in an overlapping height band, friend or enemy, whether it walked, ran or jumped. Remaining still and leaving a shared start are allowed; coming back to it counts as a new arrival. A grounded DropShip fills its hex and the six around it. Passengers, destroyed units and airborne units outside the band hold no ground. `stacking.ts` owns transit, departure and landing. `occupancy.ts` expands grounded footprints and projects a grid per mover, using live positions for the engine and the viewer's known units for the map. A friendly hex may be open for transit yet closed for arrival. Mixed units in overlapping occupied bands cannot end together. The previous producer retains its own stacking limits. This stricter landing rule is specific to MekStation. Compare pinned MegaMek `48fcb2f64`, `Compute.java:649-659,685-727`, `MoveStep.java:4115-4148` and `Dropship.java:581-589`. The host checks the whole declared route against live positions. If the blocker is hidden from the player, the refusal gives neither cause nor place. MegaMek instead halts the unit when it meets the blocker (`MovePathHandler.java:2325-2344`). Pushes, charges, Death From Above and domino moves are each checked against the positions the previous one left.

`acceptedMoveForecast.ts` projects the validated movement payload and state fold. The route's defensive modifier uses the engine's entered-hex count. The map's dark lines use displacement from the starting hex. Turning costs movement points without adding distance.

`interactiveMovementCheckPlan.ts` serves the forecast and the actual declaration. `skidPsr.ts` groups consecutive turns into one skid check in an alternating battle. A running turn on pavement, a paved road or a bridge rolls only when the unit then leaves the hex, in every battle; a turn that ends the move does not. A turn before entering the first hex after standing is exempt, in every battle. See MegaMek `48fcb2f64`, `Entity.java:9479-9481,9512,9524-9527`, `Hex.java:528-545`, `MoveStep.java:575,1002,1122-1127` and `MovePathHandler.java:3621-3632,5164-5167`. The existing batched checks still resolve as falls at the destination, without a simulated skid slide. Earlier matches and the runner check each turn step, apart from those made right after standing.

## Road bonus

`roadBonus.ts` owns the 1 MP a move gains on pavement and road. Every hex counts, the one the move starts in included (MegaMek `48fcb2f64`, `MoveStep.java:1121-1142`). The order check, the reachable range, a move cut short and the extreme gravity check all ask it. Neighbouring paved hexes always connect here, as they do in MegaMek on a board that names no road exits.

A dirt or gravel road gives no bonus. MegaMek's own rule looks unfinished there: its check of the starting hex lets a hover unit on dirt, and a hover or tracked unit on gravel, keep the bonus (`MoveStep.java:1130-1136`), but every step then needs paved hexes on both sides (`Compute.java:6338-6383`), so nobody ever gets it. We follow what its code does.
