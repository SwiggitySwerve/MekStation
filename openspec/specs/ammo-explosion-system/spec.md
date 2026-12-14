# ammo-explosion-system Specification

## Purpose

Defines ammo and Gauss explosions from critical hits and heat, CASE / CASE II / no-CASE damage handling, automatic Clan CASE, explosion events and injectable dice.

## Requirements

### Requirement: Critical Hit Ammo Explosion

A critical hit on an ammo bin SHALL explode for `remainingRounds × damagePerRound`, applied to internal structure at the bin's location, with excess transferring per normal damage transfer. An empty bin SHALL only be marked destroyed.

#### Scenario: Full ammo bin explosion

- **WHEN** a bin with 15 rounds of AC/10 ammo (10/round) is crit
- **THEN** damage SHALL be 150 to internal structure at that location, excess transferring normally

#### Scenario: Partially depleted ammo bin

- **WHEN** a bin with 3 rounds of SRM-6 ammo (2 × 6 = 12/round) is crit
- **THEN** damage SHALL be 36

#### Scenario: Empty ammo bin critical hit

- **WHEN** a bin with 0 rounds is crit
- **THEN** no explosion SHALL occur and the bin SHALL be marked destroyed

### Requirement: CASE Protection

In Total Warfare, standard CASE SHALL contain the explosion. Apply damage to remaining local structure, vent excess and resolve location loss and any cascade. The fixed 10-point cap belongs to the Core profile (MegaMek 48fcb2f64, CoreRulesExplosions.java:66–70).

For a BattleMech, resolve two pilot hits independently of containment. A working damage interrupt circuit or the optional CASE pilot rule with protection reduces the base to one. Iron Man or Pain Resistance reduces it once by one. Artificial pain shunt prevents the hits. See MegaMek 48fcb2f64, TWRulesPilot.java:56–58 and TWGameManager.java:24662–24694.

#### Scenario: CASE limits explosion to single location

- **WHEN** a bin explodes in a side torso with CASE
- **THEN** damage SHALL apply only there, nothing SHALL transfer to CT, the pilot SHALL take two hits absent modifiers, and the torso SHALL be destroyed if its structure is exhausted

#### Scenario: Standard CASE vents all excess beyond internal structure

- **GIVEN** a CASE side torso with 18 internal structure
- **WHEN** a bin there explodes for 40
- **THEN** 18 SHALL apply, 22 SHALL vent (not capped at 10, not transferred to CT), and the torso SHALL be destroyed

#### Scenario: CASE does not prevent location destruction

- **WHEN** CASE-protected explosion damage exceeds the location's structure
- **THEN** the location SHALL be destroyed, the attached arm SHALL cascade-destroy, and no further transfer SHALL occur

### Requirement: CASE II Protection

For a BattleMech, CASE II SHALL apply one point to remaining local internal structure and prevent transfer. Apply the remainder to torso rear armor or, on the head or a limb, to at most half its original armor rounded up. Armor loss counts toward the 20-point piloting check. A 2d6 roll of 8+ suppresses critical slot damage. Resolve pilot hits as under CASE Protection. See MegaMek 48fcb2f64, TWRulesExplosions.java:75–135.

#### Scenario: CASE II limits damage transfer

- **WHEN** a bin explodes in a CASE II location
- **THEN** at most one internal point SHALL apply locally and none SHALL transfer

### Requirement: No CASE Explosion Damage

Without CASE, explosion damage SHALL apply to internal structure at the location, transfer excess internally and use the pilot rule under CASE Protection.

#### Scenario: Unprotected ammo explosion

- **WHEN** a bin explodes in a location without CASE
- **THEN** damage SHALL apply to internal structure, excess SHALL transfer normally, and an unmodified BattleMech pilot SHALL take 2 hits

### Requirement: Heat-Induced Ammo Explosion

On the standard heat scale a BattleMech at final heat 19+ SHALL make one 2d6 check per heat phase. The base target is 4 at 19–22, 6 at 23–27 and 8 at 28+. Subtract the Hot Dog modifier from the target. Add 2 to the roll for an active tech officer and 1 for laser heat sinks. Meeting the target avoids an explosion.

On failure select one eligible ammunition slot. Skip empty, destroyed, missing, hit, nonexplosive and coolant bins. Rank by damage per shot × rack size, then remaining explosion damage, retaining the first exact tie in location and slot order. Combine both eligible mounts in a shared slot. With no eligible slot there is no explosion.

MegaMek 48fcb2f64, HeatResolver.java:804–842, TWGameManager.java:24711–24769 and TWRulesHeat.java:110–153 (Total Warfare p. 160).

#### Scenario: Ammo explosion check at heat 19-22

- **WHEN** heat is 19-22 in the heat phase
- **THEN** an unmodified total of 4 SHALL avoid explosion and 3 SHALL trigger selection

#### Scenario: Ammo explosion check at heat 23-27

- **WHEN** heat is 23-27
- **THEN** TN SHALL be 6

#### Scenario: Ammo explosion check at heat 28+

- **WHEN** heat is 28+
- **THEN** TN SHALL be 8

#### Scenario: Automatic shutdown and ammunition at heat 30+

- **WHEN** heat is 30+
- **THEN** shutdown SHALL be automatic and an unmodified roll of 8 SHALL still save the ammunition

#### Scenario: Tied racks in a heat-induced explosion

- **WHEN** a check fails with two eligible single bins of equal rack damage
- **THEN** the bin with greater remaining explosion damage SHALL explode

### Requirement: Gauss Rifle Explosion

A critical hit on a Gauss rifle SHALL deal 20 explosion damage to its location regardless of ammo and destroy the rifle.

#### Scenario: Gauss rifle critical hit explosion

