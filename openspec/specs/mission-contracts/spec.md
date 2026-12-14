# mission-contracts Specification

## Purpose

Defines mission, contract and scenario rules: entities, payment terms, contract market generation, combat-team battle chances, offer viability, enemy morale checks, and the mission launch readiness and source-admission contracts.

## Requirements
### Requirement: Mission Entity

The system SHALL represent missions with id, name, status (created PENDING), systemId, `scenarioIds` (initially empty), and type "mission".

#### Scenario: Create mission with required fields

- **THEN** a new mission has the fields above with status PENDING and no scenarios

#### Scenario: Mission has status transitions

- **THEN** an ACTIVE mission completed successfully becomes SUCCESS

#### Scenario: Mission contains scenarios

- **THEN** `scenarioIds` ["scenario-1", "scenario-2"] references 2 scenarios

### Requirement: Contract Entity

The system SHALL extend `IContract` with AtB fields: `atbContractType` (one of 19 AtB types), ops tempo, and parts availability modifier. Contracts without `atbContractType` SHALL load with defaults.

#### Scenario: Contract has AtB type

- **THEN** a new AtB contract has one of the 19 types

#### Scenario: Legacy contracts remain compatible

- **THEN** a contract without `atbContractType` works with defaults

### Requirement: Scenario Entity

The system SHALL represent battle scenarios with id, name, status (created PENDING), missionId, `deployedForceIds`, and `objectives`.

#### Scenario: Create scenario with deployment

- **THEN** a new scenario has empty `deployedForceIds` and `objectives`

#### Scenario: Deploy forces to scenario

- **THEN** deploying ["force-1", "force-2"] sets `deployedForceIds` to them

#### Scenario: Scenario has objectives

- **THEN** two objectives ("Destroy enemy lance", "Capture base") are both present

### Requirement: Payment Terms

The system SHALL track `basePayment` (Money), `salvagePercent`, `commandRights`, and transport compensation; the player receives `salvagePercent` of collected salvage.

#### Scenario: Payment terms have base payment

- **THEN** `basePayment` 5000000 is a Money value

#### Scenario: Payment terms have salvage percentage

- **THEN** 50% of 100000 salvage pays 50000

#### Scenario: Payment terms have command rights

- **THEN** `commandRights` "Independent" grants tactical independence

### Requirement: Contract Market Generation

The system SHALL generate contracts from all 19 AtB types with type-specific properties, including type-specific length.

#### Scenario: Market offers all 19 types

- **THEN** all 19 types are in the generation pool

#### Scenario: Contract has type-specific length

- **THEN** PLANETARY_ASSAULT length uses the variable-length formula

### Requirement: Mission Store CRUD Operations

The system SHALL provide `addMission`, `removeMission`, and `updateMission` (persisted).

#### Scenario: Add mission to store

- **THEN** an added mission is retrievable by id

#### Scenario: Remove mission from store

- **THEN** a removed mission is no longer retrievable

#### Scenario: Update mission in store

- **THEN** an updated status is stored and persisted

### Requirement: Mission Query Operations

The system SHALL provide `getActiveMissions` (ACTIVE), `getActiveContracts` (active with type "contract"), and `getCompletedMissions` (SUCCESS, FAILED, BREACH).

#### Scenario: Get active missions

- **THEN** 3 ACTIVE + 2 SUCCESS returns the 3 ACTIVE

#### Scenario: Get active contracts

- **THEN** 2 active contracts + 1 active mission returns the 2 contracts

#### Scenario: Get completed missions

- **THEN** only SUCCESS, FAILED, or BREACH missions are returned

### Requirement: Scenario Management

