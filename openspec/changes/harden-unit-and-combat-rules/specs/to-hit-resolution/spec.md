## ADDED Requirements

### Requirement: Derive the same ranged modifiers for an equal declaration

Player, AI and simulation attack resolution SHALL derive the same range, applicable cover, posture and pilot wound modifiers from the same battlefield inputs. A projection SHALL explain the modifiers actually charged.

#### Scenario: Hull-down BattleMech in partial cover

- **WHEN** a pilot with gunnery 4 and two wounds fires at a hull-down BattleMech at short range in partial cover with no other modifiers
- **THEN** the default attack number is 8, with 2 for wounds and 2 for hull-down
- **AND** the ordinary partial cover modifier is absent
- **AND** removing cover makes the attack number 6

These are the [MekStation defaults](../../../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings). MegaMek `48fcb2f64` treats these differently in ComputeAttackerToHitMods.java:423–451, LosEffects.java:1142–1157 and ComputeTerrainMods.java:155,284–291.

#### Scenario: Attacker and target families affect the same shot

- **WHEN** a stationary BattleMech with gunnery 4 attacks stationary Battle Armor at short range with no other modifiers
- **THEN** the attack number is 5 because of the target family, including when the target occupies a short building
- **AND** a conventional infantry attacker walking under otherwise identical conditions has an attack number of 4
- **AND** jumping Battle Armor also avoids the ordinary attacker movement penalty

#### Scenario: Aircraft on a ground map

- **WHEN** a Small Craft has completed landing and the attack would otherwise require 4
- **THEN** the declaration and forecast both require 3
- **AND** a fighter, a DropShip or an aircraft still landing at altitude zero does not receive that reduction
- **AND** the ground movement table does not add a movement penalty for aerospace targets

MegaMek `48fcb2f64a1b`, `Compute.java:2791–2794,3011–3013`, `ComputeTargetToHitMods.java:313–324`, `SmallCraft.java:157–160`, `Dropship.java:149–152` and `IAero.java:945–979`.

### Requirement: Rank and declare an eligible ranged plan

A live ranged planner SHALL use the represented attacker's firing arcs, available mounts, range, sight, pilot state and board modifiers. It SHALL preserve a permitted indirect trajectory separately from ammunition selection. The declaring engine SHALL validate it. Availability checks SHALL distinguish repeated mounts using the unit roster rather than a selected subset.

#### Scenario: An opponent is visible only to a spotter

- **WHEN** a hull-down vehicle has a front mount permitted to fire indirectly through a spotter
- **THEN** the bot can select and declare that indirect shot in interactive, complete and simulated games
- **AND** losing the spotter removes that option when no other permitted indirect path exists
- **AND** an explicit direct shot through the obstruction remains unavailable even with a spotter
- **AND** the unavailable shot cannot elect a primary target

#### Scenario: A covered leg location is rolled

- **WHEN** a declared hit resolves to a covered BattleMech leg after any applicable hull-down redirection
- **THEN** cover absorbs the hit without a second location roll
- **AND** firing resources remain spent
- **AND** prone and non-Mech targets cannot receive the standing BattleMech cover bonus

#### Scenario: Two covered hits in the same phase

- **WHEN** two five-point attacks hit covered legs behind a building with construction factor 12
- **THEN** the first terrain event leaves 7 and the second leaves 2
- **AND** the committed board, recovery and replay show the same remaining strength
- **AND** water cover and ordinary elevation changes do not damage a nearby structure

MegaMek `48fcb2f64a1b`, `LosEffects.java:1526–1534,1771–1809`, `WeaponHandler.java:1668–1692` and `TWGameManager.java:29027–29075`.

MegaMek `48fcb2f64a1b`, FireControl.java:945–962,3345–3390, WeaponFireInfo.java:415–418,1084–1086, ComputeToHit.java:359–385,458–477 and PartialCover.java:59–64,83–93. The linear scoring preference and hull-down replacement are MekStation decisions.

## MODIFIED Requirements

### Requirement: Range Bracket Modifiers

The system SHALL calculate each mount's bracket separately. Short adds 0, Medium adds 2, Long adds 4 and Extreme adds 6. Beyond the last represented bracket the range modifier is infinite and the attack is impossible. A shared volley summary SHALL NOT replace an individual mount's recorded number. Historical events without per-mount results retain their shared number.

On a ground map, use the shortest distance between occupied hexes. A grounded DropShip occupies its center and six neighbors. The [line of sight](../../../../../src/utils/gameplay/lineOfSight.RULES.md) may use a different pair of hexes. See MegaMek `48fcb2f64a1b`, `Compute.java:1311–1319,1562–1587,1600–1657,2003–2017,2114–2124` and `Dropship.java:581–589`. Extreme range remains a MekStation option choice.

#### Scenario: Two mounts in one category have different brackets

- **GIVEN** gunnery 4, range 7, profiles 3/6/9 and 5/10/15 and no other modifiers
- **THEN** the first mount requires 8 and the second requires 6 in either declaration order
- **AND** an eligible C3 spotter four hexes from the target changes those numbers to 6 and 4

#### Scenario: Zero range against a different unit

- **WHEN** the closest distance is zero
- **THEN** a conventional platoon's personal weapon and a Battle Armor mount can fire
- **AND** a conventional field piece, a TAG designator or an ordinary BattleMech laser cannot use the personal-weapon exception
- **AND** the personal weapon uses the infantry range table, including any applicable point-blank and support penalties from the recorded secondary
- **AND** a regular suit mount keeps its own minimum range

