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
  grapple-release block. Capturing the swarmer is not modelled.
- [Mek.isEligibleForMovement, lines 6250–6259](https://github.com/MegaMek/megamek/blob/48fcb2f64/megamek/src/megamek/common/units/Mek.java#L6250)
  forbids movement in a normal grapple. A chain-whip attacker may move to break
  its grapple; a movement fix must preserve this exception.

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
chain whip, that they set free acts from the next phase on.

## Represented deviations

- **Grappled units must not be able to retreat.** MekStation currently permits
  normal grappled withdrawal: `applyWithdrawalEdgeExits` checks exit flags and
  position but not grapple state, and movement validation does not read grapple
  state. A session test pins an actual grapple followed by edge withdrawal.
  Cleanup releases the grapple on this reachable retreat to avoid a dangling link to
  an off-board unit. Preventing the retreat is a separate MegaMek parity fix.
- DFA/push/displacement declaration flags have initialization/pass-through
  writers but no in-play lifecycle writer. Cleanup clears represented relationships
  without implementing those declarations.
- The standalone runner never starts a swarm. A swarmed host that jumps there
  drops the squad with no shake-off roll or damage.