The system SHALL provide `addScenario` (appends to the mission's `scenarioIds`), `updateScenarioStatus`, and `deployForces`.

#### Scenario: Add scenario to mission

- **THEN** the scenario id is appended to `scenarioIds`

#### Scenario: Update scenario status

- **THEN** PENDING can become VICTORY

#### Scenario: Deploy forces to scenario

- **THEN** `deployForces(["force-1", "force-2"])` sets `deployedForceIds`

### Requirement: Mission Store Persistence

The system SHALL persist missions to IndexedDB under "mekstation:campaign:{id}:missions", restoring scenarios and Money-valued payment terms intact.

#### Scenario: Missions persist to IndexedDB

- **THEN** saving writes all missions under that key

#### Scenario: Missions restore from IndexedDB

- **THEN** loading restores all missions with scenarios

#### Scenario: Contract payment terms persist

- **THEN** payment terms round-trip, including Money values

### Requirement: Type Guards

The system SHALL provide `isContract`, which narrows a mission/contract union to `IContract`.

#### Scenario: Identify contract

- **THEN** true for a contract

#### Scenario: Identify mission

- **THEN** false for a plain mission

#### Scenario: Type narrowing works

- **THEN** the true branch is typed `IContract`

### Requirement: Immutable Mission Fields

The system SHALL make all `IMission` and `IContract` fields (including `paymentTerms`) readonly; updates create new objects.

#### Scenario: Mission fields are readonly

- **THEN** id, name, status, `scenarioIds` are readonly

#### Scenario: Contract fields are readonly

- **THEN** all contract fields including `paymentTerms` are readonly

#### Scenario: Updates require new objects

- **THEN** an update produces a new mission object

### Requirement: Timestamp Tracking

The system SHALL keep mission `createdAt` and `updatedAt` as ISO 8601 strings.

#### Scenario: Mission has creation timestamp

- **THEN** `createdAt` is ISO 8601

#### Scenario: Mission has update timestamp

- **THEN** `updatedAt` is ISO 8601 and reflects the update

#### Scenario: Timestamps are ISO 8601 format

- **THEN** both parse as ISO 8601

### Requirement: Combat Team Assignment

The system SHALL assign forces to combat teams (`forceId`, `role` from the 7 `CombatRole` values, `battleChance` = the role's base percentage). Each team on a contract SHALL check independently each week: a d100 roll ≤ `battleChance` generates a scenario.

#### Scenario: Assign force to combat role

- **THEN** the team has `forceId`, one of the 7 roles, and that role's base chance

#### Scenario: Multiple combat teams per contract

- **THEN** each force has its own role and checks for battle weekly on its own

#### Scenario: Combat team battle chance

- **THEN** Patrol (60%) generates a scenario on d100 ≤ 60 and none on > 60

### Requirement: Mission readiness projection

Mission launch SHALL use an explicit readiness projection that includes mission constraints, eligible units, ineligible units, pilot readiness, selected roster, unresolved blockers, launch consequences, parsed unit source, and canonical catalog readiness. The shared source/reference guard SHALL run before encounter diagnostics, lookup, reuse, routing, or mutation.

#### Scenario: Launch gate blocks invalid roster

- **WHEN** the selected roster violates mission constraints, unit readiness, source identity, or exact-reference rules
- **THEN** mission launch SHALL be blocked and SHALL show each blocking reason before encounter materialization can run
- **AND** no encounter lookup, persisted `scenarioIds` reuse result, route call, or state mutation SHALL occur

#### Scenario: Encounter receives selected roster

- **WHEN** the player confirms a roster whose canonical sources resolve exactly in a ready catalog
- **THEN** encounter materialization SHALL receive the selected campaign roster units and SHALL NOT silently replace missing or invalid campaign units with stock fallback units

### Requirement: Mission Launch Affordance

The campaign missions page SHALL expose a launch action on every mission card whose status permits launch (ACTIVE), navigating to that mission's launch page (`/gameplay/campaigns/<campaignId>/missions/<missionId>/launch`). The launch page MUST NOT be reachable only by direct URL entry.

#### Scenario: Active mission card offers launch

- **GIVEN** a campaign with an ACTIVE mission (an accepted contract offer)
- **WHEN** the user views the campaign Missions page
- **THEN** the mission card SHALL render a launch action (button or link) for that mission
- **AND** activating it SHALL navigate to the mission launch page for that mission

#### Scenario: Non-launchable mission hides launch action

- **GIVEN** a campaign with a COMPLETED mission
- **WHEN** the user views the campaign Missions page
- **THEN** the mission card SHALL NOT render a launch action

### Requirement: Contract Offer Economic Viability

Generated offers SHALL have a positive `basePayment` derived from contract type and duration, and displayed salvage rights SHALL match `salvagePercent` ("None" only when 0).

#### Scenario: Generated offers pay non-zero base pay

- **THEN** every offer's `basePayment` > 0

#### Scenario: Salvage display matches salvage percentage

- **THEN** `salvagePercent` 43 displays a 43% share, not "None"

#### Scenario: Salvage None means zero percent

- **THEN** an offer displayed as "None" has `salvagePercent` 0

### Requirement: Roster unit source parsing is fail-closed

Persisted campaign roster units SHALL use the closed source values `canonical` or `custom`. Only an absent legacy source SHALL normalize to `canonical`; every present unknown value SHALL remain invalid, non-launchable, and unchanged in persistence.

#### Scenario: Absent legacy source resolves canonical

- **WHEN** a legacy roster unit has a valid canonical `unitRef` and no persisted source field
- **THEN** source parsing SHALL return the legacy canonical resolution
- **AND** readiness MAY resolve the exact canonical reference

#### Scenario: Explicit source remains authoritative

- **WHEN** a roster unit persists `canonical` or `custom`
- **THEN** parsing SHALL preserve that exact source
- **AND** the system MUST NOT infer a different source from its `unitRef`

#### Scenario: Unknown source cannot downgrade

- **WHEN** a roster unit has a present unknown, malformed, forged, or stale source value
- **THEN** it SHALL remain invalid and non-launchable
- **AND** validation MUST NOT rewrite, omit, or normalize it to `canonical`

### Requirement: Combat catalog readiness is explicit

Campaign launch SHALL consume a runtime-only catalog snapshot in state loading, ready, or unavailable. Browser loading SHALL validate the canonical /api/units response and may extend a ready snapshot with exact server-approved references from /api/units/custom/combat-catalog. Node fast-forward loading SHALL continue to use NodeCanonicalUnitService without custom admission. Catalog failure MUST NOT become an empty successful response.

#### Scenario: Ready catalog resolves an exact reference

- **WHEN** a canonical roster unit's exact unitRef exists in a ready canonical catalog
- **THEN** readiness SHALL mark that source reference launch-eligible
- **WHEN** a custom roster unit's exact custom-* reference exists in the ready snapshot's customCombatRefs
- **THEN** readiness SHALL admit that selected custom source under the custom-unit-combat requirements

#### Scenario: Catalog failure preserves supported boundaries

- **WHEN** the canonical catalog is loading, malformed, failed, or unavailable
- **THEN** readiness SHALL preserve the roster and expose its condition-specific blocker before materialization
- **WHEN** only the optional custom catalog fails or is malformed
- **THEN** valid canonical readiness SHALL remain usable
- **AND** custom references SHALL remain blocked without inferred eligibility

### Requirement: Campaign launch requires an authoritative source

Production mission-launch, campaign dashboard, and headless fast-forward entry points SHALL supply an explicit runtime catalog snapshot and SHALL share the admission guard. Co-op launch receives that snapshot through the mission launch page. `buildMissionReadinessProjection` uses the same lower-level admission function and SHALL NOT by itself prove a production snapshot handoff. With a ready snapshot, the guard SHALL admit selected canonical references only through exact canonical membership and selected custom references only through exact customCombatRefs membership. It SHALL preserve campaign, roster-instance, source-reference, and revision identity before caller-specific lookup, routing, or mutation.

The public materializer `catalog` parameter remains optional. Direct callers that omit a catalog MAY admit a canonical source when a nonempty `unitRef` is present; custom sources SHALL still require a ready snapshot with exact customCombatRefs membership. Optional direct, test, or helper callers SHALL NOT be taken as proof that a production snapshot was supplied. Fast-forward supplies a canonical-only snapshot and therefore continues to reject custom selections.

#### Scenario: Supported custom selection launches

- **GIVEN** a server-saved biped BattleMech accepted by the strict construction projection
- **WHEN** its explicit custom source and exact reference are selected from a ready authoritative browser catalog
- **THEN** the shared guard SHALL admit that exact custom reference through customCombatRefs membership and SHALL preserve the separate roster-instance identity
- **AND** construction resolution and GameCreated snapshot retention remain as specified in custom-unit-combat and SHALL NOT be inferred from catalog membership alone

#### Scenario: Mixed-roster selection preserves each identity

- **WHEN** a mixed roster selects eligible canonical and supported custom entries
- **THEN** each selected entry SHALL be admitted through its matching source catalog
- **AND** unselected entries SHALL remain unchanged
- **AND** no custom entry SHALL be replaced with a stock unit

#### Scenario: Invalid or unavailable custom selection has no side effects

- **WHEN** a selected custom reference is local-only, unsupported, malformed, deleted, or absent from customCombatRefs
- **THEN** the shared guard SHALL return a stable per-unit custom-source blocker
- **AND** encounter lookup, reuse, creation, routing, session launch, and mutation SHALL NOT begin

#### Scenario: Source and reference must agree

- **WHEN** a source is invalid or a custom reference is forged under a canonical source
- **THEN** launch SHALL reject before materialization without normalizing source or inferring a replacement

#### Scenario: Co-op launch revalidates authority

- **WHEN** co-op launch receives a missing, foreign, stale, or revision-mismatched campaign snapshot
- **THEN** launch SHALL reject before composition or launchCampaignEncounter
- **AND** the client MUST NOT synthesize source identity, force membership, or a stock fallback

#### Scenario: Canonical-only fast-forward

- **WHEN** fast-forward receives a selected custom source without a custom-capable catalog snapshot
- **THEN** it SHALL reject that selection through the shared guard
- **AND** canonical exact-reference behavior SHALL remain unchanged

### Requirement: Contract Enemy Morale Check Rules

The system SHALL implement the contract (enemy) morale check as pure functions porting MekHQ `e7adc2c` `MHQMorale`: level table, reliability modifier, recent-performance modifier, and modified-roll comparison. The level is the ENEMY's morale (higher = stronger enemy). The functions SHALL take roll, date, scenarios, reliability inputs, and campaign modifiers as arguments and SHALL NOT read a clock, random source, or store.

#### Scenario: A low roll rallies the enemy and a high roll wavers it

- **THEN** modified roll ≤ 6 raises one level (Overwhelming stays), 7 holds, ≥ 8 lowers one level (Routed stays; Critical falls to Routed)

#### Scenario: The modified roll adds reliability and recent performance

- **THEN** modified roll = 2d6 + reliability + performance
- **AND** performance counts only scenarios dated on or after one calendar month before the check (day clamped to that month's length); undated scenarios are ignored

#### Scenario: Victories are counted against defeats

- **THEN** decisive victory = 2 victories; decisive defeat or refused engagement = 2 defeats; Pyrrhic victory = one of each; fleet-in-being = 1 defeat
- **AND** the larger side gives its decisive modifier if at least twice the other, otherwise its plain modifier; a tie gives 0
- **AND** defaults are decisive victory +2, victory +1, defeat −2, decisive defeat −3

#### Scenario: Reliability follows the enemy's skill and faction

- **THEN** Green or worse +1, Elite or better −1
- **AND** a Clan enemy counts one skill level higher (capped at Legendary) then takes a further −1
- **AND** rebel, minor-power, mercenary, or pirate enemies take +1 instead of the Clan penalty

#### Scenario: The rules do not start a morale check

- **THEN** these functions alone change no contract during the day pipeline; scheduling is a separate requirement

### Requirement: Monthly Contract Enemy Morale Check

On the 1st of each month, when the AtB scenarios option is on, the system SHALL run the enemy-morale check for every ACTIVE contract (including those without an AtB type) and SHALL write `moraleLevel` only when it changes. This ports MekHQ e7adc2c (CampaignNewDayManager.java:1264-1271, gated by StratCon at :475-477; the AtB scenarios option is MekStation's analogue). The roll SHALL be 2d6 from the campaign's seeded stream, one stream per contract, never unseeded. The check SHALL run after the day's battle outcomes and the expiry pass and before scenario generation. Reaching ROUTED SHALL set only the level.

#### Scenario: The check runs only on the 1st

- **THEN** other days leave the contract unchanged; on the 1st the level changes exactly as the pinned rules give

#### Scenario: The level changes by the pinned table

- **THEN** ≤ 6 rises, 7 holds (no write), ≥ 8 falls

#### Scenario: This contract's battles in the previous month move the roll

- **THEN** a victory pushes toward wavering, a defeat toward rallying, a draw not at all; other contracts' battles and battles before the window do not count; a battle on the check day counts

#### Scenario: Only eligible contracts are checked

- **THEN** with the option off, or for PENDING, settled, or past-end contracts, no level changes

#### Scenario: Each contract has its own stream and a replay repeats

- **THEN** replaying a day from the same state gives each contract the same roll, independent of other contracts and their order

#### Scenario: ROUTED sets only the level

- **THEN** status, end date, payment terms, and campaign transactions are unchanged

#### Scenario: The new level is the one scenario generation sees that day

- **THEN** a contract that becomes ROUTED on the 1st generates no scenario that day; one that becomes OVERWHELMING generates what STALEMATE would for the same rolls
