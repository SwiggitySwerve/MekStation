# physical-attack-system Specification

## Purpose

Defines the physical attack phase: punch, kick, charge, DFA, push and melee weapons, plus TSM, underwater, PSR consequences, eligibility projection, self-risk and the interactive commit path. Detailed legality gates live in combat-resolution "Physical Attack Legality Gates".

## Requirements

### Requirement: Physical Attack Phase

Physical attacks SHALL be declared and resolved in their own phase, after weapon attacks and before heat. An arm that fired a weapon this turn SHALL NOT punch, and no limb SHALL both kick and punch in one turn.

#### Scenario: Phase ordering

- **WHEN** the weapon attack phase completes
- **THEN** the physical phase SHALL begin, and all physical attacks SHALL be declared and resolved before heat

#### Scenario: Physical attack restrictions

- **WHEN** available physical attacks are determined
- **THEN** an arm that fired SHALL NOT punch, and a limb SHALL NOT both kick and punch

### Requirement: Punch Attack Resolution

Punches SHALL hit on piloting skill plus modifiers (actuator, target movement, terrain), deal `ceil(weight / 10)` per arm, and use the 1d6 punch table: 1=LA, 2=LT, 3=CT, 4=RT, 5=RA, 6=Head. Actuator effects on the punching arm:

- Destroyed shoulder: the arm SHALL NOT punch.
- Destroyed upper or lower arm actuator: +2 to-hit and damage halved, rounded down.
- Destroyed hand: +1 to-hit.

#### Scenario: Punch to-hit calculation

- **WHEN** a piloting-5 unit punches
- **THEN** base TN SHALL be 5 plus actuator, target-movement and terrain modifiers

#### Scenario: Punch damage for 80-ton mech

- **THEN** an 80-ton punch SHALL deal `ceil(80 / 10) = 8` per arm

#### Scenario: Punch hit location

- **WHEN** a punch hits
- **THEN** 1d6 SHALL pick 1=LA, 2=LT, 3=CT, 4=RT, 5=RA, 6=Head

#### Scenario: Punch with destroyed shoulder actuator

- **THEN** that arm SHALL NOT punch

#### Scenario: Punch with damaged upper arm actuator

- **THEN** the punch SHALL take +2 and half damage, rounded down

#### Scenario: Punch with damaged lower arm actuator

- **THEN** the punch SHALL take +2 and half damage, rounded down

#### Scenario: Punch with destroyed hand actuator

- **THEN** the punch SHALL take +1

### Requirement: Kick Attack Resolution

Kicks SHALL hit on `piloting skill - 2` plus actuator and target-movement modifiers, deal `floor(weight / 5)`, and use the 1d6 kick table: 1-3=RL, 4-6=LL. A hit SHALL force a target PSR, and a miss an attacker PSR. Leg actuator effects on the kicking leg:

- Destroyed hip: the leg SHALL NOT kick.
- Destroyed upper or lower leg actuator: +2 to-hit.
- Destroyed foot: +1 to-hit.

Prone units SHALL NOT kick.

#### Scenario: Kick to-hit calculation

- **WHEN** a piloting-5 unit kicks
- **THEN** base TN SHALL be 3 plus actuator and target-movement modifiers

#### Scenario: Kick damage for 80-ton mech

- **THEN** an 80-ton kick SHALL deal `floor(80 / 5) = 16`

#### Scenario: Kick hit location

- **WHEN** a kick hits
- **THEN** 1d6 SHALL pick 1-3=RL, 4-6=LL

#### Scenario: Target PSR after being kicked

- **WHEN** a kick hits
- **THEN** the target SHALL make a PSR

#### Scenario: Attacker PSR after kick miss

- **WHEN** a kick misses
- **THEN** the attacker SHALL make a PSR

#### Scenario: Kick with destroyed hip actuator

- **THEN** that leg SHALL NOT kick

#### Scenario: Kick with damaged upper leg actuator

- **THEN** the kick SHALL take +2

#### Scenario: Kick with damaged lower leg actuator

- **THEN** the kick SHALL take +2

#### Scenario: Kick with destroyed foot actuator

- **THEN** the kick SHALL take +1

#### Scenario: Cannot kick while prone

- **WHEN** a unit is prone
- **THEN** it SHALL NOT kick

### Requirement: Charge Attack Resolution

Charges SHALL hit on piloting plus movement and skill-differential modifiers. For an ordinary Total Warfare charge on dry ground the target takes `ceil(attackerWeight × max(0, hexesMoved − 1) / 10)` and the attacker takes `ceil(targetWeight / 10)`. Round each result once. On a hit, both units SHALL make PSRs.

MegaMek `48fcb2f64`, `TWRulesPhysical.java:257–266,288–292`. The wet modifier halves the amount before rounding. Buildings and DropShips use attacker weight for self-damage (`ChargeAttackAction.java:530–550`).

#### Scenario: Charge to-hit calculation

