# skills-system Specification

## Purpose

Defines skill rules: the 40+ skill catalog, 2d6 skill checks, XP progression, role and experience defaults, cross-system skill helpers, and SPA corrections, additions and combat wiring.

## Requirements

### Requirement: Skill Catalog with 40+ Types

The system SHALL provide 40+ skill types in six categories (combat, technical, medical, administrative, physical, knowledge), each with unique id, name, description, base target number, a 10-element XP cost array, and a linked attribute (REF, DEX, INT, STR, CHA, BOD).

#### Scenario: Skill catalog contains all required skill types

- **THEN** the catalog returns 40+ definitions, each with 10 costs and a valid linked attribute

#### Scenario: Retrieve specific skill by ID

- **THEN** `getSkillType('gunnery')` has `targetNumber` 7 and `linkedAttribute` 'REF'

#### Scenario: Query skills by category

- **THEN** `getSkillsByCategory('combat')` returns 11: gunnery, piloting, gunnery-aerospace, piloting-aerospace, gunnery-vehicle, driving, gunnery-ba, anti-mek, small-arms, artillery, tactics

### Requirement: Skill Check Resolution

The system SHALL resolve checks as 2d6 vs TN, where TN = skill value (attribute-adjusted) + situational modifiers. Without the skill, TN = base TN + 4. Margin ≥ +4 SHALL be a critical success and ≤ −4 a critical failure. The random function SHALL be injectable for deterministic tests.

#### Scenario: Skilled person has lower TN than unskilled

- **THEN** gunnery 4 has a lower TN than no gunnery, whose TN is base + 4 (typically 11)

#### Scenario: Apply modifiers to skill check

- **THEN** base 7 with Range +2 and Darkness −1 gives TN 8

#### Scenario: Determine critical success and failure

- **THEN** at TN 7 a roll of 11 (margin +4) is a critical success and a roll of 3 (margin −4) a critical failure

#### Scenario: Deterministic skill check with seeded random

- **THEN** `performSkillCheck` with the same seed returns identical rolls

### Requirement: Skill Progression with XP Costs

The system SHALL price each level from the catalog, adjusted as baseCost × xpMultiplier × (1 − attrMod × 0.05) using the linked attribute's modifier. Skills SHALL not exceed level 10.

#### Scenario: Calculate XP cost for skill improvement

- **THEN** gunnery 3→4 has base cost 16 XP before adjustment

#### Scenario: High attribute reduces skill cost

- **THEN** DEX 8 (modifier +1) reduces piloting cost by the formula above

#### Scenario: Cannot improve skill beyond level 10

- **THEN** at level 10 `canImproveSkill` is false and `improveSkill` changes nothing

#### Scenario: Improve skill with sufficient XP

- **THEN** gunnery 3 with 20 XP becomes 4 and XP drops by the cost

### Requirement: Default Skills by Role and Experience Level

The system SHALL give new personnel their role's default skills, adjusted by experience: GREEN +1, REGULAR 0, VETERAN −1, ELITE −2. UNASSIGNED SHALL get none.

#### Scenario: Pilot gets combat skills

- **THEN** `createDefaultSkills(PILOT, REGULAR)` gives gunnery 4, piloting 5

#### Scenario: Tech gets technical skills

- **THEN** `createDefaultSkills(TECH, REGULAR)` gives tech-mech 5

#### Scenario: Experience level modifies skill levels

- **THEN** PILOT GREEN is 5/6 and PILOT ELITE is 2/3

#### Scenario: UNASSIGNED role has no default skills

- **THEN** UNASSIGNED gets no skills

### Requirement: Skill Helper Functions for Cross-Plan Integration

The system SHALL provide skill helpers for other campaign systems: `getTechSkillValue` (repair; 10 when unskilled), `getAdminSkillValue` (financial HR), `getMedicineSkillValue` (medical treatment), `hasSkill`, `getPersonBestCombatSkill` (turnover desirability), `getNegotiationModifier` (acquisition), and `getLeadershipSkillValue` (rank command authority).

#### Scenario: Get tech skill value for repair calculations

- **THEN** tech-mech 5 returns its effective value; no tech skill returns 10

#### Scenario: Get admin skill value for financial calculations

- **THEN** administration 4 returns its effective value

#### Scenario: Get medicine skill value for medical calculations

- **THEN** medicine 5 returns its effective value

#### Scenario: Check if person has a skill

- **THEN** `hasSkill(person, 'gunnery')` is true and `'medicine'` is false for a gunner

#### Scenario: Find best combat skill for personnel evaluation

- **THEN** gunnery 4, piloting 5, small-arms 3 returns `{ skillId: 'piloting', level: 5 }`

#### Scenario: Get negotiation modifier for acquisition

- **THEN** negotiation 3 returns a modifier

#### Scenario: Get leadership skill for rank calculations

