# quirk-combat-integration Specification

## Purpose

Defines unit and weapon design quirk effects on to-hit, PSRs, physical attacks, initiative, heat and campaign maintenance, plus the quirk ID constants, catalog, parsing and helper functions (`src/utils/gameplay/quirkModifiers/`).

## Requirements

### Requirement: Targeting Quirk — Improved Targeting

Improved Targeting (Short/Medium/Long) SHALL give -1 to-hit in its range bracket.

#### Scenario: Improved Targeting Short

- **THEN** Improved Targeting (Short) SHALL give -1 at short range

#### Scenario: Improved Targeting Medium

- **THEN** Improved Targeting (Medium) SHALL give -1 at medium range

#### Scenario: Improved Targeting Long

- **THEN** Improved Targeting (Long) SHALL give -1 at long range

### Requirement: Targeting Quirk — Poor Targeting

Poor Targeting (Short/Medium/Long) SHALL give +1 to-hit in its range bracket.

#### Scenario: Poor Targeting Short

- **THEN** Poor Targeting (Short) SHALL give +1 at short range

#### Scenario: Poor Targeting Medium

- **THEN** Poor Targeting (Medium) SHALL give +1 at medium range

#### Scenario: Poor Targeting Long

- **THEN** Poor Targeting (Long) SHALL give +1 at long range

### Requirement: Piloting Quirk — Easy to Pilot

Easy to Pilot SHALL give -1 to terrain-triggered PSRs.

#### Scenario: Easy to Pilot terrain PSR

- **WHEN** the unit makes a terrain-entry PSR
- **THEN** its TN SHALL drop by 1

### Requirement: Piloting Quirk — Stable

Stable SHALL give -1 to all PSRs.

#### Scenario: Stable unit PSR bonus

- **THEN** any PSR TN SHALL drop by 1

### Requirement: Piloting Quirk — Hard to Pilot

Hard to Pilot SHALL give +1 to all PSRs.

#### Scenario: Hard to Pilot PSR penalty

- **THEN** any PSR TN SHALL rise by 1

### Requirement: Piloting Quirk — Unbalanced

Unbalanced SHALL give +1 to terrain-triggered PSRs.

#### Scenario: Unbalanced terrain PSR penalty

- **WHEN** the unit makes a terrain-entry PSR
- **THEN** its TN SHALL rise by 1

### Requirement: Piloting Quirk — Cramped Cockpit

Cramped Cockpit SHALL give +1 to all piloting rolls.

#### Scenario: Cramped Cockpit piloting penalty

- **THEN** any piloting roll TN SHALL rise by 1

### Requirement: Physical Quirk — Battle Fist

Battle Fist SHALL add +1 damage to punches with the equipped arm.

#### Scenario: Battle Fist punch damage bonus

- **WHEN** the unit punches with the equipped arm
- **THEN** punch damage SHALL rise by 1

### Requirement: Physical Quirk — No Arms

No Arms SHALL forbid punches.

#### Scenario: No Arms prevents punching

- **THEN** a No Arms unit SHALL NOT punch

### Requirement: Physical Quirk — Low Arms

Low Arms SHALL remain registry-only out-of-scope audit evidence until a source-backed combat resolver exists, adding no local elevation restriction.

#### Scenario: Low Arms registry-only combat boundary

- **WHEN** a Low Arms unit makes a physical attack
- **THEN** no elevation restriction SHALL be added, and the catalog SHALL mark Low Arms registry-only out-of-scope

### Requirement: Initiative Quirk — Command Mech

Command Mech SHALL give the force +1 initiative.

#### Scenario: Command Mech initiative bonus

- **THEN** a force with a Command Mech SHALL get +1 initiative

### Requirement: Initiative Quirk — Battle Computer

Battle Computer SHALL give the force +2 initiative, not stacking with Command Mech.

#### Scenario: Battle Computer initiative bonus

- **THEN** a force with a Battle Computer SHALL get +2 initiative

