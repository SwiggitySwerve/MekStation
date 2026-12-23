# fog-of-war Specification

## Purpose

Defines fog of war: per-player visibility, event visibility classes and redaction, per-match opt-in, fog-filtered replay, combat-state redaction for hidden units, opponent intel policy, GM override, perspective-aware replay, and refusing fog-on private reads without a per-viewer projection.

## Requirements

### Requirement: Visibility Model

Per-player unit visibility SHALL be computed from LOS and sensor range over the current `IGameState`. Own units SHALL always be visible (even prone, shut down or destroyed); an enemy is visible if any owned unit has clear LOS within sensor range.

#### Scenario: Own unit always visible

- **WHEN** a player's own unit `U` is evaluated
- **THEN** `canPlayerSeeUnit(playerId, U, state)` SHALL be `true`, even if `U` is prone, shut down or destroyed

#### Scenario: LOS from any owned unit grants visibility

- **WHEN** only owned `U2` (not `U1`) has clear LOS to enemy `E`
- **THEN** `canPlayerSeeUnit(playerId, E, state)` SHALL be `true`

#### Scenario: Blocked LOS hides enemy

- **WHEN** the player's only unit's LOS to `E` is blocked by heavy woods beyond elevation rules
- **THEN** `canPlayerSeeUnit` SHALL be `false`

#### Scenario: Sensor range boundary

- **WHEN** `U1` has sensor range 10 and `E` is at 11
- **THEN** `canPlayerSeeUnit` SHALL be `false`

### Requirement: Event Visibility Classes

Every event type SHALL be one of `public` (everyone, unchanged), `actor-only` (acting player only), `observer-visible` (owner always; others only if `canPlayerSeeUnit`), or `target-visible` (target always receives a filtered form).

#### Scenario: Public events reach everyone

- **WHEN** `PhaseChanged` is filtered for any player
- **THEN** it SHALL be delivered unchanged

#### Scenario: Actor-only events reach only the actor

- **WHEN** `MovementDeclared` by `playerA`'s unit is filtered
- **THEN** `playerA` SHALL receive it and `playerB` SHALL NOT

#### Scenario: Observer-visible delivered when LOS exists

- **WHEN** `MovementLocked` for unit `U` is filtered for `playerB`
- **THEN** delivery SHALL depend on `canPlayerSeeUnit(playerB, U, state)` and `U`'s owner SHALL always receive it

#### Scenario: Target-visible always reaches target

- **WHEN** `AttackResolved` targets `playerT`'s unit and `playerT` cannot see the attacker
- **THEN** `playerT` SHALL receive it with `attackerId` redacted

### Requirement: Event Redaction Rules

Partially visible events SHALL be redacted while keeping what the recipient legitimately knows.

#### Scenario: A viewer knows only the target

- **WHEN** the viewer owns or sees the target of `AttackResolved` but neither owns nor sees the shooter
- **THEN** the event SHALL retain only the target ID, attack roll, hit result and any reported location, damage and dice in its payload
- **AND** it SHALL omit the actor, attacker, mount, ammunition, attacker arc and target number even for a third player
- **AND** a viewer who knows neither participant SHALL receive no such event

#### Scenario: Missile defence against a hidden shooter

- **WHEN** `AMSInterception` reaches a viewer who knows the defender but neither owns nor sees the shooter
- **THEN** it SHALL keep only the defender, target, defending mount, its ammunition, the missiles it shot down and the dice
- **AND** any other event about a known unit SHALL be withheld if it names a hidden `attackerId`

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

### Requirement: Fog Mode Opt-In Per Match

Fog SHALL be opt-in per match (`config.fogOfWar`, default `false`, filter a no-op when off), applied to every broadcast event when on, and immutable after launch.

#### Scenario: Default is open information

- **WHEN** a match omits `config.fogOfWar`
- **THEN** it SHALL be `false` and the filter a no-op

#### Scenario: Fog-on honored throughout match

- **WHEN** a match with `config.fogOfWar: true` broadcasts events
- **THEN** every event SHALL be filtered per player and the setting SHALL NOT change after launch

#### Scenario: Host cannot toggle fog mid-match

- **WHEN** the host sends `Intent {kind: 'SetFog', value: true}` in an active match
- **THEN** the server SHALL respond `Error {code: 'CANNOT_TOGGLE_MID_MATCH'}`

### Requirement: Replay Reflects Fog History

Replay streams SHALL be fog-filtered so a reconnecting client sees exactly what it would have seen live, never more.

#### Scenario: Reconnect replay is filtered

- **WHEN** the server streams replay to a reconnecting fog-on client
- **THEN** every event SHALL pass `filterEventForPlayer` and match what was visible at original broadcast

#### Scenario: Post-match unfiltered log privileged

- **WHEN** a non-privileged player requests an ended match's log
- **THEN** they SHALL get their filtered log; the unfiltered log requires privileged access (not addressed here)

### Requirement: Combat-State Redaction for Hidden Units

