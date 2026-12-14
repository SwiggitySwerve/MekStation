## MODIFIED Requirements

### Requirement: Event Redaction Rules

Partially visible events SHALL be redacted while keeping what the recipient legitimately knows.

#### Scenario: A viewer knows only the target

- **WHEN** the viewer owns or sees the target of `AttackResolved` but neither owns nor sees the shooter
- **THEN** the event SHALL retain only the target ID, attack roll, target number, hit result and any reported location, damage and dice in its payload
- **AND** it SHALL omit the actor, attacker, mount, ammunition and attacker arc even for a third player
- **AND** a viewer who knows neither participant SHALL receive no such event

#### Scenario: Out-of-LOS destruction omits details

- **WHEN** `UnitDestroyed` for an unseen enemy is filtered
- **THEN** it SHALL be delivered as `{type: 'unit_destroyed', payload: {unitId}}` with no damage, crit or pilot detail

#### Scenario: Hidden source and killer ids redacted from known units

- **WHEN** `DamageApplied` or `UnitDestroyed` for a unit the recipient owns or sees names a `sourceUnitId` or `killerUnitId` the recipient neither owns nor sees
- **THEN** it SHALL be delivered without `sourceUnitId`, `attackId`, `killerUnitId` or an `actorId` naming that unit, and SHALL keep every other field

#### Scenario: Hidden target reveals only the shot

- **WHEN** `DamageApplied` for an unseen target reaches a recipient who owns or sees its `sourceUnitId`
- **THEN** it SHALL keep only `unitId`, `location`, `damage`, `armorRemaining`, `structureRemaining`, `locationDestroyed`, `criticals`, `sourceUnitId` and `attackId`, dropping family state such as `aerospaceState` and `aerospaceEvents`
- **AND** for a native aerospace arc hit without the snapshot, the client SHALL increment phase damage while preserving the last known armor, structure, destroyed locations and flight state
- **AND** destruction SHALL still be reported through `UnitDestroyed`

#### Scenario: Destruction judged by the destroyed unit

- **WHEN** a `UnitDestroyed` event's `actorId` names its killer
- **THEN** visibility SHALL be decided by `payload.unitId`, and the id-only form SHALL name the destroyed unit

#### Scenario: Out-of-LOS movement skipped

- **WHEN** `MovementLocked` for an unseen unit is filtered
- **THEN** it SHALL NOT be delivered and the observer SHALL NOT learn the new coordinate

### Requirement: Combat-State Redaction for Hidden Units

With fog on, a unit not visible to the local player (no LOS and no `lastKnown` exposure granting full state) SHALL be projected to `IUnitToken` without `altitude`, `velocity`, `infantryCount`, `platoonCount`, `trooperCount`, `protoCount`, `isGlider` and `hasMainGun`, so the `IUnitGameState.combatState` envelope (game-state-management) cannot leak trooper counts, structure, altitude or chassis flags. `lastKnownPosition` and `fogStatus = 'lastKnown'` MAY still be set. Owned and in-LOS units SHALL NOT be redacted.

#### Scenario: An unseen DropShip lies across a proposed shot

- **WHEN** the tactical map, planning panel, composer or command preview has a fog-filtered view
- **THEN** it SHALL use the same [viewer-known units](../../../../../src/components/gameplay/fogVisibility.ts) and exclude the live positions of hidden, last-known and missing contacts
- **AND** the authoritative declaration SHALL use the full board and may refuse a shot that looked clear

#### Scenario: Hidden enemy infantry leaks no troopers

- **WHEN** `unitStateToToken(...)` projects a hidden enemy infantry platoon under fog
- **THEN** `infantryCount` and `platoonCount` SHALL be `undefined`

#### Scenario: Hidden enemy aerospace leaks no altitude

- **WHEN** it projects a hidden enemy aerospace fighter
- **THEN** `altitude` and `velocity` SHALL be `undefined`

#### Scenario: Hidden enemy battle armor leaks no troopers

- **WHEN** it projects a hidden enemy BA squad
- **THEN** `trooperCount` SHALL be `undefined`

#### Scenario: Hidden enemy protomech leaks no chassis flags

- **WHEN** it projects a hidden enemy proto point
- **THEN** `protoCount`, `isGlider` and `hasMainGun` SHALL be `undefined`

#### Scenario: Owned units are not redacted

- **WHEN** it projects an owned platoon with `combatState.kind === 'platoon'` and `survivingTroopers === 22`
- **THEN** `infantryCount` SHALL be 22

#### Scenario: Visible enemies (in-LOS) are not redacted

- **WHEN** it projects an enemy platoon visible through owned-unit LOS
- **THEN** `infantryCount` SHALL reflect live `survivingTroopers`

### Requirement: Opponent Intel Policy

Fog SHALL support a match-level opponent intel policy (`open`, `rough`, `hidden`) controlling how enemy state projects to each viewer.

These bands apply to projected unit state. The [event redaction rules](#requirement-event-redaction-rules) separately allow exact remaining values for the reported hit. A banded display alone cannot guarantee that a recipient learns no exact values from the event stream.

#### Scenario: Open information shows exact visible enemy state

- **WHEN** a visible enemy is projected under `open`
- **THEN** it SHALL include exact armor, structure, heat, movement state, shutdown/prone status and weapon availability permitted by base state

#### Scenario: Rough information uses bands

- **WHEN** a visible enemy is projected under `rough`
- **THEN** exact armor, structure, heat and ammo SHALL be replaced by configured bands with an approximate-confidence label

#### Scenario: Hidden information strips combat state

- **WHEN** a non-visible enemy is projected under `hidden`
- **THEN** exact combat state SHALL be excluded; only allowed last-known position, silhouette, side and stale timestamp MAY remain
