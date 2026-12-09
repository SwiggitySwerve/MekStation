# mission-contracts Specification

## Purpose

Defines Mission Contracts requirements for Mission Entity, Contract Entity, Scenario Entity, and Payment Terms, preserving the source-of-truth scope introduced by archived change implement-comprehensive-campaign-system.
## Requirements
### Requirement: Mission Entity

The system SHALL represent missions with id, name, status, system location, and scenario references.

#### Scenario: Create mission with required fields

- **GIVEN** a user provides id, name, and systemId
- **WHEN** a mission is created
- **THEN** the mission has id, name, status PENDING, systemId, empty scenarioIds array, and type "mission"

#### Scenario: Mission has status transitions

- **GIVEN** a mission with status ACTIVE
- **WHEN** the mission is completed successfully
- **THEN** status changes to SUCCESS

#### Scenario: Mission contains scenarios

- **GIVEN** a mission with scenarioIds ["scenario-1", "scenario-2"]
- **WHEN** the mission is inspected
- **THEN** the mission references 2 scenarios

### Requirement: Contract Entity

The system SHALL extend IContract with AtB-specific fields including contract type, ops tempo, and parts availability modifier.

#### Scenario: Contract has AtB type

- **GIVEN** a new AtB contract
- **WHEN** the contract is created
- **THEN** atbContractType field contains one of 19 AtB types

#### Scenario: Legacy contracts remain compatible

- **GIVEN** an existing contract without atbContractType
- **WHEN** the contract is loaded
- **THEN** contract functions correctly with default values

### Requirement: Scenario Entity

The system SHALL represent individual battle scenarios with deployed forces and objectives.

#### Scenario: Create scenario with deployment

- **GIVEN** a user provides id, name, and missionId
- **WHEN** a scenario is created
- **THEN** the scenario has id, name, status PENDING, missionId, empty deployedForceIds array, and empty objectives array

#### Scenario: Deploy forces to scenario

- **GIVEN** a scenario with empty deployedForceIds
- **WHEN** forces ["force-1", "force-2"] are deployed
- **THEN** deployedForceIds contains ["force-1", "force-2"]

#### Scenario: Scenario has objectives

- **GIVEN** a scenario with objectives ["Destroy enemy lance", "Capture base"]
- **WHEN** the scenario is inspected
- **THEN** 2 objectives are present

### Requirement: Payment Terms

The system SHALL track contract payment terms including base payment, salvage rights, command rights, and transport compensation.

#### Scenario: Payment terms have base payment

- **GIVEN** payment terms with basePayment 5000000 C-bills
- **WHEN** the terms are inspected
- **THEN** basePayment is a Money object with 5000000 C-bills

#### Scenario: Payment terms have salvage percentage

- **GIVEN** payment terms with salvagePercent 50
- **WHEN** salvage is collected worth 100000 C-bills
- **THEN** player receives 50000 C-bills

#### Scenario: Payment terms have command rights

- **GIVEN** payment terms with commandRights "Independent"
- **WHEN** the terms are inspected
- **THEN** commandRights indicates player has tactical independence

### Requirement: Contract Market Generation

The system SHALL generate contracts using all 19 AtB types with type-specific properties.

#### Scenario: Market offers all 19 types

- **GIVEN** contract market generation
- **WHEN** contracts are generated
- **THEN** all 19 AtB types are available in the pool

#### Scenario: Contract has type-specific length

- **GIVEN** a PLANETARY_ASSAULT contract
- **WHEN** the contract is generated
- **THEN** length is calculated using variable length formula

### Requirement: Mission Store CRUD Operations

The system SHALL provide CRUD operations for mission and contract management.

#### Scenario: Add mission to store

- **GIVEN** a missions store exists
- **WHEN** addMission is called with a mission object
- **THEN** the mission is added and retrievable by ID

#### Scenario: Remove mission from store

