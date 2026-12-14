# battle-armor-combat Specification

## Purpose

Defines Battle Armor squad combat: per-trooper state, squad damage allocation, swarm attach/fire/detach, anti-personnel fire on mounted troopers, leg and vibroclaw attacks, brush-off and drop-prone dislodge, passenger badges, and the Anti-Mek skill source.

## Requirements

### Requirement: BA Squad Combat State

Each BA squad in combat SHALL carry `IBASquadCombatState`: per-trooper liveness and armor (dead troopers keep their index, no compaction), bidirectional swarm pointers (`swarmingUnitId`, `swarmedByUnitIds`), the `mountedOn` host pointer, and per-turn mimetic/stealth flags. `shootingStrength` SHALL be the alive count; `isDmgModerate` is alive/total < 0.75 and `isDmgLight` < 0.9.

#### Scenario: Combat state initialization

- **WHEN** a 4-trooper squad with 5 armor each enters combat
- **THEN** `troopers` SHALL have 4 entries `{ index, alive: true, armorRemaining: 5, equipmentDestroyed: [] }`
- **AND** `swarmingUnitId` and `mountedOn` SHALL be `undefined`, `swarmedByUnitIds` `[]`, `mimeticActiveThisTurn` `false`

#### Scenario: Dead trooper retention

- **WHEN** trooper 2 of 4 died last turn
- **THEN** `troopers[2].alive` SHALL be `false` at index 2 and `getNumberActiveTroopers` SHALL return 3

#### Scenario: Dead trooper effects on squad fire

- **WHEN** a squad with 2 of 4 dead fires a squad-mounted weapon
- **THEN** `shootingStrength` SHALL be 2, `isDmgModerate` true (0.5 < 0.75) and `isDmgLight` true (< 0.9)

### Requirement: Squad Damage Allocation

Damage to a squad SHALL roll d6 per point against trooper slots, re-rolling dead troopers, reducing `armorRemaining`. At 0 the trooper SHALL become `alive: false` and `BATrooperKilled` SHALL emit. With `tacOps_ba_crit_slots === true` and a non-conventional-infantry attacker, two consecutive rolls on the same trooper in one allocation SHALL flag the second hit `criticalHit: true` and destroy an equipment slot on that trooper.

#### Scenario: Distribute 4 damage on full 4-trooper squad

- **WHEN** 4 damage hits a full squad
- **THEN** 4 d6 rolls SHALL each reduce the rolled trooper's armor by 1

#### Scenario: Re-roll skips dead troopers

- **WHEN** a roll lands on dead trooper 3
- **THEN** the resolver SHALL re-roll until an alive trooper is hit and apply damage there

#### Scenario: Trooper killed when armor reaches 0

- **WHEN** 2 damage lands on trooper 1 with 2 armor
- **THEN** its armor SHALL be 0, `alive` false, and `BATrooperKilled { trooperIndex: 1 }` SHALL emit

#### Scenario: Tactical Operations BA Critical Slots option

- **GIVEN** `tacOps_ba_crit_slots === true` and a non-conventional-infantry attacker
- **WHEN** two consecutive rolls in one allocation hit the same trooper
- **THEN** the second hit SHALL be `criticalHit: true` and an equipment slot on that trooper SHALL be destroyed

### Requirement: Swarm Attack — Declaration and Attach

A BA squad SHALL be able to declare `SwarmAttack` against a mech in its hex. To-hit SHALL use the pilot's Anti-Mek skill (personnel-system) plus terrain and dead-trooper modifiers. Success SHALL set `attacker.swarmingUnitId = target.id`, push `attacker.id` onto `target.swarmedByUnitIds`, and emit `BASwarmAttached`; failure SHALL change nothing but the consumed action.

#### Scenario: Successful swarm attach

- **WHEN** squad B in Locust L's hex (no swarmer) swarms L and hits
- **THEN** `B.combatState.state.swarmingUnitId` SHALL be `L.id` and the host's `swarmedByUnitIds` SHALL include `B.id`
- **AND** `BASwarmAttached { attackerId: B.id, hostId: L.id }` SHALL emit

#### Scenario: Failed swarm — no state change

- **WHEN** the swarm roll fails
- **THEN** pointers SHALL be unchanged and `AttackResolved { outcome: 'miss', reason: 'Swarm attack failed' }` SHALL emit

#### Scenario: Cannot swarm when host already has swarmer

- **WHEN** squad B2 tries to swarm L, which already has a swarmer
- **THEN** the UI SHALL reject it with `'Target already has a swarmer'`

### Requirement: Swarm Fire While Attached

