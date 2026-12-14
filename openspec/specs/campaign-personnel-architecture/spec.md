# Campaign Personnel Architecture Specification

## Purpose

Defines how campaign personnel data is split across three stores — vault (`usePilotStore`: identity, vault skills, lifetime career, awards, SPAs; one pilot may serve many campaigns), roster (`useCampaignRosterStore`: per-campaign employment joined by `pilotId` — wounds, recovery, salary override, hire date, departure reason, campaign XP, kills, missions), and force assignment (mirrored on `ICampaignRosterEntry.assignedUnitId`) — and the helper contracts that read them. The legacy `IPerson` type, `ICampaign.personnel`, and the bridge functions are deleted.

Out of scope: an `IPersonnelView` combined type (refused, since it would re-merge roles); reconciling `PersonnelStatus` (37 values) with roster-only `CampaignPilotStatus`; memoising derived views; aspirational `IAttributes` on roster entries; pilot consciousness (see `campaign-unit-combat-state` deferred extensions). Saves predating the split are rebuilt from defaults; no persist migration exists.

## Requirements

### Requirement: Personnel are stored across three orthogonal stores

The system SHALL keep personnel data in vault, roster, and force-assignment stores with no overlapping ownership; no store SHALL copy another's canonical fields.

#### Scenario: Pilot identity lives in vault

- **THEN** a new pilot's id, name, base skills, career stats, and abilities go to `usePilotStore` and none appear on `ICampaignRosterEntry`

#### Scenario: Campaign employment lives on roster

- **THEN** hiring creates an `ICampaignRosterEntry` referencing the vault `pilotId` with only campaign-scoped fields (wounds, recoveryTime, salary, hireDate, campaign XP/kills/missions)

#### Scenario: Force assignment is a slot mirror

- **THEN** assignment sets `assignedUnitId`; the canonical slot record lives in the force store

### Requirement: ICampaignRosterEntry carries the campaign-scoped fields production needs

`ICampaignRosterEntry` SHALL carry the per-campaign fields production helpers branch on, and helpers SHALL read them directly rather than synthesizing an `IPerson` or defaults (synthesis previously broke salary role categories, doctor selection, promotion gating, and trait persistence).

#### Scenario: Required campaign-scoped fields

- **THEN** required fields include `primaryRole: CampaignPersonnelRole`, `rankIndex: number`, `pilotId`, `joinedAt`, `status`; deserialisation defaults legacy entries to `primaryRole` PILOT and `rankIndex` 0

#### Scenario: Optional campaign-scoped fields

- **THEN** optional fields include `traits?: IPersonTraits`, `lastPromotionDate?: Date`, `isFounder?`, `isCommander?`, `salary?`, `departureReason?`

#### Scenario: Helpers consume roster fields directly

- **THEN** `(entry, pilot)` helpers read `primaryRole`, `traits`, `rankIndex`, `lastPromotionDate`, `isFounder`, `isCommander` from their inputs and never hardcode PILOT or rank 0
- **AND** sources include `CampaignRosterEntry.ts`, `salaryService.ts::calculatePersonSalary`, `vocationalTrainingProcessor.ts::isEligibleForVocational`, `pilotLookup.ts::buildPilotLookup`

#### Scenario: Live bug regression coverage

- **THEN** non-PILOT roles (DOCTOR, MEK_TECH, TECH, SOLDIER, DEPENDENT) get their own salary category; `getBestAvailableDoctor` includes DOCTOR/MEDIC; `rankService.processPromotion` works from `rankIndex` > 0; aging and vocational training preserve `traits.glassJaw`, `traits.slowLearner`, `traits.vocationalXPTimer`

### Requirement: Cross-store helpers accept the two-arg signature

Personnel helpers SHALL take `(entry: ICampaignRosterEntry, pilot: IPilot | null)`, never `IPerson` or `IPersonnelView`.

#### Scenario: Medical helper signature

- **THEN** healing reads wounds and recoveryTime from `entry` and vault medical bonuses from `pilot`

#### Scenario: NPC entries pass null pilot

- **THEN** NPC (statblock-only) entries pass `null` and helpers follow their NPC contract

### Requirement: Pre-join template avoids N² find() calls

List-processing helpers SHALL receive a pre-built `Map<pilotId, IPilot>` (or pre-resolved pilot) instead of searching the vault per entry.

#### Scenario: Daily processor pre-joins vault

- **THEN** `dayAdvancement` builds `pilotsByPilotId` once and no helper calls `vault.find(...)`

#### Scenario: NPC pilot resolves to undefined

- **THEN** a missing NPC lookup is passed as `null`, not `undefined`

### Requirement: NPC handling is documented per helper

Each domain helper SHALL document whether it processes or skips NPC entries (`vaultPilot === null`); skipping helpers SHALL return early without mutation.

#### Scenario: Vocational training skips NPCs

- **THEN** NPCs get no vocational XP or skill roll

#### Scenario: Salary processing applies to NPCs

- **THEN** NPCs are paid their `salary`, falling back to `BASE_MONTHLY_SALARY`

### Requirement: Cross-store mutations return delta objects

Helpers changing several stores SHALL return per-store deltas, which processors apply atomically.

#### Scenario: Skill progression returns dual delta

- **THEN** progression returns `{ vault: { pilotId, skillUpdates }, roster: { pilotId, xpDelta } }`, committed in one transaction

### Requirement: Bridge functions are deleted post-cutover

`derivePersonnelFromRoster()` and `syncRosterFromPersonnel()` SHALL NOT exist in `src/`.

#### Scenario: Bridge functions absent post-PR4

- **THEN** `src/` has 0 matches for either name

#### Scenario: Lossy Critical→Wounded round-trip is fixed

- **THEN** `CampaignPilotStatus.Critical` is never downgraded to `Wounded`, since no derivation or sync round-trip exists

### Requirement: ICampaign.personnel field is removed entirely

`ICampaign` SHALL NOT have a `personnel` field; personnel is read from `useCampaignRosterStore` and `usePilotStore`.

#### Scenario: Legacy field absent

- **THEN** `ICampaign` has no `personnel`

#### Scenario: isCampaign() guard not coupled to personnel

- **THEN** `isCampaign` does not check `value.personnel`

### Requirement: IPerson type is deleted from src/

`export interface IPerson` and `src/lib/campaign/utils/rosterEntryToPerson.ts` (with its tests) SHALL NOT exist. `IPersonTraits`, `IPersonnel*` types, and historical comments are not the deleted type, so a raw `IPerson` substring search is not proof.

#### Scenario: Deleted IPerson type and shim are absent

- **THEN** `\bexport\s+interface\s+IPerson\b` and `rosterEntryToPerson` match nothing, and `src/types/campaign/Person.ts` still exports `IInjury` / `createInjury`

#### Scenario: rosterEntryToPerson shim absent

- **THEN** the shim file does not exist

### Requirement: Cross-spec consumption boundaries

Other specs SHALL use this vault + roster + force-assignment split and SHALL NOT reference `IPerson`.

#### Scenario: personnel-management spec consumes the architecture

- **THEN** person attributes are split between vault `IPilot` and roster `ICampaignRosterEntry`

#### Scenario: personnel-progression spec consumes the contract

- **THEN** its XP and skill helpers take `(entry, pilot)`
