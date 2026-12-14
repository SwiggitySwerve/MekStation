# personnel-management Specification

## Purpose

Defines personnel rules: person entity, status, roles, injuries, skills and attributes, XP, assignment, ranks, departures, the pilot store, and the identity/employment substrate split.

## Requirements

### Requirement: Person Entity

The system SHALL track personnel with rank index and time-in-rank.

#### Scenario: Person has numeric rank index

- **THEN** `rankIndex` is numeric 0-50 and maps to a rank in the faction's rank system

#### Scenario: Person tracks time-in-rank

- **GIVEN** a person promoted on 3025-06-01
- **THEN** time-in-rank on 3025-12-01 is 6 months

### Requirement: Personnel Status Management

The system SHALL track 37 status values grouped into Active/Employed (6), Absent (3), Departed (9), Dead (14 causes), and Other (1), with rules for salary eligibility, absence, and death.

#### Scenario: Active personnel are available for duty

- **THEN** `isActive` is true for ACTIVE

#### Scenario: Absent statuses are tracked

- **THEN** `isAbsent` is true for ON_LEAVE

#### Scenario: Salary eligibility is determined by status

- **THEN** `isSalaryEligible` is true for ACTIVE

#### Scenario: Death statuses are identified

- **THEN** `isDead` is true for KIA

### Requirement: Personnel Roles

The system SHALL support 45 roles in 3 categories — Combat (14), Support (11), Civilian (~20) — with category helpers and a base salary per role.

#### Scenario: Person has primary role

- **THEN** a person created with `primaryRole` PILOT keeps PILOT

#### Scenario: Combat roles are identified

- **THEN** `isCombatRole` is true for PILOT

#### Scenario: Role has base salary

- **THEN** `getBaseSalary` returns the PILOT base salary

### Requirement: Injury Tracking

The system SHALL track injuries with type, location, severity (1-5), `daysToHeal`, permanent flag, `skillModifier`, `attributeModifier`, and prosthetic status.

#### Scenario: Injury has all required fields

- **THEN** every injury carries all fields above

#### Scenario: Permanent injury has flag set

- **THEN** a permanent injury has `permanent` true and does not heal naturally

#### Scenario: Prosthetic injury has flag set

- **THEN** an injury with a prosthetic has `hasProsthetic` true, `skillModifier` 0, `attributeModifier` -1

#### Scenario: Multiple injuries compound difficulty

- **GIVEN** 4 injuries and `tougherHealing` enabled
- **THEN** the medical-check TN penalty is max(0, injuries − 2) = +2

### Requirement: Skills and Attributes

The system SHALL track 7 core attributes (STR, BOD, REF, DEX, INT, WIL, CHA) plus Edge, and a catalog of 40+ skill types in six categories: combat (11), technical (6), medical (3), administrative (5), physical (6), knowledge (9). Each skill type SHALL have id, name, description, targetNumber, costs[10], and linkedAttribute; the linked attribute modifies checks and improvement costs. The technical category SHALL include a Tech skill used for maintenance checks.

#### Scenario: Person has default attributes

- **THEN** `createDefaultAttributes` sets all 7 attributes to 5 and Edge to 0

#### Scenario: Attributes affect skill modifiers

- **GIVEN** REF 7 (modifier +2)
- **THEN** a piloting check applies +2 and the linked attribute (DEX for piloting) affects XP costs

#### Scenario: Skills track level and XP progress

- **WHEN** XP is spent on a skill
- **THEN** `xpProgress` increments, level rises at threshold, and cost comes from the catalog's cost array

#### Scenario: Skill catalog provides 40+ skill types

- **THEN** the catalog holds 40+ definitions in the categories and counts above

#### Scenario: Unskilled personnel use penalty target number

- **THEN** a check without the skill uses a penalty TN (typically 12+)

#### Scenario: Tech skill for maintenance

- **THEN** maintenance TN uses the Tech skill; higher Tech makes maintenance easier

#### Scenario: Assign Tech skill to technician

- **THEN** default skills for role TECH include Tech at an appropriate starting value

#### Scenario: Tech skill progression

