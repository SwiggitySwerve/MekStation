# pilot-system Specification

## Purpose

Defines pilot rules: SPA purchase, flaws, origin-only gating and removal, SPA designations, match terminal states, and vault status integrity, plus the pilot UI, generation and store contracts.

## Requirements
### Requirement: Pilot-Facing SPA Browsing Surface

The pilot system SHALL expose a single browsing surface — the `SPAPicker`
component — for any pilot-facing flow that needs to present the SPA
catalog (pilot creation, mid-campaign XP spend, designer previews).

#### Scenario: Pilot flows import the picker, not the catalog directly

- **GIVEN** a pilot flow needs to let the player browse SPAs
- **WHEN** the flow is implemented
- **THEN** it SHALL import `SPAPicker` from
  `@/components/spa/SPAPicker`
- **AND** it SHALL NOT render catalog entries with ad-hoc components
- **AND** it SHALL NOT duplicate catalog list logic

#### Scenario: Picker exposes the selection contract

- **GIVEN** a pilot flow mounts the `SPAPicker`
- **WHEN** the player selects an entry
- **THEN** the flow SHALL receive the selection as
  `{ spa: ISPADefinition, designation: ISPADesignation | undefined }`
- **AND** the flow SHALL be responsible for purchase, XP deduction, and
  persistence (the picker itself remains purely presentational)

### Requirement: SPA Purchase from Pilot Detail

The pilot system SHALL let players buy SPAs on the pilot detail page by spending XP, rejecting insufficient XP ("Insufficient XP") and duplicates ("Ability already owned") without changing the pilot.

#### Scenario: Sufficient XP completes purchase

- **GIVEN** 150 XP and `weapon_specialist` (xpCost 100) designated `weapon_type` "Medium Laser"
- **THEN** `PilotService.purchaseSPA(pilotId, "weapon_specialist", { type: "weapon_type", value: "Medium Laser" })` leaves 50 XP and adds the ability ref

#### Scenario: Insufficient XP rejects purchase

- **THEN** 50 XP against cost 100 is rejected with "Insufficient XP" and no change

#### Scenario: Duplicate purchase rejected

- **THEN** an owned SPA (e.g. `blood_stalker`) is disabled in the picker via `excludedIds`, and a direct service call is rejected with "Ability already owned"

### Requirement: SPA Flaw XP Grant

The pilot system SHALL credit the negative `xpCost` of an `isFlaw === true` entry during creation and SHALL reject flaws outside creation ("Flaws can only be taken during pilot creation").

#### Scenario: Taking a flaw grants XP

- **THEN** 100 XP plus a flaw with `xpCost` −200 gives 300 XP and records the flaw in `abilities`

#### Scenario: Flaws outside creation flow are rejected

- **THEN** outside creation the service rejects with "Flaws can only be taken during pilot creation"

### Requirement: Origin-Only Gating

The pilot system SHALL offer `isOriginOnly === true` entries only during creation (at their listed `xpCost`, typically 0); afterwards they render disabled and `purchaseSPA` rejects with "Origin-only abilities cannot be acquired after creation".

#### Scenario: Origin-only entry offered during creation

- **THEN** during creation origin-only entries are enabled and purchasable

#### Scenario: Origin-only entry gated post-creation

- **THEN** after creation they are disabled and a direct call is rejected with the message above

### Requirement: SPA Removal Allowed Only in Creation

The pilot system SHALL allow SPA removal with a full XP refund during creation and SHALL reject it afterwards.

#### Scenario: Remove ability during creation

- **THEN** `PilotService.removeSPA(pilotId, "iron_man")` refunds 100 XP and removes the ability

#### Scenario: Remove ability after creation is rejected

- **THEN** Remove is disabled with tooltip "Abilities cannot be removed after creation", and a direct call is rejected with "Abilities are permanent after creation"

### Requirement: Abilities Section on Pilot Detail Page

The pilot detail page SHALL expose the owned-abilities list and the
add-ability affordance as a cohesive section.

#### Scenario: Pilot with no abilities shows empty state

- **GIVEN** a pilot whose `abilities` array is empty
- **WHEN** the pilot detail page renders
- **THEN** the Abilities section SHALL display an empty state prompting
  "No special abilities — click Add Ability to purchase"
- **AND** the Add Ability button SHALL remain enabled if the pilot has
  XP or is in the creation flow

#### Scenario: Owned abilities render with designation

- **GIVEN** a pilot that owns `range_master` with designation
  `{ type: "range_bracket", value: "Medium" }`