- **GIVEN** a missions store with mission ID "mission-001"
- **WHEN** removeMission is called with "mission-001"
- **THEN** the mission is removed and no longer retrievable

#### Scenario: Update mission in store

- **GIVEN** a missions store with mission ID "mission-001"
- **WHEN** updateMission is called with updated status
- **THEN** the mission status is updated and persisted

### Requirement: Mission Query Operations

The system SHALL provide query operations to filter missions by status and type.

#### Scenario: Get active missions

- **GIVEN** a missions store with 3 ACTIVE and 2 SUCCESS missions
- **WHEN** getActiveMissions is called
- **THEN** 3 missions with ACTIVE status are returned

#### Scenario: Get active contracts

- **GIVEN** a missions store with 2 active contracts and 1 active mission
- **WHEN** getActiveContracts is called
- **THEN** 2 contracts are returned (missions with type "contract")

#### Scenario: Get completed missions

- **GIVEN** a missions store with missions in various statuses
- **WHEN** getCompletedMissions is called
- **THEN** only missions with SUCCESS, FAILED, or BREACH status are returned

### Requirement: Scenario Management

The system SHALL manage scenarios within missions including deployment and status updates.

#### Scenario: Add scenario to mission

- **GIVEN** a mission with empty scenarioIds
- **WHEN** addScenario is called with a scenario
- **THEN** the scenario ID is added to mission's scenarioIds array

#### Scenario: Update scenario status

- **GIVEN** a scenario with status PENDING
- **WHEN** updateScenarioStatus is called with VICTORY
- **THEN** scenario status changes to VICTORY

#### Scenario: Deploy forces to scenario

- **GIVEN** a scenario with empty deployedForceIds
- **WHEN** deployForces is called with ["force-1", "force-2"]
- **THEN** deployedForceIds is updated to ["force-1", "force-2"]

### Requirement: Mission Store Persistence

The system SHALL persist mission data to IndexedDB with key "mekstation:campaign:{id}:missions".

#### Scenario: Missions persist to IndexedDB

- **GIVEN** a missions store with 5 missions
- **WHEN** the store is saved
- **THEN** all missions are written to IndexedDB with the correct key

#### Scenario: Missions restore from IndexedDB

- **GIVEN** mission data exists in IndexedDB
- **WHEN** the missions store is loaded
- **THEN** all missions are restored with complete data including scenarios

#### Scenario: Contract payment terms persist

- **GIVEN** a contract with payment terms
- **WHEN** the contract is saved and restored
- **THEN** payment terms including Money objects are correctly serialized and deserialized

### Requirement: Type Guards

The system SHALL provide type guards to distinguish between missions and contracts.

#### Scenario: Identify contract

- **GIVEN** a contract object
- **WHEN** isContract type guard is called
- **THEN** true is returned

#### Scenario: Identify mission

- **GIVEN** a mission object (not contract)
- **WHEN** isContract type guard is called
- **THEN** false is returned

#### Scenario: Type narrowing works

- **GIVEN** a mission or contract union type
- **WHEN** isContract is used in conditional
- **THEN** TypeScript narrows type to IContract in true branch

### Requirement: Immutable Mission Fields

The system SHALL use readonly fields on mission interfaces to prevent accidental mutations.

#### Scenario: Mission fields are readonly

- **GIVEN** an IMission interface
- **WHEN** the interface is inspected
- **THEN** all fields (id, name, status, scenarioIds) are marked readonly

#### Scenario: Contract fields are readonly

- **GIVEN** an IContract interface
- **WHEN** the interface is inspected
- **THEN** all fields including paymentTerms are marked readonly

#### Scenario: Updates require new objects

- **GIVEN** a mission object
- **WHEN** a field needs to be updated
- **THEN** a new mission object must be created with the updated field

### Requirement: Timestamp Tracking

The system SHALL track creation and update timestamps for missions in ISO 8601 format.

#### Scenario: Mission has creation timestamp