An attached squad SHALL fire squad-mounted non-missile weapons at its host each turn with no to-hit roll. Damage = Σ(`squadWeaponDamage × shootingStrength`) + vibroclaw count (0-2) + (`troopers × 2` with Myomer Booster). Missile (`F_MISSILE`, MegaMek parity), body-mounted per-trooper and Infantry-Attack weapons SHALL be excluded.

#### Scenario: Basic swarm damage calculation

- **WHEN** a full 4-trooper squad with one squad Small Laser (3), no vibroclaws or myomer, swarm-fires
- **THEN** damage SHALL be 12

#### Scenario: Vibroclaws add flat squad damage

- **WHEN** the same squad has 2 vibroclaws
- **THEN** damage SHALL be 14

#### Scenario: Myomer Booster adds per-trooper damage

- **WHEN** it also has Myomer Booster with 4 active troopers
- **THEN** damage SHALL be `12 + 2 + 8 = 22`

#### Scenario: Missile weapons excluded

- **WHEN** a squad-mounted SRM-2 swarm-fires
- **THEN** it SHALL contribute nothing

#### Scenario: Body-mounted weapons excluded

- **WHEN** each trooper has a body-mounted MG
- **THEN** they SHALL contribute nothing (per-trooper weapons cannot aim point-blank in a clinch)

#### Scenario: Dead troopers reduce damage

- **WHEN** a Small Laser squad with 2 of 4 dead swarm-fires
- **THEN** damage SHALL be 6

### Requirement: Anti-Personnel Fire on Mounted Troopers

When a non-BA attacker hits a host with swarmers on CT/LT/RT (front or rear), the mounted-trooper adapter SHALL route damage to the trooper: RT-front → 1, LT-front → 2, RT-rear → 3, LT-rear → 4, CT-front → 6, CT-rear → 5. Excess beyond the trooper's armor SHALL be lost. If that trooper is absent or dead, or the location is Head/arm/leg, damage SHALL hit the host normally.

#### Scenario: CT-rear hit routes to trooper 5

- **GIVEN** host L with all six troopers of squad B attached and alive (5 armor each)
- **WHEN** a PPC (10) hits L's CT-rear
- **THEN** it SHALL route to trooper 5, reduce that trooper's armor to 0, emit `BATrooperKilled` and discard the remaining 5 damage

#### Scenario: Dead mounted-trooper routes damage to host

- **WHEN** CT-rear is hit with trooper 5 already dead
- **THEN** damage SHALL hit L's CT-rear armor normally

#### Scenario: Non-trooper locations route to host normally

- **WHEN** L's Head, an arm or a leg is hit
- **THEN** damage SHALL hit L normally

### Requirement: Leg Attack

A BA squad SHALL be able to declare `LegAttack` against a mech in its hex. Damage = `4 + vibroClaws + (myomerBooster ? activeTroopers × 2 : 0)`. A leg location SHALL be rolled; if that leg is destroyed (internal 0), the other leg SHALL be hit. Crit modifier: −2 for Hardened armor at the location, +1 if the attacker has `MISC_HUMAN_TRO_MEK`.

#### Scenario: Basic leg attack

- **WHEN** a 4-trooper squad with 1 vibroclaw, no myomer, hits an Atlas with `LegAttack`
- **THEN** damage SHALL be 5 to a rolled leg and `BALegAttackResolved { hitLocation, damage: 5, critModifier: 0 }` SHALL emit

#### Scenario: Myomer booster boosts leg-attack damage

- **WHEN** it also has Myomer Booster with 4 active troopers
- **THEN** damage SHALL be 13

#### Scenario: Destroyed leg fallback

- **WHEN** the roll lands on a destroyed left leg
- **THEN** the right leg SHALL be hit

#### Scenario: Hardened armor reduces crit chance

- **WHEN** the target leg has Hardened armor
- **THEN** `critModifier` SHALL include −2

#### Scenario: HUMAN_TRO_MEK SPA increases crit chance

- **WHEN** the attacker has `MISC_HUMAN_TRO_MEK`
- **THEN** `critModifier` SHALL include +1

### Requirement: Vibroclaw Attack

A trooper with `vibroClaws ≥ 1` SHALL be able to vibroclaw an adjacent enemy for `missilesHit(shootingStrength) × vibroClaws` (cluster table on surviving troopers). The UI MUST hide the action when `vibroClaws === 0`. Declaration SHALL go through the interactive session's physical-attack path (LegAttack shape) and resolve through the BA combat dispatch into standard damage events, not a resolver-only call. Declaration SHALL be rejected when the target is not adjacent or `vibroClaws === 0`.

#### Scenario: Vibroclaw damage on full squad

- **WHEN** a 4-trooper squad with 2 vibroclaws attacks and `missilesHit(4)` returns 3
- **THEN** damage SHALL be 6