- **WHEN** the Abilities section renders
- **THEN** the row SHALL display "Range Master (Medium)"
- **AND** the row SHALL show the Gunnery category color accent
- **AND** the row SHALL show the CamOps source badge

### Requirement: SPA Designation Data Shape

The pilot system SHALL define one `ISPADesignation` discriminated union with a variant for every catalog `designationType`: weapon_type, weapon_category, target, range_bracket, skill, terrain. No catalog entry SHALL use a type outside the union.

#### Scenario: Weapon-type designation

- **THEN** `{ type: "weapon_type", value: string }` with a weapon-catalog type id

#### Scenario: Target designation

- **THEN** `{ type: "target", value: string }` with a unit id

#### Scenario: Range-bracket designation

- **THEN** `{ type: "range_bracket", value: "short" | "medium" | "long" }`

#### Scenario: Union covers every catalog designation type

- **THEN** every listed `designationType` has a variant

### Requirement: Designation Persistence on Pilot Record

The pilot system SHALL store each ability's designation on its `IPilotAbilityRef`. Purchases of designating SPAs without a designation SHALL fail ("Designation required for <SPA name>") and wrong-typed designations SHALL fail ("Designation type mismatch"), leaving the pilot unchanged.

#### Scenario: Ability ref carries designation

- **THEN** buying `weapon_specialist` with `{ type: "weapon_type", value: "medium_laser" }` stores that designation on the ref

#### Scenario: Absent designation permitted for non-designating SPAs

- **THEN** `iron_man` is stored with `designation` undefined

#### Scenario: Designation required when catalog says so

- **THEN** `weapon_specialist` without a designation is rejected with "Designation required for Weapon Specialist"

#### Scenario: Designation type must match SPA

- **THEN** `weapon_specialist` with a `range_bracket` designation is rejected with "Designation type mismatch"

### Requirement: Designation Retrieval Helper

The pilot system SHALL expose a pure `getPilotDesignation(pilot, spaId)` for the combat layer. It SHALL resolve legacy ids through `SPA_LEGACY_ALIASES` first, and return `undefined` when the SPA is not owned or has no designation.

#### Scenario: Helper returns stored designation

- **THEN** an owned `range_master` returns `{ type: "range_bracket", value: "medium" }`

#### Scenario: Helper resolves legacy alias ids

- **THEN** a legacy alias id resolves to the canonical id before lookup

#### Scenario: Helper returns undefined when SPA not owned

- **THEN** an unowned SPA returns `undefined`

#### Scenario: Helper returns undefined when designation absent

- **THEN** an owned SPA with no designation returns `undefined`

### Requirement: Backward Compatibility for Stored Pilots

The pilot system SHALL load stored pilots whose ability refs lack `designation`, treating them as not yet designated.

#### Scenario: Legacy pilot loads without error

- **THEN** the load succeeds, `getPilotDesignation` returns `undefined`, and designation-dependent SPAs use the combat layer's placeholder behaviour until designated

### Requirement: Special Abilities Section on Pilot Detail Sheet

The pilot detail sheet at `/gameplay/pilots/[id]` SHALL include a
"Special Abilities" section that groups owned SPAs by category and
renders them as expanded badges.

#### Scenario: Section renders grouped by category

- **GIVEN** a pilot that owns one Gunnery SPA and one Piloting SPA
- **WHEN** the pilot detail sheet renders
- **THEN** the Special Abilities section SHALL contain a "Gunnery"
  subheader followed by the gunnery badge
- **AND** a "Piloting" subheader followed by the piloting badge

#### Scenario: Expanded badges render designation and description

- **GIVEN** a pilot that owns `range_master` with designation
  `{ type: "range_bracket", value: "Long" }`
- **WHEN** the Special Abilities section renders the row
- **THEN** the expanded badge SHALL display "Range Master (Long)"
- **AND** the description from the catalog SHALL render inline below
  the displayName

#### Scenario: Empty pilot shows "No special abilities" text

- **GIVEN** a pilot with no abilities
- **WHEN** the pilot detail sheet renders
- **THEN** the Special Abilities section SHALL display "No special
  abilities." in place of the grouped list

#### Scenario: Unknown ability id is skipped silently

- **GIVEN** a pilot whose `abilities` array contains an id unknown to
  the catalog
- **WHEN** the Special Abilities section renders
- **THEN** the unknown id SHALL be omitted from the output
- **AND** remaining abilities SHALL render normally
- **AND** no runtime error SHALL be thrown