- **GIVEN** a mission is created
- **WHEN** the mission is inspected
- **THEN** createdAt field contains an ISO 8601 timestamp string

#### Scenario: Mission has update timestamp

- **GIVEN** a mission is updated
- **WHEN** the mission is inspected
- **THEN** updatedAt field contains an ISO 8601 timestamp string

#### Scenario: Timestamps are ISO 8601 format

- **GIVEN** a mission with timestamps
- **WHEN** the timestamps are parsed
- **THEN** they are valid ISO 8601 strings

### Requirement: Combat Team Assignment

The system SHALL support assigning forces to combat roles for scenario generation.

#### Scenario: Assign force to combat role

- **GIVEN** a force in an active campaign
- **WHEN** assigning the force to a combat team
- **THEN** the combat team has: forceId, role, battleChance
- **AND** role is one of the 7 CombatRole values
- **AND** battleChance is the base percentage for that role

#### Scenario: Multiple combat teams per contract

- **GIVEN** a contract with multiple assigned forces
- **WHEN** viewing combat teams
- **THEN** each force can have its own combat role
- **AND** each team independently checks for battles weekly

#### Scenario: Combat team battle chance

- **GIVEN** a combat team with role Patrol (60% base chance)
- **WHEN** checking for weekly battle
- **THEN** roll d100 and compare to 60
- **AND** roll ≤ 60 generates a scenario
- **AND** roll > 60 skips scenario generation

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

Generated contract market offers SHALL carry a positive base payment derived from contract type and duration, and the displayed salvage rights SHALL be self-consistent with the offer's salvage percentage.

#### Scenario: Generated offers pay non-zero base pay

- **GIVEN** a campaign with contract market offers generated
- **WHEN** the offers are inspected
- **THEN** every offer's basePayment SHALL be greater than 0 C-bills

#### Scenario: Salvage display matches salvage percentage

- **GIVEN** a generated offer with salvagePercent 43
- **WHEN** the offer's salvage rights are displayed
- **THEN** the display SHALL reflect the 43 percent salvage share and SHALL NOT read "None"

#### Scenario: Salvage None means zero percent

- **GIVEN** a generated offer displayed with salvage rights "None"
- **WHEN** the offer's payment terms are inspected
- **THEN** salvagePercent SHALL be 0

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

The system SHALL provide the contract (enemy) morale check as pure functions
that port MekHQ `e7adc2c` `MHQMorale`: the level table, the reliability
modifier, the recent-performance modifier and the modified-roll comparison.
The level is the ENEMY's morale on the contract, so a higher level is a
stronger enemy. The functions SHALL take the roll, the date, the scenarios,
the reliability inputs and the campaign modifiers as arguments and SHALL NOT
read a clock, a random source or any store.

#### Scenario: A low roll rallies the enemy and a high roll wavers it

- **GIVEN** a contract at any morale level
- **WHEN** the modified roll is 6 or lower
- **THEN** the level SHALL rise one step (Overwhelming stays Overwhelming)
- **AND WHEN** the modified roll is 8 or higher the level SHALL fall one step (Routed stays Routed, and Critical falls to Routed)
- **AND WHEN** the modified roll is 7 the level SHALL hold

#### Scenario: The modified roll adds reliability and recent performance

- **GIVEN** a 2d6 roll, a reliability modifier and a set of contract scenarios
- **WHEN** the check is evaluated
- **THEN** the modified roll SHALL be the roll plus the reliability modifier plus the performance modifier
- **AND** the performance modifier SHALL count only scenarios dated on or after one calendar month before the check date, with the day clamped to the length of that month
- **AND** a scenario with no date SHALL be ignored

#### Scenario: Victories are counted against defeats

