# Attack relationship rules

`attackLinks.ts` owns release of the relationships represented in
`IUnitGameState`: grapple partner/status, squad `swarmingUnitId` with the
top-level `isSwarming` flag, and displacement target/attacker references.
A swarmed host names its squad in `swarmedByUnitId`; exit cleanup scans squad
references to the exiting host and clears that field too.
`battlearmor/swarmState.ts` owns attaching and letting go.
`IBASquadCombatState.swarmedByUnitIds` is a different resolver context, not a
persisted field to add here.

## Pinned MegaMek behavior

All citations use MegaMek commit `48fcb2f64`.

- [TWGameManager.destroyEntity, lines 24054–24103](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L24054)
  clears both swarm directions and releases both grapple participants. A normal
  surviving swarmer takes no damage from host destruction; airborne VTOL/WiGE
  exceptions use a separate handler. Cleanup introduces no new damage or rolls.
- [TWGameManager.ejectEntity, lines 30273–30285](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L30273)
  calls `destroyEntity` for the abandoned unit, inheriting link cleanup, then
  removes a manual ejection with `REMOVE_EJECTED`.
- [TWGameManager flee handling, lines 6411–6445](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L6411)
  clears the host/swarmer relationship, removes its swarmer as captured and
  removes the fleeing entity with `REMOVE_IN_RETREAT`. It has no explicit
  grapple-release block. `appendUnitRetreat` in `unitRetreat.ts` takes the
  swarmer off the map with its host and names the host in the exit's
  `capturedBy`. It is then off the field like any retreated unit, but not
  through an edge of its own; the campaign gives it back only to a side that
  holds the field. A concession is no flight: the swarmer stays and is freed.
- [TWGameManager.processSkid, lines 4749–4775](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/server/totalWarfare/TWGameManager.java#L4749)
  removes a unit that skids or sideslips off the board, what it carries and its
  swarmer with `REMOVE_PUSHED`. Nobody is captured: `appendUnitRetreat` names no
  captor for a unit pushed off.
- [Mek.isEligibleForMovement, lines 6250–6259](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/common/units/Mek.java#L6250)
  forbids movement in a grapple, to both units (`ProtoMek` likewise). A
  chain-whip attacker may move to break its grapple. `isHeldInGrapple` in
  `chainWhipHold.ts` owns this for movement and for leaving by a map edge.

## Exit boundary

Cleanup belongs to accepted retreat/ejection transitions in `unitExitState.ts`
and destruction state commits in the reducers and standalone runner. It does
not wait for an end-of-turn sweep or a later `UnitDestroyed` event. Lethal
`PilotHit` and aerospace `DamageApplied` already mark destruction themselves.
`getUnitOperability(...).onField` defines whether a unit has left the field.
Shutdown, unconsciousness and retreat/withdrawal declarations alone retain
relationships. Existing first-exit latches remain in control of exit acceptance.

Release changes only the exiting unit and relevant references on its partners.
It preserves unrelated links, coordinates, facing, combat data and RNG state.
Missing partners and one-sided references are tolerated. Repeating cleanup is
a no-op once no relevant state remains. Event envelopes and persisted schemas
stay unchanged; old event folds containing these links gain corrected state.

The shared break-grapple result preserves existing optional keys. The shared
squad-removal helper preserves the historical event-fold behavior of deleting
the target key.

A release at the end of a phase gives nobody a turn in it. The closing effects of
a phase run after everyone has acted, so `advanceInteractiveSessionPhase` asks
who still has a turn before them and not again after: a squad, or a 'Mech in a
grapple, that they set free acts from the next phase on.

## Represented deviations

- DFA/push/displacement declaration flags have initialization/pass-through
  writers but no in-play lifecycle writer. Cleanup clears represented relationships
  without implementing those declarations.