- **WHEN** a piloting-5 unit charges after 4 hexes
- **THEN** base TN SHALL be 5 plus movement and skill-differential modifiers

#### Scenario: Charge damage to target

- **THEN** a 65-ton charge after 5 hexes on dry ground SHALL deal `ceil(6.5 × 4) = 26`

#### Scenario: Charge damage to attacker

- **WHEN** a charge hits a 75-ton target
- **THEN** the attacker SHALL take `ceil(75 / 10) = 8`

#### Scenario: Both units make PSR after charge

- **WHEN** a charge hits
- **THEN** attacker and target SHALL make PSRs

### Requirement: Death From Above (DFA) Attack Resolution

DFAs SHALL hit on piloting plus jump-movement modifiers. Base damage to the target is `ceil(3 × weight / 10)` on the punch table. With talons, multiply this result by 1.5 and truncate. Against infantry divide the result by 10, truncate and apply a minimum of 1. The attacker's legs take `ceil(weight / 5)` in total. On a hit, both units SHALL make PSRs. On a miss, the attacker SHALL make a +4 PSR and take normal falling damage if it fails.

Resolve each side's damage in groups of at most 5. Roll separately for each group, using the front kick table for the attacker's self-damage. MegaMek `48fcb2f64`, `DfaAttackAction.java:85–103` and `TWGameManager.java:17100–17168,17183–17205`.

#### Scenario: DFA to-hit calculation

- **WHEN** a piloting-5 unit attempts a DFA
- **THEN** base TN SHALL be piloting plus jump-movement modifiers

#### Scenario: DFA damage to target

- **THEN** a 65-ton DFA without talons against a BattleMech SHALL deal `ceil(3 × 6.5) = 20` on the punch table

#### Scenario: DFA damage to attacker legs

- **THEN** a 70-ton attacker without modifiers SHALL take 14 damage in groups of 5, 5 and 4, each with its own leg roll

#### Scenario: Both units PSR after DFA

- **WHEN** a DFA hits
- **THEN** both units SHALL make PSRs

#### Scenario: DFA miss consequences

- **WHEN** a DFA misses
- **THEN** the attacker SHALL make a +4 PSR and take falling damage on failure

### Requirement: Push Attack Resolution

Pushes SHALL hit on `piloting skill - 1`. A hit SHALL deal no damage, displace the target one hex in the push direction, and force a target PSR.

#### Scenario: Push to-hit calculation

- **THEN** a piloting-5 push SHALL have base TN 4

#### Scenario: Successful push

- **WHEN** a push hits
- **THEN** the target SHALL move one hex in the push direction, take no damage and make a PSR

### Requirement: Melee Weapon Attacks

Melee weapons SHALL need a working lower arm and hand actuator. Hatchet: -1 to-hit, `floor(weight / 5)` damage. Sword: -2, `ceil(weight / 10) + 1`. Mace: +1, `ceil(weight / 4)` (MegaMek `48fcb2f64`, `ClubAttackAction.java:114-120`).

#### Scenario: Hatchet attack

- **THEN** a hatchet SHALL take -1 and deal `floor(weight / 5)`, requiring lower arm and hand

#### Scenario: Sword attack

- **THEN** a sword SHALL take -2 and deal `ceil(weight / 10) + 1`, requiring lower arm and hand

#### Scenario: Mace attack

- **THEN** a mace SHALL take +1 and deal `ceil(weight / 4)`, requiring lower arm and hand

### Requirement: TSM Melee Damage Bonus

Active TSM, at heat >= 9, SHALL double the weight used for melee damage.

#### Scenario: TSM activation threshold

- **WHEN** a TSM unit's heat is >= 9
- **THEN** its effective weight for damage SHALL double

#### Scenario: TSM doubles punch damage

- **THEN** a 50-ton TSM punch SHALL deal `ceil(50 / 10) × 2 = 10`

#### Scenario: TSM doubles kick damage

- **THEN** a 50-ton TSM kick SHALL deal `floor(50 / 5) × 2 = 20`

### Requirement: Underwater Melee Penalty

Unless the attack specifies its own water modifier, physical attacks made in water of depth 2+ SHALL deal half damage, rounded down. Apply the reduction once.

#### Scenario: Underwater melee damage halved

- **WHEN** a unit in depth 2+ water makes a physical attack
- **THEN** its damage SHALL be halved, rounded down

### Requirement: Physical Attack Resolution Flow

Resolution SHALL run in this order:

1. Check restrictions (actuators, weapon fire, prone); a restricted attack returns a failed result with a reason.
2. Compute the TN with all modifiers.
3. Roll 2d6.
4. On a hit, compute damage and roll the 1d6 location: the punch table for punch, DFA and melee weapons, the kick table for kicks.
5. On a miss, apply miss consequences.

PSRs:

- Kick hit: target PSR.
- Kick miss: attacker PSR.
- DFA hit: both units.
- DFA miss: attacker at +4.
- Charge hit: both units.
- Push hit: target PSR.

#### Scenario: Complete attack resolution