### Requirement: Vault-Sample vs Template-Synthesis Pilot Generation

The pilot system SHALL expose two pilot-generation strategies for swarm-harness consumption: vault sampling and template synthesis.

The chosen strategy SHALL be determined by the swarm-harness CLI's `--pilots <vault|template>` flag. The default SHALL be `template` so the CLI runs cleanly without a populated vault (e.g., on a fresh checkout, in CI).

Both strategies SHALL accept a `count: number` plus a `SeededRandom` for determinism, and SHALL return `readonly IPilot[]` typed identically — the swarm harness SHALL NOT branch on strategy beyond the initial dispatch.

#### Scenario: Default strategy is template synthesis

- **GIVEN** a CLI invocation without `--pilots` flag
- **WHEN** the swarm harness selects a pilot-generation strategy
- **THEN** the strategy SHALL be `template` synthesis
- **AND** an empty or absent `usePilotStore` SHALL NOT cause the CLI to fail

#### Scenario: Vault strategy samples from existing pilots

- **GIVEN** `usePilotStore.getState().pilots` contains 20 active pilots
- **AND** `--pilots vault --pilots-count 5`
- **WHEN** `generateRandomPilots({ strategy: 'vault', count: 5, vault, random })` is called
- **THEN** the result SHALL be exactly 5 pilots
- **AND** each result SHALL be a reference to a pilot present in the input vault (same `id`, same `skills`)
- **AND** the same seed SHALL produce the same 5 pilots in the same order

#### Scenario: Vault strategy with N greater than vault size samples with replacement

- **GIVEN** a vault with 3 pilots and `count = 10`
- **WHEN** vault sampling runs
- **THEN** the result SHALL contain 10 pilots
- **AND** at least one pilot ID SHALL appear more than once
- **AND** the result SHALL be tagged `metadata.sampledWithReplacement: true`

#### Scenario: Strategies are interface-equivalent

- **GIVEN** two `generateRandomPilots` calls with the same `count` but different strategies
- **WHEN** both return
- **THEN** both SHALL return `readonly IPilot[]` with `length === count`
- **AND** both SHALL produce IDs unique-within-result (template synthesis) OR sourced-from-vault (vault sampling)
- **AND** the swarm harness consumer code path SHALL be identical from this point forward

### Requirement: Synthesized Pilots Bypass Vault Persistence

Pilots generated via the template-synthesis strategy SHALL NOT be persisted to the `usePilotStore` vault. They SHALL exist only for the lifetime of the swarm run that created them.

`usePilotStore.api.ts`'s `createPilotLogic` and equivalent persistence helpers SHALL NOT be invoked by `randomPilotGenerator.ts`. The synthesized pilots are pure in-memory objects keyed only by their UUIDs for the per-run encounter binding.

#### Scenario: No vault writes during synthesis

- **GIVEN** a swarm-harness run with `--pilots template --runs 100 --pilots-per-side 4`
- **WHEN** the run completes
- **THEN** `usePilotStore` SHALL contain zero new pilots compared to its pre-run state
- **AND** no network calls SHALL have been made to `/api/pilots` endpoints
- **AND** no SQLite writes SHALL have occurred against the pilot table

#### Scenario: Synthesized pilots resolvable for the run

- **GIVEN** synthesized pilots in a swarm run
- **WHEN** `encounterToGameSession.buildGameUnitsForForce` calls `getPilotById(synthesizedId)`
- **THEN** the lookup SHALL resolve via an in-memory map seeded with the synthesized pilots for this run only
- **AND** after the run completes, `getPilotById(synthesizedId)` SHALL no longer resolve those IDs

### Requirement: Pilot Skill Bands for Template Synthesis

`IPilotSkillTemplate` (existing type) SHALL be the canonical input for template synthesis. The template SHALL carry `gunneryRange: [min, max]` and `pilotingRange: [min, max]` fields, and synthesis SHALL draw uniformly from those inclusive ranges.

The CLI SHALL accept `--pilot-skill-band <name>` as a shortcut that resolves to a named preset (e.g., `green` = `gunneryRange: [5, 6]`, `regular` = `[4, 5]`, `veteran` = `[3, 4]`, `elite` = `[2, 3]`). The exact preset table SHALL be defined alongside `behaviorVariants.ts` and SHALL be configurable.

#### Scenario: Named band resolves to template

- **GIVEN** `--pilot-skill-band veteran`
- **WHEN** template synthesis runs
- **THEN** every synthesized pilot's `skills.gunnery` SHALL fall in [3, 4]
- **AND** every synthesized pilot's `skills.piloting` SHALL fall in [3, 4]

