# Campaign Unit Combat State Specification

## Purpose

Defines the runtime damage state each campaign unit carries between scenarios: `IUnitCombatState` and the single `ICampaign.unitCombatStates` map, its positive-space shape, creation at deploy, idempotent post-battle merge, the deploy gate, the `IUnitMaxState` baseline for repair diffs, and the fields it must not carry.

Construction state (owned by `unit-entity-model`) derives combat state once at deploy; combat state projects to the roster for display. Out of scope: damage math (`combat-resolution`), repair tickets (`repair-maintenance`), pilot status and unit display identity (`ICampaignRosterEntry`), salvage (`src/lib/campaign/salvage/`), and persistence mechanics. Saves predating this shape are rebuilt from defaults; no persist migration exists.

## Requirements

### Requirement: ICampaign owns the canonical unit combat state map

`ICampaign` SHALL declare `unitCombatStates: Record<string, IUnitCombatState>`, read directly as `campaign.unitCombatStates` with no cast-through patterns. A missing entry means the unit is undeployed (or was reset after repair); `createInitialCombatState` SHALL populate it on first deploy. `ICampaignUnitState` SHALL not exist.

#### Scenario: Reading current armor for a deployed unit

- **THEN** current armor is `campaign.unitCombatStates['u-42']?.currentArmorPerLocation['LT']`, never the deleted `campaign.roster.units[*].armorDamage`

#### Scenario: Missing entry indicates undeployed unit

- **THEN** an `undefined` entry means undeployed, and first deploy creates it

#### Scenario: ICampaignUnitState is removed from the type system

- **THEN** `src/` has 0 references to `ICampaignUnitState`

### Requirement: Combat state shape is normative and positive-space

`IUnitCombatState` SHALL store current remaining values per location, never damage-taken deltas (mirroring MegaMek `Entity.armor[loc]`). `destroyedComponents` SHALL be deduplicated by `(location, slot)`; `ammoRemaining` SHALL be keyed by ammo bin id, not weapon name.

#### Scenario: Armor encoding

- **THEN** losing 4 of 12 armor stores 8, and 4 appears nowhere

#### Scenario: Destroyed component dedup

- **THEN** a slot reported destroyed by several outcomes appears once

#### Scenario: Ammo bin keying

- **THEN** two SRM-6 bins have separate entries, and depleting one leaves the other

### Requirement: Initial combat state is derived from construction at deploy time

`createInitialCombatState` SHALL take full-health `armorPerLocation`, `structurePerLocation`, and optional `ammoPerBin` from the caller (never calling construction services itself) and return a fresh state with `combatReady: true` and no destroyed components.

#### Scenario: Mech with no ammo

- **THEN** a laser-only mech has `ammoRemaining` `{}`

#### Scenario: Construction layer is the source of max values

- **THEN** the caller supplies the construction values

### Requirement: Post-battle merge is idempotent

`postBattleProcessor` SHALL record `lastCombatOutcomeId` per state; re-applying the same `matchId` SHALL leave the state structurally equal, while a new `matchId` merges and updates it.

#### Scenario: Same matchId applied twice

- **THEN** applying `m-7` twice leaves `destroyedComponents` and `ammoRemaining` unchanged the second time

#### Scenario: New matchId proceeds normally

- **THEN** `m-8` after `m-7` merges and sets `lastCombatOutcomeId` to `m-8`

### Requirement: Deploy gate predicate is centralized

`isUnitCombatReady(state)` SHALL be the shared physical gate for combat state, requiring `combatReady` and CT structure > 0, treating an absent CT (vehicles, aerospace, infantry) as intact. The readiness selector SHALL combine that result with campaign authority, pilot status, refits and repairs. A solo opening additionally requires a condition the engine can represent.

#### Scenario: Combat-ready flag false

- **THEN** `combatReady` false → not ready

#### Scenario: CT destroyed

- **THEN** CT structure 0 → not ready, whatever `combatReady` says

#### Scenario: Non-mech unit with absent CT entry

- **THEN** no CT entry and `combatReady` true → ready

#### Scenario: Repair completion flips combatReady

- **THEN** completing a "rebuild destroyed unit" job sets `combatReady` back to true

