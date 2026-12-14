# scenario-generation Specification

## Purpose

Generated battles: scenario templates, BV-scaled OpFor, battle modifiers, terrain and planetary conditions, AtB combat roles and weekly generation, contract linkage into sessions, and the seeded random force and pilot generators used by swarm runs.

## Requirements
### Requirement: Scenario Template System

Scenario templates SHALL define battle objectives and conditions.

#### Scenario: Select scenario template

- **GIVEN** a user is creating an encounter
- **WHEN** they choose "Generate Scenario"
- **THEN** available scenario templates are displayed
- **AND** templates show name, description, and objective type

#### Scenario: Template properties

- **THEN** a template MUST have `id`, `name`, `objectiveType`, `victoryConditions` and `deploymentZones`, and MAY have `turnLimit`, `specialRules` and `description`

#### Scenario: Objective types

- **THEN** objective types SHALL include destroy, capture, defend, escort, recon and breakthrough

### Requirement: OpFor Generation

The opposing force target SHALL be `round(playerBV × difficulty × variation / 100)`. Draw an integer from 0 through 7 with equal probability. The percentage is `100 + (roll − 3) × 5`.

#### Scenario: OpFor BV calculation with variation

- **GIVEN** a 10000 BV player force and difficulty 1.0
- **THEN** roll 0 gives 8,500 BV (85%) and roll 7 gives 12,000 BV (120%)

#### Scenario: Lance size by faction

- **THEN** Inner Sphere SHALL use lance size 4, Clan star size 5 and ComStar Level II size 6

#### Scenario: Generate OpFor with default settings

- **WHEN** generating at difficulty "Regular" (100%)
- **THEN** the target ranges from 85% to 120% of player BV, units come from the faction RAT and skills match the difficulty

#### Scenario: Generate OpFor with difficulty scaling

- **GIVEN** a 10000 BV player force
- **WHEN** generating at "Veteran" (110%)
- **THEN** the target is `round(11000 × variation / 100)` and enemy skills are in the 3/4 to 2/3 range

#### Scenario: OpFor lance selection

- **THEN** units SHALL approximate the target BV and respect scenario conditions (for example no tanks in low gravity)

### Requirement: Battle Modifiers

Encounters SHALL roll battle modifiers. A modifier MUST have `id`, `name`, `description` and `effect` (positive/negative/neutral) and MAY have requirements, exclusions and implementation details.

#### Scenario: Roll random modifiers

- **GIVEN** a maximum of 3
- **THEN** 0-3 modifiers SHALL be chosen from the available pool

#### Scenario: Modifier properties

- **THEN** each modifier SHALL carry the required fields above

#### Scenario: Facility-forced modifiers

- **GIVEN** an enemy facility nearby
- **THEN** its facility modifiers SHALL be included and SHALL count toward the limit

#### Scenario: Modifier stacking

- **THEN** conflicting modifiers SHALL be replaced with alternatives, and no modifier SHALL appear twice

### Requirement: Terrain Selection

Terrain SHALL follow conditions.

#### Scenario: Biome-based terrain

- **GIVEN** a track with "jungle" biome
- **THEN** jungle map presets SHALL be selected and terrain features SHALL match the biome

#### Scenario: Temperature effects

- **GIVEN** a track with extreme temperature
- **THEN** the temperature modifier SHALL apply and heat-affected units SHALL be affected

#### Scenario: Facility terrain

- **GIVEN** an encounter at an enemy base
- **THEN** reinforced buildings and defensive positions SHALL be placed

### Requirement: Generator Configuration

The system SHALL allow configuration of generation parameters.

#### Scenario: Configure difficulty

- **GIVEN** the encounter generation UI
- **WHEN** the user selects difficulty level
- **THEN** BV multiplier and skill ranges update
- **AND** the preview reflects the new difficulty

#### Scenario: Configure modifier count

- **GIVEN** the encounter generation UI
- **WHEN** the user sets maximum modifiers to 1
- **THEN** at most 1 modifier is generated
- **AND** battles are more predictable

#### Scenario: Manual override

- **GIVEN** a generated scenario
- **WHEN** the user edits the enemy force
- **THEN** units can be added, removed, or changed
- **AND** the modified scenario is used

### Requirement: Generation Preview

The system SHALL preview generated content before confirmation.

#### Scenario: Preview OpFor

- **GIVEN** a scenario has been generated
- **WHEN** viewing the preview
- **THEN** all enemy units are listed with their stats
- **AND** total enemy BV is displayed
- **AND** BV comparison to player force is shown

#### Scenario: Preview modifiers

- **GIVEN** modifiers have been rolled
- **WHEN** viewing the preview
- **THEN** each modifier is listed with its effect
- **AND** positive/negative impact is clearly indicated

#### Scenario: Regenerate option

- **GIVEN** the user is viewing a preview
- **WHEN** they click "Regenerate"
- **THEN** a new scenario is generated with the same parameters
- **AND** the preview updates with new results

### Requirement: Combat Role System