#### Scenario: Custom template overrides band

- **GIVEN** a swarm config that supplies an explicit `pilotSkillTemplate: { gunneryRange: [1, 2], pilotingRange: [2, 3] }`
- **WHEN** the CLI runs (with no `--pilot-skill-band` override)
- **THEN** synthesized pilots SHALL use the explicit template
- **AND** the named-band defaults SHALL NOT apply

### Requirement: Pilot Match Terminal State Closed Enum

At match end every pilot's per-match summary SHALL have exactly one `matchTerminalState` from `'unhurt' | 'wounded' | 'unconscious' | 'kia' | 'ejected'`, distinct from campaign `PilotStatus` (`src/types/pilot/PilotInterfaces.ts`), which derives from it plus campaign rules:

- `unhurt` — zero wounds.
- `wounded` — 1-5 wounds, no failed consciousness, no ejection.
- `unconscious` — failed a consciousness roll and did not recover before match end.
- `kia` — 6 wounds or head destroyed.
- `ejected` — voluntarily ejected and survived, whatever the mech's fate.

#### Scenario: Match ends with no pilot wounds → unhurt

- **THEN** 0 wounds MUST be `'unhurt'`

#### Scenario: Match ends with 3 wounds → wounded

- **THEN** 3 wounds, all consciousness rolls passed, no ejection MUST be `'wounded'`

#### Scenario: Pilot reaches 6 wounds → kia

- **THEN** 6 wounds MUST be `'kia'` with `UnitDestroyed.cause` `'pilot_death'` (damage-system closed set)

#### Scenario: Head location destroyed → kia regardless of wound count

- **THEN** a destroyed HEAD (armor and structure zero) MUST be `'kia'` with cause `'head_destroyed'`

#### Scenario: Failed consciousness roll without recovery → unconscious

- **THEN** a failed, unrecovered consciousness roll under 6 wounds MUST be `'unconscious'`

#### Scenario: Voluntary ejection → ejected

- **THEN** a surviving voluntary ejection MUST be `'ejected'`, carrying wounds over per ejection rules

#### Scenario: matchTerminalState is mutually exclusive

- **THEN** exactly one value is assigned; values are never combined

### Requirement: Pilot State Transitions Are Monotonic Within a Match

Within a match a pilot's state SHALL only move `unhurt → wounded → unconscious → kia`, or to `ejected` from any non-kia state. `kia` is final; after `ejected` no further wound damage applies.

#### Scenario: Wounded pilot taking more damage stays wounded until KIA threshold

- **THEN** going from 3 to 4 wounds stays `'wounded'` unless the consciousness roll fails (`'unconscious'`), and never regresses to `'unhurt'`

#### Scenario: Ejected pilot's mech destruction does not change pilot terminal state

- **THEN** destroying the abandoned mech leaves the pilot `'ejected'` with no added wounds

### Requirement: Vault Pilot Status Validation

Vault pilot updates SHALL accept a supplied status only if it exactly matches `PilotStatus`; an invalid supplied status SHALL return HTTP 400 with no field changed, at both the API and the repository boundary. Omitted status SHALL keep the stored status.

#### Scenario: Invalid status leaves a mixed update untouched

- **THEN** a PUT with a new name plus an invalid, null, or non-string status returns 400 with one short sentence-case error and changes nothing

#### Scenario: Exact enum and omitted status

- **THEN** an exact `PilotStatus` value is accepted, omission preserves status, and campaign-only spellings are rejected

### Requirement: Normal Vault KIA Terminality

Normal vault updates SHALL refuse KIA → non-KIA with HTTP 400 and no mutation, while allowing KIA → KIA and status-omitting updates. Healing behaviour is unchanged; explicit GM revive is out of scope.

#### Scenario: Normal PUT cannot revive a pilot

- **THEN** a KIA pilot PUT with another status plus other changes returns 400 and changes nothing

#### Scenario: Idempotent and unrelated edits remain possible

- **THEN** updates that keep KIA or omit status can succeed

### Requirement: Pilot Mutation Refresh Outcome

Persisted pilot store mutations SHALL return their existing failure value if the list reload after server success fails. This applies to full, template, and random creation, update, deletion, skill improvement, wounds and healing through update, and ability/SPA purchase or removal. The store SHALL retain cached pilot data, clear loading, and store an error that explicitly states the change was saved but the list could not be refreshed and instructs the user to reload. The error SHALL preserve the reload failure detail. These actions SHALL NOT retry the server mutation automatically. In-memory statblock creation SHALL remain unchanged.