#### Scenario: Battle Computer does not stack with Command Mech

- **WHEN** a force has both
- **THEN** only +2 SHALL apply, not +3

### Requirement: Defensive Quirk — Distracting

Attacks against a Distracting unit SHALL get +1 to-hit.

#### Scenario: Distracting modifier

- **THEN** enemy attacks on the unit SHALL get +1

### Requirement: Defensive Quirk — Low Profile

A successful ranged attack on a Low Profile unit SHALL glance when the roll equals the target number or exceeds it by one. The quirk itself does not supply terrain cover. Apply the glancing adjustment before transferring a hit to [damageable cover](../../../src/utils/gameplay/damageableCover.RULES.md).

MekStation also retains its local +1 to-hit modifier when the target lacks actual partial cover. This separate modifier does not redirect leg hits.

#### Scenario: Glancing direct hit

- **WHEN** a five-point laser glances
- **THEN** the resolver SHALL halve damage, rounding down to two, even when a building or grounded DropShip absorbs the hit

#### Scenario: Glancing missile hit

- **WHEN** a missile salvo glances
- **THEN** the cluster roll SHALL take −4 when applicable
- **AND** the resolver SHALL NOT halve the damage again after determining the missile count, including Streak and anti-missile system results
- **AND** an applicable BattleMech critical check SHALL retain the glancing −2