#### Scenario: Vibroclaw button hidden when vibroClaws == 0

- **WHEN** the declaration UI renders for a squad with `vibroClaws === 0`
- **THEN** the Vibroclaw button SHALL NOT be visible

#### Scenario: Declared vibroclaw attack resolves through the combat pipeline

- **WHEN** an adjacent 2-vibroclaw squad declares the attack in the interactive session and resolution runs
- **THEN** the BA combat dispatch SHALL invoke the vibroclaw resolver and apply damage via standard damage events

#### Scenario: Non-adjacent declaration rejected

- **WHEN** a 2-vibroclaw squad two hexes away declares the attack
- **THEN** it SHALL be rejected with an adjacency reason

### Requirement: Brush-Off and Drop-Prone Dislodge

A swarmed mech SHALL be able to declare either brush-off or drop-prone dislodge per turn, not both. Brush-off SHALL use the pilot's piloting skill, consume a weapon-attack slot (hit or miss), and on success detach the targeted swarmer and deal it 1 damage per surviving trooper. Drop-prone SHALL be a PSR-gated movement action: success detaches all swarmers; failure deals pilot damage per normal failed PSR. A squad wiped out while attached SHALL auto-detach at end of turn.

#### Scenario: Successful brush-off

- **WHEN** L with 4-trooper swarmer B brushes off successfully
- **THEN** pointers SHALL clear both sides, 4 damage SHALL go to B via `allocateSquadDamage`, `BASwarmDetached { reason: 'BrushedOff' }` SHALL emit, and one weapon slot SHALL be consumed

#### Scenario: Failed brush-off

- **WHEN** the brush-off fails
- **THEN** the pointer SHALL remain, the weapon slot SHALL still be consumed, and `BABrushOffAttempted { outcome: 'miss' }` SHALL emit

#### Scenario: Drop-prone success detaches all swarmers

- **WHEN** L with swarmers B1 and B2 drops prone and passes the PSR
- **THEN** both SHALL detach, `swarmedByUnitIds` SHALL be `[]`, and two `BASwarmDetached { reason: 'DroppedProne' }` SHALL emit

#### Scenario: Auto-detach when squad destroyed

- **WHEN** end-of-turn cleanup runs after all of B's troopers died while attached to L
- **THEN** pointers SHALL clear and `BASwarmDetached { hostId: L.id, attackerId: B.id, reason: 'SquadDestroyed' }` SHALL emit

#### Scenario: Cannot declare both brush-off and drop-prone same turn

- **WHEN** L declares Drop-Prone-Dislodge after Brush-Off this turn
- **THEN** it SHALL be rejected with `'Already attempted Brush-Off this turn'`

### Requirement: Mounted-Trooper Passenger Badge

A squad with `combatState.mountedOn` set (magnetic clamps or mechanized chassis) SHALL render as a passenger badge in the host's token render group showing trooper count and squad name, with no standalone hex token. The token MAY carry `passengerBadge: { hostTokenId, slot }` as a presentation hint: `hostTokenId` names the host render group and `slot` places the badge at shoulder, side or back, without changing rules-state `mountedOn`.

#### Scenario: Mounted-on host suppresses standalone token

- **WHEN** the board renders squad B with `mountedOn === 'mech-host-1'`
- **THEN** B SHALL have no standalone token and `mech-host-1`'s token render group SHALL contain B's badge

#### Scenario: Map projections preserve host-owned badge

- **GIVEN** B mounted on H with a `passengerBadge` slot hint
- **WHEN** the map renders top-down
- **THEN** B's badge SHALL be a child of H's render group and report H's map position while preserving B's source position
- **WHEN** the map switches to isometric
- **THEN** the badge SHALL stay a child of H's isometric render group

#### Scenario: Badge updates when troopers die

- **WHEN** 2 of B's 4 troopers die while mounted
- **THEN** the badge SHALL show `2/4`

#### Scenario: Dismount restores standalone token

- **WHEN** `mountedOn` is cleared (dismount logic is out of scope)
- **THEN** B SHALL render as a standalone token at its dismount hex

### Requirement: Anti-Mek Skill Source

Swarm and leg-attack to-hit bases SHALL be the BA pilot's Anti-Mek skill (personnel-system); SPA modifiers SHALL come from `lib/spa/catalog`, including `MISC_HUMAN_TRO_MEK` and any Anti-Mek SPAs there.

#### Scenario: Anti-Mek skill drives swarm to-hit

- **WHEN** a squad whose pilot has Anti-Mek 4 swarms
- **THEN** the to-hit base SHALL be 4

#### Scenario: Anti-Mek skill drives leg-attack to-hit

- **WHEN** the same squad leg-attacks
- **THEN** the to-hit base SHALL be 4