With fog on, a unit not visible to the local player (no LOS and no `lastKnown` exposure granting full state) SHALL be projected to `IUnitToken` without `altitude`, `velocity`, `infantryCount`, `platoonCount`, `trooperCount`, `protoCount`, `isGlider` and `hasMainGun`, so the `IUnitGameState.combatState` envelope (game-state-management) cannot leak trooper counts, structure, altitude or chassis flags. `lastKnownPosition` and `fogStatus = 'lastKnown'` MAY still be set. Owned and in-LOS units SHALL NOT be redacted.

#### Scenario: An unseen DropShip lies across a proposed shot

- **WHEN** the tactical map, planning panel, composer or command preview has a fog-filtered view
- **THEN** it SHALL use the same [viewer-known units](../../../src/components/gameplay/fogVisibility.ts) and exclude the live positions of hidden, last-known and missing contacts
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

### Requirement: GM Intel Override

A privileged GM/referee projection SHALL be able to view exact state without changing player projections.

#### Scenario: GM exact view does not affect player view

- **WHEN** the GM enables exact intel in the GM shell
- **THEN** the GM projection SHALL show exact enemy state and the player projection SHALL still follow the match policy

#### Scenario: Mid-match reveal emits audit event

- **WHEN** the GM commits a mid-match reveal of a hidden enemy to a player
- **THEN** an intel visibility event SHALL name the unit, viewer side, reveal tier and source, and replay filtering SHALL apply it

### Requirement: Perspective-Aware Replay Redaction

Replays SHALL apply the same intel policy and visibility history as live play.

#### Scenario: Player replay preserves rough intel

- **WHEN** a player opens a rough-intel match replay from their perspective
- **THEN** event log, unit inspectors and map tokens SHALL show rough or stale opponent state matching the original timeline

#### Scenario: GM replay can show exact state

- **WHEN** the replay is opened with GM/referee authority
- **THEN** it MAY show exact state and hidden events and SHALL be labeled GM perspective

### Requirement: Fog-On Private Reads Require a Per-Viewer Projection

Fog-on private reads SHALL be served only through a per-viewer projection, decided by a single capability predicate for the match; when none exists the server SHALL refuse with `fog-projection-unavailable` before serializing any baseline, event, replay, metadata or export, for playing, same-side, spectator and host audiences. Stored matches remain intact.

#### Scenario: Current member requests fog-on private state

- **WHEN** verified current membership meets fog enabled or unknown authoritative configuration
- **THEN** delivery SHALL be refused with `fog-projection-unavailable`, and a terminal WebSocket refusal SHALL close with 1008 and detach the socket

#### Scenario: Fog is authoritatively known off

- **WHEN** an authorized read has known-off configuration but lacks projection-only metadata
- **THEN** missing metadata alone SHALL NOT trigger a fog refusal; existing authorization and fog-off co-op behavior apply

#### Scenario: Caller lacks current membership

- **WHEN** membership is absent or unverifiable
- **THEN** the caller SHALL get only the generic authorization or infrastructure refusal, with no fog configuration

#### Scenario: Fog configuration cannot be read

- **WHEN** authoritative configuration cannot be read during admission, join, replay or live delivery
- **THEN** no private state SHALL be delivered, and the WebSocket SHALL close with 1011 and a fixed secret-free reason as a retryable non-terminal refusal resumable from the delivery cursor

### Requirement: Fogged Live Log Movement Rejections

With fog on, the live event log SHALL show a display copy in place of each `MovementInvalid` event whose reason or details could disclose an occupied hex: an occupied destination, no legal path, or details that mention an occupied hex. One predicate SHALL decide which rejections disclose occupancy. The copy SHALL keep the event id, unit, origin, destination, facing and movement type, SHALL carry the reason `InvalidPath` with the details "Movement is not legal. Change the route or destination and try again.", and SHALL carry no path cost. Other rejections, and the log with fog off, SHALL show the stored text. The stored session events SHALL remain unchanged. This protects the rendered live log only; delivery to other recipients remains governed by the Event Visibility Classes and Event Redaction Rules requirements, and the composer's declined Lock-In notice is specified by `tactical-movement-intent`.

#### Scenario: A hidden occupant is not disclosed in the live log

- **GIVEN** fog is on and the player's move was rejected because a hex on the route or the destination is occupied
- **WHEN** the live log renders the rejection
- **THEN** the row SHALL read "Movement blocked: Movement is not legal. Change the route or destination and try again."
- **AND** the row SHALL NOT mention an occupied hex or its coordinates
- **AND** the session's stored events SHALL be the same array with identical content

#### Scenario: A non-disclosing rejection keeps its text

- **GIVEN** fog is on
- **WHEN** a move was rejected for insufficient MP
- **THEN** the live log SHALL show the stored event and its original details

#### Scenario: Fog off shows the stored text

- **GIVEN** fog is off
- **WHEN** the live log renders movement rejections
- **THEN** every row SHALL show the stored reason details unchanged