- **THEN** leadership 4 returns its effective value

### Requirement: Fix Weapon Specialist SPA Value

Weapon Specialist SHALL give −2 to-hit with the designated weapon type.

#### Scenario: Weapon Specialist corrected value

- **THEN** firing the designated weapon type applies −2

### Requirement: Fix Sniper SPA Mechanic

Sniper SHALL halve all range modifiers, rounding down.

#### Scenario: Sniper halves medium range modifier

- **THEN** medium +2 becomes +1

#### Scenario: Sniper halves long range modifier

- **THEN** long +4 becomes +2

#### Scenario: Sniper halves minimum range modifier

- **THEN** minimum-range +3 becomes +1

### Requirement: Fix Jumping Jack SPA

Jumping Jack SHALL reduce the attacker's jump to-hit modifier from +3 to +1 and SHALL NOT modify piloting rolls.

#### Scenario: Jumping Jack affects attack modifier

- **THEN** firing after jumping applies +1

#### Scenario: Jumping Jack does not affect piloting

- **THEN** piloting rolls are unchanged

### Requirement: Fix Evasive SPA

Evasive SHALL be a declared dodge giving +2 to all attacks against the unit, forfeiting the pilot's attack that turn; it is not passive.

#### Scenario: Evasive as dodge action

- **THEN** a declared dodge gives attackers +2 and the pilot does not attack

#### Scenario: Evasive is not passive

- **THEN** without a dodge no modifier applies

### Requirement: Add Official SPAs from MegaMek

The system SHALL include about 35 further official MegaMek SPAs, including:

- Blood Stalker: −1 vs the designated target, +2 vs all others.
- Gunnery Specialist: −1 with the chosen weapon category, +1 with others.
- Range Master: the chosen range bracket's modifier becomes 0.
- Dodge Maneuver: a declared dodge gives attackers +2.
- Melee Specialist: −1 to-hit on physical attacks. Melee Master: +1 physical damage.
- Tactical Genius: no flat initiative modifier; its reroll gate is tracked separately.
- Pain Resistance: ignore the first wound for modifiers. Iron Man: −2 consciousness TN.
- Hot Dog: shutdown threshold +3.
- Edge: spend a tracked point to reroll one combat die or negate one critical hit.
- Cluster Hitter: +1 on the cluster hit table. Multi-Tasker: secondary-target penalty −1.
- Forward Observer: reduced spotter movement penalty. Environmental Specialist: reduced environmental to-hit penalties.

#### Scenario: Blood Stalker SPA added

- **THEN** −1 vs the designated target, +2 vs others

#### Scenario: Gunnery Specialist SPA added

- **THEN** −1 with the category, +1 with others

#### Scenario: Range Master SPA added

- **THEN** the chosen bracket's modifier is 0

#### Scenario: Dodge Maneuver SPA added

- **THEN** a dodge gives attackers +2

#### Scenario: Melee Specialist SPA added

- **THEN** physical attacks get −1 to-hit

#### Scenario: Melee Master SPA added

- **THEN** physical damage +1

#### Scenario: Tactical Genius SPA added

- **THEN** no flat initiative modifier; the reroll gate is separate

#### Scenario: Pain Resistance SPA added

- **THEN** the first wound is ignored for modifiers

#### Scenario: Iron Man SPA added

- **THEN** consciousness TN −2

#### Scenario: Hot Dog SPA added

- **THEN** shutdown threshold +3

#### Scenario: Edge SPA added

- **THEN** a point MAY reroll one combat die or negate one critical; points decrement per use

#### Scenario: Cluster Hitter SPA added

- **THEN** cluster table roll +1

#### Scenario: Multi-Tasker SPA added

- **THEN** secondary-target penalty −1

#### Scenario: Forward Observer SPA added

- **THEN** spotter movement penalty is reduced

#### Scenario: Environmental Specialist SPA added

- **THEN** environmental penalties are reduced

### Requirement: Wire All SPAs into Combat Pipeline

All defined SPAs SHALL apply through the spa-combat-integration system: gunnery SPAs in to-hit modifiers, piloting SPAs in PSRs, Melee Master in physical damage, Hot Dog in shutdown checks, and initiative with flat modifiers kept distinct from reroll gates such as Tactical Genius.

#### Scenario: SPA modifiers included in to-hit calculation

- **THEN** all applicable attacker gunnery SPAs enter the to-hit list

#### Scenario: SPA modifiers included in PSR resolution

- **THEN** applicable piloting SPAs apply to PSRs

#### Scenario: SPA modifiers included in damage calculation

- **THEN** Melee Master modifies physical damage

#### Scenario: SPA modifiers included in heat checks

- **THEN** Hot Dog modifies shutdown TNs

#### Scenario: SPA modifiers included in initiative

- **THEN** flat initiative modifiers are distinct from reroll gates