- **WHEN** a Gauss rifle is crit
- **THEN** 20 damage SHALL apply to its location regardless of ammo and it SHALL be destroyed

### Requirement: Clan OmniMech Default CASE

When loading a Clan BattleMech or one already equipped with Clan CASE, the loader SHALL add Clan CASE at each location containing explosive equipment unless opted out or already protected by CASE or CASE II. Check both locations of split equipment. Omit zero-slot CASE from MTF only where Clan chassis and Clan internal structure guarantee regeneration. Preserve it explicitly with Inner Sphere structure.

MegaMek `48fcb2f64`, `MekFileParser.java:706` and `Mek.java:3379–3422`, citing TechManual p. 210 and errata v8 p. 18.

#### Scenario: Clan OmniMech CASE in side torsos

- **WHEN** a Clan OmniMech has explosive ammunition in a side torso with no other protection or opt-out
- **THEN** standard CASE SHALL contain explosions there

### Requirement: Ammo Explosion Events

Every ammo explosion SHALL emit `AmmoExplosion` with binId, location, totalDamage, isCASEProtected and pilotDamage.

#### Scenario: AmmoExplosion event emitted

- **WHEN** a bin explodes
- **THEN** `AmmoExplosion` SHALL include binId, location, totalDamage, isCASEProtected, pilotDamage

### Requirement: Injectable Randomness for Ammo Explosions

All ammo explosion resolution SHALL use the injectable DiceRoller.

#### Scenario: Deterministic ammo explosion resolution

- **WHEN** heat-induced checks run with a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical outcomes

### Requirement: Ammo Explosion Triggered by Critical Hit on Loaded Bin

A crit on an ammo slot with ≥1 loaded round SHALL emit `AmmoExplosion { unitId, ammoBinId, location, damage, source: 'critical_hit' }` with damage = `roundsRemaining × damagePerRound`, applied to the bin's location BEFORE any cascade transfer.

#### Scenario: AC/20 ammo crit with 5 rounds remaining

- **GIVEN** an Atlas AC/20 bin in RT with 5 rounds (20/round)
- **WHEN** the runner processes a crit on it
- **THEN** `AmmoExplosion { ammoBinId: 'ac20-ammo', location: 'RT', damage: 100, source: 'critical_hit' }` MUST emit, followed by local internal damage and any permitted transfer

#### Scenario: Empty ammo bin crit produces no explosion

- **GIVEN** that bin with `roundsRemaining: 0`
- **WHEN** the crit is processed
- **THEN** `ComponentDestroyed { component: 'ac20-ammo' }` MUST emit and no `AmmoExplosion`

### Requirement: Heat-Triggered Ammo Explosion

The post-attack heat phase SHALL use the injected `D6Roller` for Heat-Induced Ammo Explosion. Only an exploding slot produces the heat event.

#### Scenario: Heat 19 with seeded roller producing trigger roll

- **GIVEN** an Atlas at heat 19 with a 5-round AC/20 bin and a `SeededD6Roller` giving an unmodified total of 3
- **WHEN** the heat phase resolves
- **THEN** `AmmoExplosion { source: 'heat_overflow' }` MUST emit before applying the explosion damage

#### Scenario: Heat 19 with safe roll produces no explosion

- **WHEN** the unmodified total is 4 at heat 19
- **THEN** no `AmmoExplosion` MUST emit

### Requirement: CASE Confines Ammo Explosion Damage

With standard CASE, `AmmoExplosion` damage MUST stay in the location with no `TransferDamage`; it applies up to remaining internal structure and vents all excess with no cap, so the location is destroyed exactly when its structure is exhausted.

#### Scenario: AC/20 ammo cookoff in RT with CASE

- **GIVEN** an Atlas RT AC/20 bin (5 rounds = 100) with CASE in RT
- **WHEN** the bin is crit
- **THEN** `AmmoExplosion { location: 'RT', damage: 100, caseProtection: 'case' }` MUST emit, damage MUST apply up to RT's structure and vent the rest
- **AND** no `TransferDamage { from: 'RT', to: 'CT' }` MUST emit, and the unit MUST survive with CT untouched though RT is destroyed

### Requirement: CASE-II Confines Ammo Damage Within Location Without Destroying

The engine SHALL apply CASE II Protection and emit `LocationDestroyed` only when structure is exhausted.

#### Scenario: AC/20 ammo cookoff in RT with CASE-II

- **GIVEN** a Clan Mad Cat with a 3-round LB-X/20 bin and CASE-II in RT
- **WHEN** the bin is crit
- **THEN** `AmmoExplosion { source: 'critical_hit' }` and `ComponentDestroyed { component: 'lbx20-ammo' }` MUST emit
- **AND** one point MUST hit remaining RT structure, the remainder can strip RT rear armor, and no damage SHALL transfer to CT

### Requirement: Ammo Explosion Without CASE Cascades Per Damage Transfer Chain

Without CASE or CASE-II, explosion damage MUST follow the combat-resolution transfer chain (LT/RT → CT, LA → LT, RA → RT, LL → LT, RL → RT) via `LocationDestroyed` + `TransferDamage`. HD damage does not transfer.

#### Scenario: Side-torso ammo explosion without CASE destroys CT

- **GIVEN** an Atlas RT AC/20 bin (100 damage), RT at 22 armor and 20 structure, CT at 30 structure, no CASE
- **WHEN** the explosion fires
- **THEN** the 100-point `AmmoExplosion` MUST bypass armor, consume 20 RT structure, emit `LocationDestroyed` for RT and transfer 80 internally to CT
- **AND** loss of the remaining 30 CT structure, `LocationDestroyed` for CT and `UnitDestroyed { cause: 'ct_destroyed' }` MUST follow