#### Scenario: Created pilot cannot be refreshed

- **GIVEN** full, template, or random pilot creation succeeds and returns a pilot ID
- **WHEN** the list reload fails with an HTTP, network, or JSON error
- **THEN** the creation action SHALL return null
- **AND** selectedPilotId SHALL retain its previous value
- **AND** the error SHALL say "Pilot saved, but the list could not be refreshed. Reload to see it."
- **AND** the error SHALL include the reload failure detail
- **AND** the mutation SHALL be sent exactly once

#### Scenario: Other saved pilot mutations cannot be refreshed

- **GIVEN** any other persisted pilot mutation succeeds
- **WHEN** the list reload fails
- **THEN** the action SHALL return false
- **AND** the store SHALL show the saved-change refresh error with loading cleared and cached pilot data retained
- **AND** deletion SHALL retain its existing selected-pilot clearing behavior

#### Scenario: Reload succeeds

- **GIVEN** a persisted pilot mutation succeeds
- **WHEN** the subsequent list reload succeeds, including an empty list
- **THEN** the action SHALL return its existing success value and replace the cached list with no error
- **AND** creation SHALL select the new pilot only after that reload succeeds

#### Scenario: Mutation is rejected

- **GIVEN** the server rejects a pilot mutation
- **WHEN** the store handles the response
- **THEN** it SHALL return the existing failure value without reloading
- **AND** it SHALL preserve the mutation error without saying the change was saved

#### Scenario: Standalone loading fails

- **GIVEN** a caller loads the pilot list without a preceding mutation
- **WHEN** that load fails
- **THEN** the loader SHALL resolve without rejecting and retain its existing error behavior
- **AND** the error SHALL NOT claim a saved change

### Requirement: Pilot Wizard Creation Completion

The pilot wizard SHALL submit at most once per open session and SHALL remain pending until its creation action settles. A null persistent creation result SHALL show the store error, suppress success and completion navigation, block another create, and offer Return to roster. The wizard SHALL NOT imply that a null result proves no pilot was saved.

#### Scenario: Pilot saved but roster refresh fails

- **GIVEN** a persistent pilot creation returns null with a saved-but-refresh-failed store error
- **WHEN** creation settles
- **THEN** the wizard SHALL display that error without a success toast or completion callback
- **AND** another create SHALL be blocked in the current wizard session
- **AND** Return to roster SHALL close the wizard and navigate to the roster once

#### Scenario: Creation fails before confirmation

- **GIVEN** creation returns null with an ordinary store error or throws
- **WHEN** creation settles
- **THEN** the wizard SHALL display the error and offer roster recovery without automatically navigating or resubmitting

#### Scenario: Repeated submission before React renders

- **GIVEN** a creation action is pending
- **WHEN** another submit occurs before a render or while the store loading flag changes
- **THEN** only one creation action SHALL execute

#### Scenario: Successful persistent creation

- **GIVEN** creation returns a persisted pilot ID
- **WHEN** the creation page handles completion
- **THEN** it SHALL close the wizard and navigate once to that pilot's detail page in creation flow

#### Scenario: Successful statblock creation

- **GIVEN** a temporary statblock pilot is created
- **WHEN** the wizard handles completion
- **THEN** it SHALL call onCreated with null and the creation page SHALL navigate once to the roster
- **AND** it SHALL NOT navigate to a detail page for a temporary ID

### Requirement: Reviewed Random Pilot Skills

Random pilot creation SHALL accept optional reviewed skills and persist those exact values after validation. The wizard SHALL submit the skills displayed at final review. Omitted skills SHALL retain legacy random generation, and the existing server SPA roll SHALL remain available in both paths.

#### Scenario: Reroll then confirm

- **GIVEN** the user rerolls random skills and reviews the resulting values
- **WHEN** the wizard submits random creation
- **THEN** those values SHALL pass through the store and API to persistence without another skill roll
- **AND** the existing SPA roll SHALL still execute

#### Scenario: Legacy random request

- **GIVEN** a random creation caller omits reviewed skills
- **WHEN** creation executes
- **THEN** the service SHALL generate skills and roll for an SPA as before

#### Scenario: Invalid reviewed skills

- **GIVEN** supplied skills have an invalid shape or values outside the pilot skill contract
- **WHEN** random creation is requested
- **THEN** the request SHALL fail before persistence