See MegaMek `48fcb2f64a1b`, `WeaponHandler.java:920,1038,1403,1627–1645,1716,1758–1764,2345–2347,2445–2449`, `MissileWeaponHandler.java:308–319` and `StreakHandler.java:80–89`. The [local aerospace critical table](../../../src/utils/gameplay/aerospace/groundedDropshipHit.RULES.md#local-limits) has no corresponding glancing modifier.

### Requirement: Combat Quirk — Sensor Ghosts

Sensor Ghosts SHALL give the unit's own attacks +1 to-hit.

#### Scenario: Sensor Ghosts attack penalty

- **THEN** the unit's attacks SHALL get +1

### Requirement: Combat Quirk — Multi-Trac

Multi-Trac SHALL remove the secondary-target penalty in the front arc only. Outside the front arc the normal +2 applies.

#### Scenario: Multi-Trac eliminates front-arc secondary penalty

- **THEN** a front-arc secondary target SHALL have no penalty

#### Scenario: Multi-Trac does not affect non-front-arc secondary targets

- **THEN** a secondary target outside the front arc SHALL have +2

### Requirement: Campaign Quirk — Rugged

Rugged 1 SHALL double the campaign maintenance cycle duration, and Rugged 2 SHALL triple it.

#### Scenario: Rugged 1 maintenance cycle

- **THEN** Rugged 1 SHALL double the cycle

#### Scenario: Rugged 2 maintenance cycle

- **THEN** Rugged 2 SHALL triple the cycle

### Requirement: Anti-Mek Quirk — Protected Actuators

Protected Actuators SHALL add +1 to infantry and battle armor anti-Mek Leg and Swarm attack TNs against the unit.

#### Scenario: Protected Actuators anti-Mek defense

- **THEN** an anti-Mek Leg or Swarm attack on the unit SHALL get +1

### Requirement: Anti-Mek Quirk — Exposed Actuators

Exposed Actuators SHALL give -1 to infantry and battle armor anti-Mek Leg and Swarm attack TNs against the unit.

#### Scenario: Exposed Actuators anti-Mek vulnerability

- **THEN** an anti-Mek Leg or Swarm attack on the unit SHALL get -1

### Requirement: Weapon Quirk — Accurate

An Accurate weapon SHALL get -1 to-hit.

#### Scenario: Accurate weapon bonus

- **THEN** that weapon's attacks SHALL get -1

### Requirement: Weapon Quirk — Inaccurate

An Inaccurate weapon SHALL get +1 to-hit.

#### Scenario: Inaccurate weapon penalty

- **THEN** that weapon's attacks SHALL get +1

### Requirement: Weapon Quirk — Stable Weapon

A Stable Weapon SHALL reduce the running to-hit penalty by 1 for that weapon.

#### Scenario: Stable Weapon reduces running penalty

- **WHEN** it fires after running
- **THEN** the running modifier SHALL be 1 lower for that weapon

### Requirement: Weapon Quirk — Improved/Poor/No Cooling

Weapon heat SHALL be -1 with Improved Cooling, +1 with Poor Cooling, and doubled with No Cooling.

#### Scenario: Improved Cooling weapon

- **THEN** the weapon SHALL generate 1 less heat

#### Scenario: Poor Cooling weapon

- **THEN** the weapon SHALL generate 1 more heat

#### Scenario: No Cooling weapon

- **THEN** the weapon SHALL generate double heat

### Requirement: Weapon Quirk Parsing from MTF/BLK

Unit loading SHALL parse weapon quirks into a record mapping weapon name to its quirk array. MTF lines use `weapon_quirk:quirk_name:weapon_name:location`, and BLK entries use `quirk_name:weapon_name`.

#### Scenario: Weapon quirks parsed from MTF format

- **THEN** MTF `weapon_quirk:quirk_name:weapon_name:location` lines SHALL populate the weapon-name → quirks record

#### Scenario: Weapon quirks parsed from BLK format

- **THEN** BLK `quirk_name:weapon_name` entries SHALL populate the weapon-name → quirks record

### Requirement: Quirk Fields in State Interfaces

`IAttackerState` SHALL carry optional `unitQuirks` (a readonly array of quirk IDs) and `weaponQuirks` (weapon ID → quirk array). `ITargetState` SHALL carry optional `unitQuirks`.

#### Scenario: unitQuirks field on IAttackerState

- **THEN** the attacker's optional `unitQuirks` SHALL list its quirk IDs

#### Scenario: weaponQuirks field on IAttackerState

- **THEN** the attacker's optional `weaponQuirks` SHALL map weapon IDs to quirk arrays

#### Scenario: unitQuirks field on ITargetState

- **THEN** the target's optional `unitQuirks` SHALL list the target unit's quirk IDs

### Requirement: Quirk ID Constants

Quirk ID constants SHALL use the MTF/BLK string values.

#### Scenario: Unit quirk ID constants

- **THEN** `UNIT_QUIRK_IDS` SHALL hold these 28 IDs:
  - `anti_air`, `improved_targeting_short`, `improved_targeting_medium`, `improved_targeting_long`, `poor_targeting_short`, `poor_targeting_medium`, `poor_targeting_long`
  - `distracting`, `low_profile`, `prototype`, `weak_legs`
  - `easy_to_pilot`, `stable`, `hard_to_pilot`, `unbalanced`, `cramped_cockpit`
  - `battle_fists_la`, `battle_fists_ra`, `no_arms`, `low_arms`
  - `command_mech`, `battle_computer`, `sensor_ghosts`, `multi_trac`
  - `rugged_1`, `rugged_2`, `protected_actuators`, `exposed_actuators`

#### Scenario: Weapon quirk ID constants

- **THEN** `WEAPON_QUIRK_IDS` SHALL hold these 6 IDs: `accurate`, `inaccurate`, `stable_weapon`, `improved_cooling`, `poor_cooling`, `no_cooling`

### Requirement: Quirk Catalog

`QUIRK_CATALOG` SHALL hold one entry for every unit and weapon quirk ID, 34 in total. Each entry SHALL have:

- `id`: the MTF/BLK ID
- `name`
- `category`: targeting, defensive, piloting, physical, initiative, combat, crit, campaign or weapon
- `pipelines`: any of to-hit, psr, initiative, physical, damage, heat, crit and campaign
- `combatEffect`
- `isPositive`

#### Scenario: Quirk catalog structure

- **THEN** every entry SHALL have `id`, `name`, `category`, `pipelines`, `combatEffect` and `isPositive`

#### Scenario: Quirk catalog completeness

- **THEN** the catalog SHALL hold 34 quirks by category:
  - 7 targeting (Anti-Air, plus Improved and Poor Targeting at three ranges)
  - 2 crit (Weak Legs, Prototype)
  - 2 defensive (Distracting, Low Profile)
  - 5 piloting (Easy to Pilot, Stable, Hard to Pilot, Unbalanced, Cramped Cockpit)
  - 6 physical (Battle Fists LA/RA, No Arms, Low Arms, Protected and Exposed Actuators)
  - 2 initiative (Command Mech, Battle Computer)
  - 2 combat (Sensor Ghosts, Multi-Trac)
  - 2 campaign (Rugged 1/2)
  - 6 weapon (Accurate, Inaccurate, Stable Weapon, Improved/Poor/No Cooling)

### Requirement: Quirk Aggregation Function

`calculateAttackerQuirkModifiers(attacker, target, rangeBracket, weaponId?)` SHALL return every applicable modifier detail:

- attacker targeting quirks, Sensor Ghosts, and Multi-Trac (using secondary-target state)
- target Distracting, and Low Profile only when the target has no partial cover
- weapon quirks (Accurate, Inaccurate, Stable Weapon), only when a weapon ID is given

Empty quirk arrays SHALL return an empty array.

#### Scenario: calculateAttackerQuirkModifiers aggregates all quirk modifiers

- **WHEN** it is called with attacker, target, bracket and weapon ID
- **THEN** it SHALL return every applicable modifier listed above

#### Scenario: Empty quirk arrays return no modifiers

- **THEN** empty attacker and target quirks SHALL return `[]`

#### Scenario: Weapon quirks only applied when weapon ID provided

- **WHEN** no weapon ID is given
- **THEN** weapon quirk modifiers SHALL be omitted

### Requirement: Quirk Utility Functions

The utilities SHALL behave as follows:

- `getQuirkCatalogSize()` returns the catalog entry count.
- `getQuirksForPipeline(p)` and `getQuirksByCategory(c)` filter the catalog.
- `hasQuirk(unitQuirks, id)` reports membership.

#### Scenario: Get quirk catalog size

- **THEN** `getQuirkCatalogSize()` SHALL return the number of catalog entries (34)

#### Scenario: Get quirks by pipeline

- **THEN** `getQuirksForPipeline('to-hit')` SHALL return every quirk whose `pipelines` include `'to-hit'`, among them the Improved and Poor Targeting, Distracting, Low Profile, Sensor Ghosts, Multi-Trac, Accurate, Inaccurate and Stable Weapon quirks

#### Scenario: Get quirks by category

- **THEN** `getQuirksByCategory('piloting')` SHALL return the 5 piloting quirks

#### Scenario: Check if unit has quirk

- **THEN** `hasQuirk(unitQuirks, 'stable')` SHALL return true only if `'stable'` is present

### Requirement: Weapon Quirk Lookup

`getWeaponQuirks(weaponQuirks, weaponId)` SHALL return that weapon's quirks, or `[]` when the weapon ID is missing or `weaponQuirks` is undefined.

#### Scenario: Get weapon quirks by ID

- **THEN** it SHALL return the weapon's quirk array, or `[]` when not found or undefined

### Requirement: Quirk Helper Functions

The helpers SHALL behave as follows:

- `hasLowProfile(unitQuirks)` reports Low Profile.
- `hasNoArms(unitQuirks)` reports No Arms.
- `isLowArmsRestricted(unitQuirks, elevationDifference)` returns false until a source-backed Low Arms resolver exists.

#### Scenario: hasLowProfile helper

- **THEN** `hasLowProfile` SHALL return true only with Low Profile

#### Scenario: hasNoArms helper

- **THEN** `hasNoArms` SHALL return true only with No Arms

#### Scenario: isLowArmsRestricted helper

- **THEN** `isLowArmsRestricted` SHALL return false