- **WHEN** a physical attack resolves
- **THEN** it SHALL check restrictions (failing with a reason), compute the TN, roll 2d6, then on a hit compute damage and location, or on a miss apply miss consequences

#### Scenario: Hit location determination

- **WHEN** a physical attack hits
- **THEN** 1d6 SHALL use the punch table for punch, DFA and melee, and the kick table for kick

#### Scenario: PSR triggers

- **WHEN** a kick, DFA, charge or push resolves
- **THEN** PSRs SHALL follow the list above

### Requirement: Injectable Randomness for Physical Attacks

Physical attack resolution SHALL use the injectable DiceRoller.

#### Scenario: Deterministic physical attack resolution

- **WHEN** resolution uses a seeded DiceRoller
- **THEN** identical inputs and seeds SHALL give identical rolls and locations

### Requirement: UI-Facing Eligibility Projection

`getEligiblePhysicalAttacks(attacker: IUnitGameState, target: IUnitGameState | null, context: IEligibilityContext)` SHALL return every represented physical attack type with its TN, damage, self-risk, failed restriction codes and the hit-location table the resolver will use. For a hull-down Mek-style attacker, MegaMek applies the kick table in two cases, and the projection and the resolver SHALL both follow it:

- a punch against a target whose base elevation is at the attacker's arm elevation;
- a club-style melee-weapon attack against a Mek-style target.

#### Scenario: Hull-down punch projects MegaMek hit table

- **GIVEN** a hull-down attacker with a legal punch target at its arm elevation
- **THEN** the punch row SHALL use the kick table, and the resolver SHALL use the same table

#### Scenario: Hull-down club projects MegaMek hit table

- **GIVEN** a hull-down attacker with a melee weapon and a Mek-style target
- **THEN** the melee row SHALL use the kick table

### Requirement: Self-Risk Summary in Options

Each `IPhysicalAttackOption` SHALL carry `selfRisk`: damage to the attacker, PSR or auto-fall conditions, and displacement needs. The forecast modal SHALL render it without re-deriving rules.

#### Scenario: Charge self-risk includes collision damage

- **GIVEN** a 60-ton attacker charging a 40-ton target
- **THEN** `selfRisk.damageToAttacker` SHALL be 4 and `selfRisk.pilotingSkillRoll` SHALL be `{trigger: "ChargeCompleted", required: true}`

#### Scenario: DFA self-risk includes leg damage + miss-fall

- **GIVEN** a 55-ton DFA
- **THEN** `selfRisk.damageToAttacker` SHALL be 11 (leg damage on hit or miss) and `selfRisk.onMiss` SHALL be `"AttackerFalls"`

#### Scenario: Push self-risk is empty

- **THEN** a Push SHALL have `selfRisk.damageToAttacker` 0 and `selfRisk.onMiss` null

### Requirement: Physical Attack Eligibility Projection

`getEligiblePhysicalAttacks(attacker, target): IPhysicalAttackOption[]` SHALL return each represented type with its TN, damage, self-risk and failed restriction codes. Charge eligibility SHALL also use the attacker's movement mode, runtime conversion mode, airborne VTOL/WiGE state, enabled optional rules, vehicle crew stun, unit type and whether it ran. Land-Air 'Mechs in fighter mode SHALL have non-charge rows blocked with `AttackerCannotUsePhysical`. Airborne VTOL/WiGE AirMeks SHALL have push blocked with `AttackerAirborne`.

#### Scenario: Airborne AirMek has no push highlight

- **GIVEN** an airborne AirMek-mode LAM adjacent to an enemy Mek
- **THEN** its push row SHALL be blocked with `AttackerAirborne`, and declaration validation SHALL reject the push with `AttackerAirborne`

### Requirement: Interactive Commit Declares Through the Engine Session

The interactive commit SHALL declare on the authoritative engine session through `InteractiveSession.applyPhysicalAttack`, never on a detached store snapshot. The store and panel snapshot SHALL be derived from the engine session after commit. The tactical action dock SHALL dispatch `physical-attack` to this path.

#### Scenario: Committed physical attack is present on the engine session

- **GIVEN** a staged legal attacker and target in the PhysicalAttack phase
- **WHEN** the UI confirms a kick, punch, charge or DFA
- **THEN** `InteractiveSession.getSession()` SHALL carry `PhysicalAttackDeclared`, the store snapshot SHALL be derived from it, and advancing SHALL resolve the attack

#### Scenario: Declared attack is not silently dropped

- **WHEN** the phase advances and `resolveAllPhysicalAttacks` runs
- **THEN** the attack SHALL resolve to a hit or miss with its consequences, and the engine SHALL NOT lack a declaration the panel shows as "Declared"

#### Scenario: Dock physical-attack action reaches the commit path

- **WHEN** the dock or context menu dispatches `actionId: 'physical-attack'` with an attack-type payload through `onAction`
- **THEN** a `'physical-attack'` handler SHALL stage the type and limb and open the commit flow, not fall through to the unknown-action default