- **THEN** Tech improves with XP under the standard progression rules

### Requirement: Experience and Progression

The system SHALL track current XP, total earned, and spent; the pool SHALL never go negative.

#### Scenario: Person earns XP from mission

- **GIVEN** xp 100, totalXpEarned 500
- **WHEN** a mission earns 50 XP
- **THEN** xp 150, totalXpEarned 550

#### Scenario: Person spends XP on skills

- **GIVEN** xp 100, xpSpent 400
- **WHEN** 50 XP is spent
- **THEN** xp 50, xpSpent 450

#### Scenario: XP pool cannot go negative

- **GIVEN** xp 30
- **THEN** spending 50 is rejected and xp stays 30

### Requirement: Unit Assignment

The system SHALL track assignment to a unit (`unitId`), a doctor (`doctorId`, for wounded personnel), and tech responsibilities (`techUnitIds`, multiple units).

#### Scenario: Person assigned to unit

- **THEN** setting `unitId` "unit-001" assigns the person to that unit

#### Scenario: Wounded person assigned to doctor

- **THEN** a WOUNDED person with `doctorId` set is under that doctor's care

#### Scenario: Tech assigned to multiple units

- **THEN** a TECH with three `techUnitIds` maintains 3 units

### Requirement: Immutable Roster Entry Fields

The system SHALL make every field of `ICampaignRosterEntry` and its joined `IPilot` readonly (the legacy `IPerson` was deleted by `wire-iperson-hard-cutover` PR5).

#### Scenario: Roster entry fields are readonly

- **THEN** all fields (pilotId, pilotName, status, wounds, recoveryTime, xp, campaignXpEarned, campaignKills, campaignMissions, primaryRole, rankIndex, hireDate, injuries, traits, ...) are readonly

#### Scenario: Nested objects are readonly

- **THEN** `injuries` is `readonly IInjury[]`

#### Scenario: Updates require new objects

- **THEN** updates create a new entry; store-resident entries change only through `useCampaignRosterStore.applyPilotPatches`

### Requirement: Person Helper Functions

The system SHALL provide helpers for common person queries.

#### Scenario: Check if person is active

- **THEN** `isActive` is true for ACTIVE

#### Scenario: Check if person is wounded

- **THEN** `isActive` is false for WOUNDED

#### Scenario: Create default attributes

- **THEN** `createDefaultAttributes` returns all 7 attributes at 5 and Edge 0

### Requirement: Timestamp Tracking

The system SHALL keep `createdAt` and `updatedAt` as ISO 8601 strings, with `updatedAt` reflecting the latest update.

#### Scenario: Person has creation timestamp

- **THEN** `createdAt` is ISO 8601

#### Scenario: Person has update timestamp

- **THEN** `updatedAt` reflects the update time

#### Scenario: Timestamps are ISO 8601 format

- **THEN** timestamps parse as ISO 8601 (e.g. "2026-01-26T10:00:00.000Z")

### Requirement: Personnel Status Transitions

The system SHALL move ACTIVE personnel who fail a turnover check to RETIRED (voluntary) or DESERTED (negative departure), recording the departure date and reason.

#### Scenario: Personnel retires voluntarily

- **THEN** a voluntary failure sets RETIRED with reason "Voluntary Retirement"

#### Scenario: Personnel deserts

- **THEN** a bad failure (roll < TN − 4) sets DESERTED with reason "Desertion"

### Requirement: Departure Tracking

The system SHALL record departure date (current campaign date), reason, and payout (as a financial transaction) and mark the record departed.

#### Scenario: Record departure details

- **THEN** processing a departure records date, reason, payout transaction, and departed state

#### Scenario: Query departed personnel

- **THEN** querying RETIRED or DESERTED returns those people with date, reason, and payout

### Requirement: XP Award Tracking

The system SHALL track XP awards from 8 sources with configurable amounts.

#### Scenario: Scenario XP awarded

- **THEN** each scenario participant receives `scenarioXP` (default 1)

#### Scenario: Kill XP requires threshold

- **GIVEN** 3 kills, `killsForXP` 2
- **THEN** award is floor(3/2) = 1 × `killXPAward`