A force in an active campaign SHALL take one of 7 combat roles, each with a base weekly battle chance.

#### Scenario: Combat role assignment

- **THEN** the role SHALL be one of Maneuver, Frontline, Patrol, Training, Cadre, Auxiliary, Reserve

#### Scenario: Battle chance per role

- **THEN** base chances SHALL be Patrol 60%, Maneuver 40%, Frontline 20%, Training and Cadre 10%, and Auxiliary and Reserve 0% (never generate battles)

### Requirement: AtB Scenario Type Selection

A triggered battle SHALL roll the role's die and add MekStation's fixed +1 before table lookup. Contract morale does not change this offset.

#### Scenario: Maneuver role scenario selection

- **THEN** use d40 + 1 on the Maneuver table. A natural 40 reaches 41.
  - 1: Base Attack (enemy attacks, unreachable with the fixed offset)
  - 2-8: Breakthrough
  - 9-16: Standup (player attacks)
  - 17-24: Standup (enemy attacks)
  - 25–32: Chase on odd results, Hold the Line on even results (player attacks)
  - 33–40: Hold the Line (player attacks)
  - 41+: Base Attack (player attacks)

#### Scenario: Patrol role scenario selection

- **THEN** roll d60 on the Patrol table: Base Attack, Chase, Hide & Seek, Probe, Extraction, Recon Raid

#### Scenario: Frontline role scenario selection

- **THEN** roll d20 on the Frontline table, which emphasizes defensive and extraction missions

#### Scenario: Training role scenario selection

- **GIVEN** a Training or Cadre team
- **THEN** roll d10 on the lower-intensity Training table

### Requirement: Scenario Conditions System

Generated scenarios SHALL carry planetary conditions that restrict force composition.

#### Scenario: Random condition generation

- **THEN** conditions SHALL include light, weather, gravity, temperature and atmosphere
- **AND** light SHALL be one of daylight, dusk, full_moon, moonless, pitch_black
- **AND** weather SHALL be one of clear, light_rain, heavy_rain, sleet, snow, fog, sandstorm

#### Scenario: Low gravity force restrictions

- **GIVEN** gravity ≤ 0.2
- **THEN** tanks SHALL be banned; mechs and aerospace SHALL be allowed

#### Scenario: Toxic atmosphere force restrictions

- **GIVEN** a toxic or tainted atmosphere
- **THEN** conventional infantry and tanks SHALL be banned; battle armor and mechs SHALL be allowed

### Requirement: Weekly Scenario Generation Processor

Scenarios SHALL be generated weekly, on Monday only, for active contracts with combat teams, when `useAtBScenarios` is on.

#### Scenario: Monday scenario generation

- **WHEN** a campaign with active contracts and combat teams advances to Monday
- **THEN** each team SHALL get a battle-chance check, and each success SHALL generate a scenario with type, OpFor and conditions

#### Scenario: Skip non-Monday days

- **WHEN** the processor runs on Tuesday
- **THEN** it SHALL return immediately with no scenarios

#### Scenario: Opt-in via campaign option

- **GIVEN** `useAtBScenarios = false`
- **THEN** no scenarios SHALL be generated and manual scenario creation SHALL still work

### Requirement: Contract-Generated Scenarios Preserve Linkage

Every encounter `scenarioGenerationProcessor` produces from a contract SHALL carry `contractId` and `scenarioId` so linkage reaches the `IGameSession` that `EncounterService` launches.

#### Scenario: Encounter is tagged with contract id

- **GIVEN** contract C (role `MANEUVER`) with a scheduled weekly scenario
- **WHEN** the processor generates scenario S and encounter E on Monday
- **THEN** E SHALL have `contractId = C.id` and `scenarioId = S.id`

#### Scenario: Standalone scenarios have null contract id

- **GIVEN** a manual scenario not on any contract
- **THEN** its encounter SHALL have `contractId = null` and `scenarioId` referencing the scenario

### Requirement: Session Launch Forwards Linkage

`EncounterService.launchEncounter(E)` SHALL copy the encounter's `contractId` and `scenarioId` into the session config.

#### Scenario: Launched session carries linkage

- **GIVEN** E with `contractId = C` and `scenarioId = S`
- **THEN** the session config SHALL contain `contractId = C` and `scenarioId = S`

#### Scenario: No linkage does not fail launch

- **GIVEN** E with both ids `null`
- **THEN** the session SHALL launch with `contractId = null` and `scenarioId = null`

### Requirement: Random Force Generator from Real Catalog

`generateRandomForce` SHALL build an `IForce` whose `assignments[]` come from the 4,196-unit canonical catalog (`public/data/units/battlemechs/index.json`), filtered by BV budget, tonnage range, era and tech base. It SHALL:

1. Filter the index by every filter given (BV bucket implied by budget, tonnage min/max, era, tech base).
2. Draw from a `WeightedTable` weighted by inverse BV, so tight budgets favor lighter mechs.
3. Use a `SeededRandom` from the per-run seed, so one seed gives one force.
4. Greedy-fill: pick, subtract BV, re-weight the remaining candidates that fit, until the force size is reached or the remaining budget is within ±5%.
5. Cap duplicate chassis (default `Math.ceil(count / 4)`), excluding a capped chassis for the rest of the assembly.
6. Throw `BudgetUnsatisfiableError` with the achievable BV range when greedy fill cannot meet the budget within tolerance, without retrying.

#### Scenario: Generate force within BV tolerance

- **GIVEN** `bvBudget = 5000`, `count = 3`, `era = 3050`, `techBase = 'IS'`, `seed = 42`
- **THEN** there SHALL be exactly 3 assignments with summed BV in [4750, 5250]
- **AND** every unit SHALL be era `3050` or earlier and tech base `IS` in the index

#### Scenario: Same seed produces same force

- **WHEN** called twice with identical filters and `seed = 42`
- **THEN** both `assignments[]` SHALL be byte-identical, in the same order

#### Scenario: Duplicate chassis cap enforced

- **GIVEN** `count = 8` (default cap `Math.ceil(8/4) = 2`)
- **THEN** no chassis SHALL appear more than twice

#### Scenario: Unsatisfiable budget throws explicit error

- **GIVEN** `bvBudget = 1500`, `count = 2`, and candidates only in [800, 1200] BV (no pair fits within ±5% of 1500)
- **THEN** `BudgetUnsatisfiableError` SHALL be thrown with the achievable range, and no retry attempted

#### Scenario: Filter narrows candidate pool

- **GIVEN** `tonnageMin = 80`, `tonnageMax = 100`
- **THEN** every chosen unit SHALL weigh 80-100 tons

### Requirement: Pilot Synthesis from Skill Template

Pilot synthesis SHALL build fresh `IPilot`s from an `IPilotSkillTemplate` (the type of `IOpForConfig.pilotSkillTemplate`). Synthesized pilots SHALL:

1. Have UUIDs from the per-run `SeededRandom`, so one seed gives the same ids.
2. Draw `skills.gunnery` uniformly from `gunneryRange`, inclusive.
3. Draw `skills.piloting` uniformly from `pilotingRange`, inclusive.
4. Never be persisted to the pilot vault (`usePilotStore`); they live only for the swarm run.

#### Scenario: Synthesized skills land in template band

- **GIVEN** `gunneryRange = [3, 5]`, `pilotingRange = [4, 6]`, `count = 100`, `seed = 42`
- **WHEN** `generateRandomPilots({ strategy: 'template', skillTemplate, count, random, … })` is called
- **THEN** every gunnery SHALL be in [3, 5] and every piloting in [4, 6]
- **AND** every value in each range SHALL appear at least once

#### Scenario: Synthesized pilots have unique IDs

- **GIVEN** `count = 50`
- **THEN** all 50 ids SHALL be unique within the run

#### Scenario: Synthesized pilots not persisted to vault

- **WHEN** `usePilotStore.getState().pilots` is read after a run that synthesized 10 pilots
- **THEN** none of their ids SHALL appear and the vault SHALL be unchanged

### Requirement: Force/Pilot Pairing for Swarm Runs

Generated forces and pilots SHALL pair 1:1 by index (assignment[i] ↔ pilot[i]), writing `pilotId` on each assignment. The output SHALL pass through `encounterToGameSession.buildGameUnitsForForce` unchanged.

#### Scenario: Pairing is sequential and complete

- **GIVEN** 4 assignments and 4 pilots
- **THEN** `assignments[i].pilotId` SHALL equal `pilots[i].id` for each i, and none SHALL be null

#### Scenario: Paired output drives existing encounter pipeline

- **WHEN** `buildGameUnitsForForce(force, side, getPilotById)` runs with `getPilotById` over the synthesized pilots
- **THEN** each `IGameUnit` SHALL carry its pilot's `gunnery` and `piloting`, not defaults
- **AND** the encounter flow SHALL run end to end with no change to `encounterToGameSession`

### Requirement: Routed Enemy Generates No Scenarios

An ACTIVE contract whose enemy morale is ROUTED SHALL generate no scenario, whatever the battle-chance roll; every other level generates as before. This is MekHQ's pinned rule that scenario odds against a routed enemy are -1 (StratConRulesManager.java:4492-4495, e7adc2c). ROUTED support is partial: the early end, payout and rout end date are not implemented, so a routed contract has no battles until a monthly morale check rallies it or it expires.

#### Scenario: A routed contract is skipped

- **GIVEN** Monday, AtB scenarios on, and an ACTIVE ROUTED contract with a team whose battle roll hits
- **THEN** no scenario SHALL be generated for it

#### Scenario: Other levels still generate

- **GIVEN** the same setup at CRITICAL, WEAKENED, STALEMATE, ADVANCING, DOMINATING or OVERWHELMING
- **THEN** a scenario SHALL be generated

#### Scenario: Only the routed contract is skipped

- **GIVEN** a ROUTED and a STALEMATE contract, both ACTIVE
- **THEN** a scenario SHALL be generated for the STALEMATE contract only