- **GIVEN** the scenarios in the window
- **WHEN** the performance modifier is computed
- **THEN** a decisive victory SHALL count as two victories, a decisive defeat or a refused engagement as two defeats, a Pyrrhic victory as one of each, and fleet-in-being as one defeat
- **AND** the larger side SHALL give its decisive modifier when it has at least twice the other side and its plain modifier otherwise
- **AND** a tie SHALL give zero
- **AND** the default modifiers SHALL be decisive victory +2, victory +1, defeat -2, decisive defeat -3

#### Scenario: Reliability follows the enemy's skill and faction

- **GIVEN** an enemy skill level and faction traits
- **WHEN** reliability is computed
- **THEN** a Green or worse enemy SHALL give +1 and an Elite or better enemy -1
- **AND** a Clan enemy SHALL count one skill level higher (capped at Legendary) and then take a further -1
- **AND** a rebel, minor-power, mercenary or pirate enemy SHALL take +1 instead of the Clan penalty

#### Scenario: The rules do not start a morale check

- **GIVEN** this requirement alone
- **WHEN** the day pipeline runs
- **THEN** no contract's morale level SHALL change, because scheduling the monthly check is not part of this requirement

### Requirement: Monthly Contract Enemy Morale Check

The system SHALL, on the 1st of each month, run the enemy-morale check for every ACTIVE contract when the AtB scenarios option is on, and SHALL write the resulting level to the contract's `moraleLevel` only when it changed. This ports MekHQ e7adc2c: the check runs on the 1st for every active contract (CampaignNewDayManager.java:1264-1271), inside the AtB new-day processing that runs only when StratCon is enabled (CampaignNewDayManager.java:475-477); MekStation's analogue of that gate is the AtB scenarios option. The roll SHALL be 2d6 drawn from the campaign's seeded random stream, with a separate stream per contract, and SHALL NOT use an unseeded random source. The check SHALL run after the day's battle outcomes are applied and the contract expiry pass, and before scenario generation. Contracts without an AtB contract type SHALL be checked. Reaching ROUTED SHALL set only the level.

#### Scenario: The check runs only on the 1st

- **GIVEN** an ACTIVE contract and the AtB scenarios option on
- **WHEN** the day pipeline processes any day that is not the 1st
- **THEN** the contract SHALL be unchanged
- **AND WHEN** it processes the 1st the level SHALL change exactly as the pinned rules give for that day's roll

#### Scenario: The level changes by the pinned table

- **GIVEN** a roll of 6 or less, 7, or 8 or more after modifiers
- **WHEN** the check is evaluated
- **THEN** the level SHALL rise one step, hold, or fall one step, with no field written when it holds

#### Scenario: This contract's battles in the previous month move the roll

- **GIVEN** battles applied to the contract in the previous calendar month
- **WHEN** the check is evaluated
- **THEN** a victory SHALL push the roll toward the enemy wavering and a defeat toward rallying, a draw SHALL not move it, and another contract's battle SHALL not count
- **AND** a battle applied before the window SHALL not count, and one applied on the day of the check SHALL count

#### Scenario: Only eligible contracts are checked

- **GIVEN** a campaign with the AtB scenarios option off, or a contract that is PENDING, settled or past its end date
- **WHEN** the 1st is processed
- **THEN** no level SHALL change

#### Scenario: Each contract has its own stream and a replay repeats

- **GIVEN** two ACTIVE contracts and a saved state
- **WHEN** the same day is processed twice from that state
- **THEN** each contract SHALL get the same roll both times, independent of the other contract and of contract order

#### Scenario: ROUTED sets only the level

- **GIVEN** a contract that wavers to ROUTED
- **WHEN** the check completes
- **THEN** its status, end date, payment terms and the campaign's transactions SHALL be unchanged

#### Scenario: The new level is the one scenario generation sees that day

- **GIVEN** a contract that becomes ROUTED on the 1st
- **WHEN** scenario generation runs the same day
- **THEN** it SHALL generate no scenario for that contract
- **AND** a contract that becomes OVERWHELMING SHALL generate the same scenario as one at STALEMATE would for the same rolls