#### Scenario: Mission XP varies by outcome

- **THEN** outstanding awards `missionOutstandingXP` (5), success `missionSuccessXP` (3), fail `missionFailXP` (1)

### Requirement: Trait-Modified Skill Costs

Skill improvement SHALL use the [personnel progression trait rule](../personnel-progression/spec.md#requirement-trait-multiplier-system).

#### Scenario: Slow Learner increases cost

- **THEN** Slow Learner multiplies cost by 1.2

#### Scenario: Tech traits apply to tech skills only

- **THEN** Gremlins multiplies tech-skill cost by 1.1 and leaves other skills unchanged

#### Scenario: Trait adjustments add before rounding

- **THEN** Slow Learner and Gremlins together raise a 20 XP tech skill cost to 26 XP

### Requirement: Aging Attribute Decay

The system SHALL apply cumulative attribute modifiers at 10 aging milestones, only when a milestone is crossed and only when `useAgingEffects` is true.

#### Scenario: Age 65 applies milestone modifiers

- **WHEN** a person turns 65 (milestone "61-70")
- **THEN** STR, BOD, DEX each drop 1.0; Glass Jaw is applied unless Toughness; Slow Learner unless Fast Learner

#### Scenario: Modifiers only apply on milestone crossing

- **THEN** turning 66 (still "61-70") applies nothing new

#### Scenario: Aging can be disabled

- **THEN** with `useAgingEffects` false no modifiers apply

### Requirement: Faction Rank System

The system SHALL support faction rank systems with fields code, name, ranks[51] (indices 0-50, typically 15-20 populated), officerCut, and useROMDesignation. Each rank SHALL have index, names per profession, officer boolean, and payMultiplier.

#### Scenario: Rank system structure

- **THEN** every system has exactly 51 rank slots with the fields above

#### Scenario: Built-in rank systems

- **THEN** built-ins SHALL include Mercenary, SLDF, Clan, ComStar, Generic House

#### Scenario: Rank properties

- **THEN** each rank has index, names, officer, payMultiplier

### Requirement: Profession-Specific Rank Names

The system SHALL resolve rank names by profession: MekWarrior, Aerospace, Vehicle, Naval, Infantry, Tech, Medical, Administrator, Civilian.

#### Scenario: MekWarrior rank name

- **THEN** index 10 for MekWarrior is "Captain"

#### Scenario: Aerospace rank name

- **THEN** index 10 for Aerospace is "Flight Captain"

#### Scenario: Profession mapping

- **THEN** the profession list is the nine above

### Requirement: Officer Status Determination

The system SHALL treat ranks with index >= officerCut as officers and lower ranks as enlisted or warrant officers.

#### Scenario: Officer rank

- **THEN** with officerCut 30, index 35 is an officer

#### Scenario: Enlisted rank

- **THEN** with officerCut 30, index 15 is not

#### Scenario: Officer cut threshold

- **THEN** the threshold comparison is inclusive at officerCut

### Requirement: Promotion and Demotion

The system SHALL change rank index by ±1 within 0-50, update `lastRankChangeDate`, and log to service history; changes past the bounds SHALL be rejected.

#### Scenario: Promote personnel

- **THEN** promoting index 10 gives 11, dated and logged

#### Scenario: Demote personnel

- **THEN** demoting index 10 gives 9, dated and logged

#### Scenario: Promotion validation

- **THEN** promoting index 50 is rejected

#### Scenario: Demotion validation

- **THEN** demoting index 0 is rejected

### Requirement: Rank Pay Multiplier

The system SHALL multiply salary by the rank's pay multiplier.

#### Scenario: Pay multiplier application

- **THEN** base 5000 × 1.5 = 7500

#### Scenario: Officer pay premium

- **THEN** officer ranks (typically 1.5-3.0) raise salary on promotion to officer

### Requirement: Officer Effects on Turnover

The system SHALL give officers −1 and personnel promoted within the last 6 months −1 to turnover modifiers; both stack.

#### Scenario: Officer turnover modifier

- **THEN** officer status gives −1

#### Scenario: Recent promotion modifier

- **THEN** promotion within 6 months gives −1

#### Scenario: Combined officer effects

- **THEN** a recently promoted officer gets −2

### Requirement: Officer Shares Calculation

The system SHALL give officers base shares + (rankIndex − officerCut); enlisted get base shares only.

#### Scenario: Officer shares

- **THEN** officerCut 30, index 35 → base + 5

#### Scenario: Enlisted shares

- **THEN** index below officerCut → base only

### Requirement: Pilot Store CRUD Operations

The system SHALL provide a Zustand pilot store (`src/stores/usePilotStore.ts:usePilotStore`) backed by `/api/pilots`. Persisted mutations SHALL reload pilots afterward.

#### Scenario: Load pilots from API

- **THEN** `loadPilots` fetches `/api/pilots`, fills `pilots`, and sets `isLoading` during the fetch

#### Scenario: Create pilot via store

- **THEN** `createPilot` POSTs with mode='full' and selects the new pilot

#### Scenario: Create pilot from template

- **THEN** `createFromTemplate` POSTs with mode='template', using template skills (Green 5/6, Regular 4/5, Veteran 3/4, Elite 2/3) and starting XP

#### Scenario: Create random pilot

- **THEN** `createRandom` POSTs with mode='random' for randomized skills and abilities

#### Scenario: Create statblock pilot (not persisted)

- **THEN** `createStatblock` builds an in-memory `PilotType.Statblock` pilot with id `statblock-{timestamp}-{random}` and never persists it

#### Scenario: Update pilot via store

- **THEN** `updatePilot` PUTs `/api/pilots/{id}`

#### Scenario: Delete pilot via store

- **THEN** `deletePilot` DELETEs `/api/pilots/{id}` and clears `selectedPilotId` if it matched

#### Scenario: Improve gunnery skill

- **THEN** `improveGunnery` POSTs `/api/pilots/{id}/improve-gunnery`, lowers gunnery by 1, and deducts `GUNNERY_IMPROVEMENT_COSTS`

#### Scenario: Improve piloting skill

- **THEN** `improvePiloting` POSTs `/api/pilots/{id}/improve-piloting`, lowers piloting by 1, and deducts `PILOTING_IMPROVEMENT_COSTS`

#### Scenario: Apply wound to pilot

- **THEN** `applyWound` adds a wound; wounds >= 3 sets INJURED

#### Scenario: Pilot death from wounds

- **THEN** wounds >= 6 sets KIA

#### Scenario: Heal pilot wounds

- **THEN** `healWounds` sets wounds 0 and status ACTIVE

#### Scenario: Cannot heal KIA pilot

- **THEN** healing a KIA pilot sets error "Cannot heal a KIA pilot" and changes nothing

#### Scenario: Purchase ability

- **THEN** `purchaseAbility` POSTs `/api/pilots/{id}/purchase-ability`, adds the ability, and deducts XP

### Requirement: Pilot Store Filtering and Selection

The system SHALL filter pilots by active status and by case-insensitive search over name, callsign, and affiliation, and SHALL support selection (`useFilteredPilots`, `usePilotById`, `selectPilot`).

#### Scenario: Filter by active status

- **THEN** `showActiveOnly` returns only ACTIVE pilots

#### Scenario: Filter by search query

- **THEN** "ali" matches "Alice"

#### Scenario: Search by callsign

- **THEN** "ace" matches callsign "Ace"

#### Scenario: Search by affiliation

- **THEN** "lyran" matches "Lyran Commonwealth"

#### Scenario: Select pilot

- **THEN** `selectPilot` sets `selectedPilotId` and `getSelectedPilot` returns that pilot

#### Scenario: Get pilot by ID

- **THEN** `usePilotById` returns the pilot

### Requirement: Pilot Skill Constants

The system SHALL bound skills to `MIN_SKILL_VALUE` 1 (best) through `MAX_SKILL_VALUE` 8 (worst), default gunnery 4 / piloting 5 (`DEFAULT_PILOT_SKILLS`), and validate with `isValidSkillValue`.

#### Scenario: Skill value bounds

- **THEN** bounds are 1-8

#### Scenario: Default pilot skills

- **THEN** defaults are gunnery 4, piloting 5

#### Scenario: Skill value validation

- **THEN** 5 is valid

#### Scenario: Invalid skill value (too low)

- **THEN** 0 is invalid

#### Scenario: Invalid skill value (too high)

- **THEN** 9 is invalid

#### Scenario: Skill value clamped to range

- **THEN** gunnery 3 with 2 wounds is effective 5, clamped at 8

### Requirement: Pilot XP Costs

The system SHALL price skill improvement (cost to move one step better from the current value) as: gunnery 8→7 50, 7→6 75, 6→5 100, 5→4 100, 4→3 200, 3→2 400, 2→1 800; piloting 8→7 40, 7→6 60, 6→5 75, 5→4 75, 4→3 150, 3→2 300, 2→1 600. At 1 the cost SHALL be null.

#### Scenario: Gunnery improvement costs

- **THEN** `getGunneryImprovementCost(4)` is 200

#### Scenario: Piloting improvement costs

- **THEN** `getPilotingImprovementCost(5)` is 75

#### Scenario: Cannot improve skill at minimum

- **THEN** `getGunneryImprovementCost(1)` is null

#### Scenario: XP cost progression (gunnery)

- **THEN** gunnery costs match the table above

#### Scenario: XP cost progression (piloting)

- **THEN** piloting costs match the table above

### Requirement: Pilot Templates

The system SHALL provide `PILOT_TEMPLATES` (level, name, skills, startingXp, description): Green 5/6, 0 XP; Regular 4/5, 0 XP; Veteran 3/4, 50 XP; Elite 2/3, 100 XP.

#### Scenario: Green pilot template

- **THEN** Green is gunnery 5, piloting 6, startingXp 0

#### Scenario: Regular pilot template

- **THEN** Regular is 4/5, startingXp 0

#### Scenario: Veteran pilot template

- **THEN** Veteran is 3/4, startingXp 50

#### Scenario: Elite pilot template

- **THEN** Elite is 2/3, startingXp 100

#### Scenario: Template description

- **THEN** each template has level, name, skills, startingXp, description

### Requirement: Pilot Skill Rating Helpers

The system SHALL provide `getSkillLabel`, `getPilotRating` ("gunnery/piloting"), and `getEffectiveSkill` (skill + 1 per wound, clamped to 8).

#### Scenario: Skill label for elite pilot

- **THEN** 2 is "Elite"

#### Scenario: Skill label for regular pilot

- **THEN** 4 is "Regular"

#### Scenario: Pilot rating display

- **THEN** gunnery 3, piloting 4 is "3/4"

#### Scenario: Effective skill with wounds

- **THEN** gunnery 3 with 2 wounds is 5

#### Scenario: Effective skill clamped at maximum

- **THEN** gunnery 7 with 3 wounds is 8

### Requirement: Pilot Wounds Constants

The system SHALL set `MAX_WOUNDS` 6 and `WOUND_SKILL_PENALTY` 1 per wound; valid wounds are 0-6.

#### Scenario: Maximum wounds before death

- **THEN** `MAX_WOUNDS` is 6

#### Scenario: Wound skill penalty

- **THEN** the penalty is 1 per wound

#### Scenario: Wounds validation

- **THEN** 3 is valid

#### Scenario: Invalid wounds value

- **THEN** 7 is invalid

### Requirement: Personnel Substrate Architecture (Identity vs Employment Split)

The system SHALL store identity (combat skills, career XP, abilities, traits, biography) on vault `IPilot` records that persist across campaigns, and employment (contract terms, current state, assignment, campaign statistics, status) on one per-campaign roster entry type that references identity by `pilotId`. This replaces the legacy `IPerson` / `usePersonnelStore` substrate.

#### Scenario: Identity is owned by the vault

- **GIVEN** a PC `pilot-vault-1` hired into Campaigns A and B
- **THEN** exactly one vault record exists; skills, career XP, abilities, and traits are read only from it; vault changes in A are visible in B; no roster entry shadows those fields

#### Scenario: Employment is owned by the per-campaign roster entry

- **THEN** day-advance salary reads the roster entry; hire dates are per campaign; wounds, recovery time, campaign kills, campaign missions, and prisoner status are roster-scoped and never written to the vault

#### Scenario: PCs persist across campaigns; NPCs are campaign-scoped

- **THEN** a generated NPC carries a frozen inline statblock, has no vault row, and appears in no other campaign
- **AND** a hired PC references the vault `IPilot` by id and MAY appear in several campaigns

#### Scenario: Layer 4 (`ICampaignPilotInstance`) is retired

- **THEN** per-campaign pilot records use the roster entry; `ICampaignPilotInstance`, `CampaignInstanceService`, and `/api/campaign-instances/*` SHALL not exist

#### Scenario: Architecture decision is documented in source

- **THEN** the single answer is vault `IPilot` for identity and roster entry for employment, with no three or more parallel personnel layers; the decision record is `openspec/council-decisions/2026-05-01-personnel-architecture-path.md`

### Requirement: Campaign Roster Employment Record Contract

The system SHALL define one per-campaign roster entry type holding the employment relationship between a vault `IPilot` (or inline NPC statblock) and a campaign.

#### Scenario: Identity reference (PC vs NPC discriminator)

- **THEN** an entry holds exactly one of `vaultPilotId: string` (PC) or `statblockData: IPilotStatblock` (NPC), as a discriminated union — never both, never neither

#### Scenario: Employment fields (campaign-scoped contract terms)

- **THEN** fields are `hireDate: Date`, `salary: Money | null` (null = vault/role default), `lifestyle: LifestyleTier | null`, `contractTerms: IContractTerms | null` (null = at-will)

#### Scenario: Current campaign state fields

- **THEN** fields are `wounds` (0-6 for MechWarriors), `recoveryTime` (mission cycles to Active), `fatigue` (0+), `status: CampaignPilotStatus` (Active / Wounded / MIA / Captured / KIA / Departed), `prisonerStatus: PrisonerStatus | null`

#### Scenario: Campaign-scoped statistics

- **THEN** fields are `campaignXpEarned`, `campaignKills`, `campaignMissions`, never written directly to vault `IPilot.career`

#### Scenario: Assignment and training fields

- **THEN** fields are `assignedUnitId: string | null` (mirrors `IAssignment.unitId`) and `trainingInProgress: IVocationalTraining | null`

#### Scenario: Identity fields are NOT duplicated on the roster entry

- **THEN** the entry has no skills, abilities, traits, total career XP, total missions, or biography; identity comes from a vault join (PC) or `statblockData` (NPC)

#### Scenario: Roster entry persistence

- **THEN** all roster fields round-trip through save/load; PC entries re-join the vault on load, and a `vaultPilotId` for a deleted vault pilot shows a "pilot not in vault" state instead of crashing; NPC entries load `statblockData` directly

## Data Model Requirements

Sources: `src/stores/usePilotStore.types.ts`, `src/types/pilot/PilotInterfaces.ts`, `src/constants/PilotConstants.ts`.

- `PilotStoreState`: pilots, selectedPilotId, isLoading, error, showActiveOnly, searchQuery.
- `ListPilotsResponse`: pilots, count.
- `IPilot` (extends `IEntity`, `IPilotIdentity`): type, status, skills, wounds (0-6, 6 = death), career? (persistent only), abilities, awards?, stats?, createdAt, updatedAt.
- `IPilotIdentity`: name, callsign?, affiliation?, portrait?, background?.
- `IPilotStatblock`: name, gunnery, piloting, abilityIds?.
- `ICreatePilotOptions`: identity, type, skills, abilityIds?, startingXp?, rank?.
- `PilotStatus`: active, injured, mia, kia, retired.
- `PilotType`: persistent (stored with career), statblock (inline, not stored).
- `PilotExperienceLevel`: green, regular, veteran, elite.

## Non-Goals

Abilities, awards, AI behaviour, portraits, biography editing, salary formulas, hiring market, training, morale, and relationships are owned by other specs.