### Requirement: Max-state companion shape supports repair diff

`IUnitMaxState` SHALL hold full-health values built once at deploy. The repair ticket generator SHALL diff combat state against it to build `IDamageAssessment`, skipping locations absent from the max state.

#### Scenario: Diff-driven ticket generation

- **THEN** LT armor 4 of max 12 yields an `armor` ticket for LT with `points` 8

#### Scenario: Absent max-state entry

- **THEN** no max for LT yields no LT armor ticket

### Requirement: Combat state SHALL NOT carry display, cost, or roster fields

`IUnitCombatState` SHALL NOT contain `unitName`, `repairCost`, `repairTime`, `pilotId`, `status`, or `CampaignUnitStatus`; any displayed status is derived from `combatReady`, `destroyedLocations`, and roster context.

#### Scenario: No display name field

- **THEN** `unitName` is absent (cached on `ICampaignRosterEntry`)

#### Scenario: No repair cost field

- **THEN** `repairCost` and `repairTime` are absent (tickets carry hours)

#### Scenario: No pilot id field

- **THEN** `pilotId` is absent

#### Scenario: No status enum field

- **THEN** `status` and `CampaignUnitStatus` are absent

### Requirement: Roster store consumes combat state via thin projection type

`useCampaignRosterStore` SHALL expose `IRosterUnitProjection` with only identity and derived display fields (`unitId`, `unitName`, `pilotId`, `chassisVariant`, derived `readiness`), never duplicating damage state; damage reads come from `campaign.unitCombatStates[unitId]`.

#### Scenario: Damage bar rendering

- **THEN** `RosterStateCards.tsx` computes the bar from current armor and structure against `IUnitMaxState` maxima, skipping locations without a max, never from destroyed counts or a roster `armorDamage`

#### Scenario: Absent max-state entry at the damage bar

- **THEN** a unit with combat state but no `campaign.unitMaxStates[unitId]` shows "maxima unavailable", with no percentage, stock maximum, or `0%`

#### Scenario: Projection name does not collide

- **THEN** the projection is not named `IUnitDamageState`

### Requirement: Cross-spec consumption boundaries

Other specs SHALL consume `IUnitCombatState`, `IUnitMaxState`, or `IRosterUnitProjection` and SHALL NOT reference `ICampaignUnitState` or `CampaignUnitStatus`.

#### Scenario: Repair queue consumption

- **THEN** the repair queue builder diffs `IUnitCombatState` + `IUnitMaxState` into `IRepairTicket`s

#### Scenario: After-combat report production

- **THEN** after-combat outcomes are what the post-battle processor merges into `unitCombatStates`

#### Scenario: Unit entity model upstream relationship

- **THEN** combat state is construction state's post-deploy projection via `createInitialCombatState`

### Requirement: Solo condition across deployments

Solo settlement SHALL match each deployed player unit to its recorded roster instance, design, pilot and opening condition. It SHALL persist remaining armor by arc, structure by construction location, ammunition by bin and end heat, keeping pilot wounds on the roster. The desk and launch preview SHALL use the same per-unit deployment reasons.

#### Scenario: Torso damage and remaining ammunition

- **WHEN** the combat log mirrors torso structure under a rear armor arc absent from the construction's structure map
- **THEN** the campaign keeps only the construction's structure locations and preserves the separate rear armor
- **AND** redeployment uses the remaining points and ammunition without changing the first replay or the assigned design

#### Scenario: Damaged, destroyed and unsupported states

- **WHEN** a damaged unit with representable condition and an available pilot has only queued work
- **THEN** the owner sees the risks and may deploy the unit
- **AND** a destroyed unit, unavailable pilot, missing required condition or unsupported destroyed location or component blocks deployment

## Deferred extensions

- **Per-part hit escalation**: MegaMek counts engine hits (1/2/3, the third destroys) and gyro hits (1 = +3 PSR, 2 = destroyed). A future extension SHALL add optional `hitCount?: number` to `IDestroyedComponent` and escalate rather than dedupe engine and gyro hits (`TODO(per-part-hit-escalation)`).
- **Pilot consciousness**: when wired, `pilotConscious` SHALL live on `ICampaignRosterEntry`, not `IUnitCombatState`.
