# ProtoMech head sensors

`sensorRestrictions.ts` owns two ProtoMech rules: how many head sensor hits
count, and when those hits block a ranged attack. Callers ask it; they do not
re-derive either rule.

Pinned MegaMek: `48fcb2f64a1b3f2d575707ce5653dad64927b587`.

## Effective hits (`effectiveSensorHits`)

- `ProtoMek.java:178-179, 316-326`: the head has 2 critical slots and
  `getCritsHit(LOC_HEAD)` counts hit slots, so a ProtoMech never has more than
  2 head hits. MekStation caps the recorded count at 2 for ProtoMechs only.
- `Entity.java:13871-13928`: destroying the head marks both slots hit. A unit
  whose `destroyedLocations` holds `Head` (`ProtoLocation.HEAD`) or the legacy
  `head` counts 2 hits, even with fewer recorded sensor criticals. This is a
  read-time derivation, so recorded event folds do not change.
- Other unit families keep their recorded `sensorHits` unchanged.
- A unit is a ProtoMech when `combatStateKind` or `combatState.kind` is
  `proto`, or its `unitType` normalises to `protomech`/`protomek`.

## To-hit modifier

`Compute.java:2519-2526` adds +1 per head critical to every weapon attack.
`calculateToHit` applies `+effectiveSensorHits`, so +1 and then +2.

## Range block (`protoSensorRangeBlocked`)

`Compute.java:1600-1650`: in the non-C3 branch, a ProtoMech with 2 head
criticals cannot attack at Long, Extreme or LOS range. Short and Medium stay
legal at +2. The block uses the weapon's direct bracket.

- C3 lifts the block only when it is actually used, meaning a spotter gives a
  strictly better bracket after the Extreme step below.
- `Compute.java:1562-1564`: indirect fire never uses C3, so indirect Long and
  Extreme shots are always blocked at 2 hits.
- `Compute.java:1579-1587` (TacOps Extreme Range, p. 85): when the direct
  bracket is Extreme, the best spotter bracket moves one step out. Short
  becomes Medium and Medium becomes Long, and both are usable. Long becomes
  Extreme, which is no better than the direct bracket, so C3 does not apply
  and the shot is blocked. `c3Network/targeting.ts` owns this step for every
  unit family.
- MekStation has no LOS bracket yet. When one is added, block it even with
  C3, matching `Compute.java:1600`.

`calculateToHit` replaces the range modifier with an `Infinity` value carrying
MegaMek's message. `aggregateModifiers` caps that at 13, which gives
`impossible: true` and probability 0. `OutOfRange` uses the same pattern.

Tests: `__tests__/sensorRestrictions.test.ts` and
`../toHit/__tests__/protoSensorToHit.test.ts`.