See MegaMek `48fcb2f64a1b`, `Compute.java:1317,1538–1548,1676–1686,1724–1875`. The [represented cases and limits](../../../../../src/utils/gameplay/weaponAttackBuilder.RULES.md#declared-trajectory-and-family-inputs) exclude disposable-weapon encumbrance and other zero-range exceptions.

#### Scenario: Short range no modifier

- **THEN** short range SHALL add +0

#### Scenario: Medium range modifier

- **THEN** medium range (> short, ≤ medium) SHALL add +2

#### Scenario: Long range modifier

- **THEN** long range (> medium, ≤ long) SHALL add +4

#### Scenario: Extreme range modifier

- **THEN** extreme range (> long, ≤ extreme) SHALL add +6

#### Scenario: Out of range impossible

- **THEN** beyond extreme range the range term SHALL be infinite and the mount unavailable

### Requirement: Minimum Range Penalty

For a ground-to-ground attack using standard weapon ranges, the system SHALL add `minimumRange - distance + 1` when the mount has a positive minimum and the actual distance is at or below it. A better C3 bracket does not change that distance. See MegaMek `48fcb2f64a1b`, `Compute.java:1653–1657,1669–1686`.

#### Scenario: Inside minimum range penalty

- **THEN** minimum range 3 at range 1 SHALL add +3

#### Scenario: At minimum range

- **THEN** minimum range 3 at range 3 SHALL add +1

#### Scenario: Beyond minimum range no penalty

- **THEN** minimum range 3 at range 5 SHALL add nothing

### Requirement: Partial Cover Modifier

Ordinary partial cover SHALL add +1 for an eligible standing BattleMech. Under the [MekStation defaults](../../../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings), hull-down replaces that modifier with +2 when cover qualifies.

The engines SHALL derive cover from the effective board. Depth-one water or a level-one building in the target hex can supply it. On a direct line an adjacent obstruction must reach the target's height, and the attacker must be no higher. Prone and non-Mech targets cannot receive this standing cover. See MegaMek `48fcb2f64a1b`, `PartialCover.java:44–48,59–64,83–93`, `WeaponAttackAction.java:783–804`, `ComputeToHit.java:699–710` and `LosEffects.java:1142–1157,1770–1809`.

#### Scenario: Partial cover penalty

- **THEN** a target in partial cover SHALL give +1

#### Scenario: Runner derives partial cover from target-hex terrain

- **GIVEN** a simulated attack and a board where the target hex provides cover
- **THEN** the target SHALL be marked in partial cover and the +1 SHALL appear in the `AttackDeclared` modifier breakdown

#### Scenario: No board means no partial cover

- **GIVEN** no encounter board
- **THEN** the target SHALL NOT be in partial cover

### Requirement: Partial Cover Leg-Hit Conversion

After any hull-down redirection, a covered leg hit SHALL resolve as a miss against the intended target. The firing unit still spends its resources. Apply the resolved damage once to the identified [damageable cover](../../../../../src/utils/gameplay/damageableCover.RULES.md), if any. See Total Warfare p. 53 and MegaMek `48fcb2f64a1b`, `WeaponHandler.java:1607–1645,1668–1692,1716`.

#### Scenario: Leg hit on a covered target becomes a miss

- **GIVEN** a confirmed hit on a partial-cover target rolling `left_leg` or `right_leg`
- **THEN** `AttackResolved` SHALL report `hit: false` and the intended target SHALL take no damage

#### Scenario: An intervening grounded DropShip absorbs a leg hit

- **WHEN** the selected line identifies a grounded DropShip with known hull and armor as the cover
- **THEN** the resolver SHALL apply a native hit to the ship, retaining the original shooter for credit
- **AND** a second hit SHALL use the remaining armor and SHALL NOT credit another destruction of the same ship
- **AND** a legacy blocker missing its required damage data SHALL still protect the target, with no damage assigned to either unit

#### Scenario: Non-leg hit on a covered target still applies

- **THEN** a non-leg location SHALL resolve as a hit with normal damage

#### Scenario: Attack-event count invariant preserved

- **THEN** the conversion SHALL still emit one `AttackResolved`, keeping `AttackDeclared` and `AttackResolved` counts equal at match end

### Requirement: Sensor Damage Modifier

The system SHALL apply +1 per sensor hit. For a ProtoMech, cap effective head hits at two and count a destroyed head as two. Use the [sensor restrictions](../../../../../src/utils/gameplay/protomech/sensorRestrictions.RULES.md) for each mount. See MegaMek `48fcb2f64a1b`, `ProtoMek.java:178–179,316–326`, `Entity.java:13871–13928` and `Compute.java:1562–1587,1600–1650,2519–2526`.

#### Scenario: 1 sensor hit penalty

- **THEN** 1 sensor hit SHALL add +1

#### Scenario: 2 sensor hits penalty

- **THEN** 2 sensor hits SHALL add +2

#### Scenario: A ProtoMech loses its head sensors

- **WHEN** the attacker has two effective head hits
- **THEN** Short and Medium remain available at +2
- **AND** Long and Extreme are unavailable unless C3 actually improves the bracket after any Extreme adjustment
- **AND** an indirect spotter cannot grant that C3 benefit

The optional LOS bracket and the separate arm and main-gun restrictions in `Compute.java:2528–2547` are not represented by this head-sensor rule.
