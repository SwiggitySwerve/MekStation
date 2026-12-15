# encounter-system Specification

## Purpose

Defines encounter setup rules: the encounter entity, status lifecycle, force-reference slots, force and OpFor configuration, map and victory conditions, scenario templates, launch snapshots, and the repair, seeding and launch/completion contracts around them.

## Requirements

### Requirement: Encounter Entity Model

The system SHALL define `IEncounter` in `src/types/encounter/EncounterInterfaces.ts`. It MUST carry `id` (non-empty), `name`, `status: EncounterStatus`, `mapConfig: IMapConfiguration`, `victoryConditions: readonly IVictoryCondition[]` (at least one is enforced by validation, not the type), `optionalRules: readonly string[]`, and ISO-8601 `createdAt`/`updatedAt`. Optional: `description`, `template: ScenarioTemplateType`, `gameSessionId` (set at launch), `opForConfig: IOpForConfig`, and `playerForce`/`opponentForce` typed `?: IForceReference | null` (see Force-Reference Slot Semantics).

#### Scenario: Required fields present on every encounter

- **THEN** every repository-loaded encounter has all required fields, with a non-empty `id`

#### Scenario: Optional fields are typed as optional

- **THEN** the optional fields are `?:`, and the force slots also accept `null`

#### Scenario: Type guard recognises shape

- **THEN** `isEncounter(value)` is true only when `id`, `name`, `status` are strings, `mapConfig` is an object, and `victoryConditions` is an array

### Requirement: Encounter Status Lifecycle

The system SHALL define `EncounterStatus` with exactly `draft`, `ready`, `launched`, `completed`. When the repository recalculates status, `Completed` SHALL remain terminal. An encounter in `Draft` or `Ready` SHALL be `Ready` when it has a player force, an opponent force or `opForConfig`, and at least one victory condition. Otherwise it SHALL be `Draft`.

After force deletion, a `Launched` encounter SHALL return to `Draft` only if both force slots are empty and it has no stored match. A stored match is a solo battle, a hosted match link or a stored ordinary campaign opening for that encounter. A stored match owns its deployment. Its encounter SHALL stay `Launched` and keep its `gameSessionId` after the original forces are deleted.

#### Scenario: Status enum values are exactly four

- **THEN** `Object.values(EncounterStatus)` is `draft`, `ready`, `launched`, `completed` in any order

#### Scenario: Completed never demotes

- **THEN** a `Completed` encounter with both slots `null` stays `Completed`

#### Scenario: Both forces disappear from a launch without a stored match

- **THEN** a `Launched` encounter with both slots `null` and no stored match becomes `Draft`

#### Scenario: Launched with one force still present remains Launched

- **THEN** a `Launched` encounter with only `playerForce` `null` stays `Launched`

#### Scenario: Launched with a stored match remains Launched

- **THEN** a `Launched` encounter with both slots `null` and a stored ordinary campaign opening stays `Launched` with the same `gameSessionId`

### Requirement: Force-Reference Slot Semantics

The `playerForce` and `opponentForce` slots SHALL distinguish three states through every read path: `undefined` (never selected); `null` (a stored `forceId` no longer resolves in `ForceRepository`, set by `EncounterService.hydrateEncounter`); and `IForceReference` (`forceId`, `forceName`, `totalBV`, `unitCount`). The broken pill, repair banner, and cleanup script key off `null`.

#### Scenario: Undefined slot for new encounter

- **THEN** a newly created encounter has `playerForce` `undefined`

#### Scenario: Null slot after force deletion

- **THEN** after the stored force is deleted, `getEncounter` returns `playerForce` `null`, distinct from `undefined`

#### Scenario: Resolved slot for valid reference

- **THEN** a resolvable force (e.g. 'Alpha', 4500 BV, 4 units) hydrates to a matching `IForceReference`

### Requirement: Force Configuration

The system SHALL require `playerForce` and EITHER an explicit `opponentForce` OR an `opForConfig` for launch; OpFor generation is opponent-only. `IOpForConfig` SHALL include `pilotSkillTemplate` (`Green`, `Regular`, `Veteran`, `Elite`, `Mixed`) and MAY include `targetBV`, `targetBVPercent` (of player force), `era`, `faction`, and `unitTypes`. BV imbalance SHALL be a warning, not an error.

#### Scenario: Explicit-force encounter is valid

- **THEN** player force + opponent force + one victory condition is valid

#### Scenario: OpFor-driven encounter is valid

- **THEN** player force + `opForConfig` (Regular) + one victory condition is valid

#### Scenario: Missing player force fails validation

- **THEN** no player force is invalid with an error naming the player force

#### Scenario: Missing opponent and opForConfig fails validation

- **THEN** neither opponent nor `opForConfig` is invalid with an error naming opponent/OpFor

#### Scenario: BV imbalance produces warning, not error

- **THEN** 1000 BV vs 5000 BV is valid with a BV-imbalance warning

### Requirement: Map Configuration

The system SHALL define `IMapConfiguration` with `radius` (hexes from centre; 5 = 11×11), `terrain: TerrainPreset` (`Clear`, `LightWoods`, `HeavyWoods`, `Urban`, `Rough`), and `playerDeploymentZone`/`opponentDeploymentZone` (`north | south | east | west`). Only `Clear` is fully generated at runtime; other presets are typed only.

#### Scenario: Default scenario template populates valid map config

- **THEN** Skirmish gives radius 8, `Clear`, player `south`, opponent `north`

#### Scenario: Deployment zones must be opposites

- **THEN** every template's zones are opposite edges (north/south or east/west)

### Requirement: Victory Conditions

The system SHALL define `IVictoryCondition` with `type` (`DestroyAll`, `Cripple`, `Retreat`, `TurnLimit`, `Custom`) and optional `description`, `turnLimit`, `threshold`. `Cripple` threshold defaults to 50%. `TurnLimit` MUST have a positive `turnLimit` or validation fails.

#### Scenario: DestroyAll has no extra fields

- **THEN** `{ type: DestroyAll }` validates

#### Scenario: TurnLimit requires positive turnLimit

- **THEN** `turnLimit: 0` is invalid with an error requiring a positive turn limit

#### Scenario: Cripple defaults threshold

- **THEN** `{ type: Cripple }` validates and runtime consumers treat it as threshold 50

### Requirement: Scenario Templates

The system SHALL define `ScenarioTemplateType` with exactly `duel`, `skirmish`, `battle`, `custom`, and `SCENARIO_TEMPLATES` with exactly one `IScenarioTemplate` per value (name, description, default map config, default victory conditions, suggested unit count, suggested BV range). Seeding creates one starter encounter per template.

#### Scenario: Enum has exactly four values

- **THEN** the enum values are the four above

#### Scenario: Template constant covers every enum value exactly once

- **THEN** the set of template `type`s equals the enum

#### Scenario: Applying template populates encounter defaults

- **THEN** applying Duel sets `mapConfig` and `victoryConditions` to its defaults, which the user MAY then override

### Requirement: Encounter Launch Snapshot Metadata

On successful `EncounterService.launchEncounter(encounterId)` the system SHALL stamp an immutable `IEncounterMeta` onto the session configuration so `GameCreated` carries it as `payload.encounterMeta`; later encounter or force edits MUST NOT change it. Fields: `encounterId`, `encounterName`, `templateType` (string or `null` when no template), `playerForceSummary`, `opponentSummary`. A resolved force renders `"<forceName> (<totalBV> BV, <unitCount> units)"`; a `null` player slot renders `"<storedForceId> (missing force)"`; an `opForConfig` opponent renders a `"Generated <type> (~<targetBV> BV)"` string. `encounterMeta` SHALL be optional and absent for non-encounter sessions.

#### Scenario: Launch stamps encounterMeta

- **GIVEN** 'enc-abc' named 'Foothold Strike', Skirmish, Alpha (4500 BV, 4) vs Bravo (3800 BV, 4)
- **THEN** meta is `enc-abc`, `Foothold Strike`, `skirmish`, `Alpha (4500 BV, 4 units)`, `Bravo (3800 BV, 4 units)`

#### Scenario: Custom encounter snapshots templateType as null

- **THEN** no template gives `templateType` `null`

#### Scenario: opForConfig-driven opponent stamps Generated summary

- **THEN** `opForConfig` with `targetBV` 3000 gives an `opponentSummary` containing `Generated` and `3000`

#### Scenario: Broken player force stamps missing-force snapshot

- **THEN** a deleted stored force 'F-deleted' gives `playerForceSummary` exactly `F-deleted (missing force)`

#### Scenario: Non-encounter session has no encounterMeta

- **THEN** a raw `createGameSession` leaves `payload.encounterMeta` `undefined`

### Requirement: Broken-Reference Detection Helper

The system SHALL provide a pure helper at
`src/services/encounter/encounterBrokenRefs.ts` exporting the
function:

```
encounterBrokenRefs(
  encounter: IEncounter,
  rawForceIds: { playerForceId: string | null; opponentForceId: string | null }
): { playerForceMissing: boolean; opponentForceMissing: boolean }
```

The helper SHALL report `playerForceMissing: true` if and only if
`rawForceIds.playerForceId !== null` AND `encounter.playerForce === null`.
The opponent predicate SHALL mirror this shape. The helper SHALL be a
pure function — no IO, no logging, no mutation of either argument.
The repository's `getEncounterWithRawIds` (and the list variant) SHALL
expose the raw stored force ids alongside the hydrated encounter so
the helper can be invoked without an extra round-trip.

#### Scenario: Player ref stored but unresolved → missing

- **GIVEN** an encounter with `playerForce: null` AND
  `rawForceIds: { playerForceId: 'F', opponentForceId: null }`
- **WHEN** `encounterBrokenRefs(encounter, rawForceIds)` is called
- **THEN** the result SHALL be `{ playerForceMissing: true, opponentForceMissing: false }`

#### Scenario: Both refs unresolved → both missing

- **GIVEN** an encounter with `playerForce: null` AND `opponentForce: null`
  AND `rawForceIds: { playerForceId: 'F1', opponentForceId: 'F2' }`
- **WHEN** the helper is called
- **THEN** the result SHALL be `{ playerForceMissing: true, opponentForceMissing: true }`

#### Scenario: No refs stored → not missing

- **GIVEN** an encounter with `playerForce: null` (or `undefined`) AND
  `rawForceIds: { playerForceId: null, opponentForceId: null }`
- **WHEN** the helper is called
- **THEN** the result SHALL be `{ playerForceMissing: false, opponentForceMissing: false }`

#### Scenario: Refs resolved → not missing

- **GIVEN** an encounter with `playerForce: { forceId: 'F', forceName: 'Alpha', totalBV: 4500, unitCount: 4 }`
  AND `rawForceIds: { playerForceId: 'F', opponentForceId: null }`
- **WHEN** the helper is called
- **THEN** the result SHALL be `{ playerForceMissing: false, opponentForceMissing: false }`

### Requirement: Encounter List Broken-Pill Render

The encounter list view at `/gameplay/encounters` SHALL render a
yellow `"Player force missing"` pill (or `"Opponent force missing"`
for the opponent slot) on any encounter card whose
`encounterBrokenRefs` reports a missing reference. The pill SHALL
replace the silent zero-name pill that the legacy render produced for
encounters with hydrated force-ref objects carrying empty
`forceName`. The pill SHALL share the visual treatment of the existing
yellow `"No Player Force"` / `"No Opponent"` pills so users scan the
same warning slot.

The encounter card SHALL be implemented in
`src/components/gameplay/encounters/EncounterCard.tsx` (or a co-located
helper) and SHALL receive both the hydrated encounter and the raw
force ids so it can call `encounterBrokenRefs`.

#### Scenario: Broken pill renders for missing player force

- **GIVEN** an encounter card prop with `encounter.playerForce === null`
  AND `rawForceIds.playerForceId !== null`
- **WHEN** the card renders
- **THEN** a yellow pill with text `"Player force missing"` SHALL be
  visible
- **AND** no empty-name `"Player: "` pill SHALL render

#### Scenario: Both sides broken renders both pills

- **GIVEN** an encounter card prop with both `playerForce: null` AND
  `opponentForce: null` AND both raw force ids non-null
- **WHEN** the card renders
- **THEN** the card SHALL render exactly one `"Player force missing"`
  pill AND exactly one `"Opponent force missing"` pill

#### Scenario: Resolved sides render the green name pill

- **GIVEN** an encounter card with `playerForce: { forceName: 'Alpha', ... }`
- **WHEN** the card renders
- **THEN** a non-yellow pill displaying the force name SHALL render
  for the player slot
- **AND** no broken pill SHALL render for the player slot

### Requirement: Encounter Detail Repair Banner

The encounter detail view at `/gameplay/encounters/[id]` SHALL render
a top-of-page banner above the existing form when the loaded
encounter has at least one broken force reference. The banner SHALL
display:

- Header text: `"This encounter has a broken force reference"`
- Body text explaining the dangling forceId(s) — e.g. `"The force <forceId> referenced as the player force was deleted."`
  (and/or the opponent equivalent).
- One action button per affected slot:
  `"Clear missing player force"` and/or `"Clear missing opponent force"`.

Clicking a clear-action button SHALL call the existing
`setPlayerForce(encounterId, null)` (for the player slot) or
`clearOpponentForce(encounterId)` (for the opponent slot) store
action AND SHALL reload the encounter so the banner disappears on
success. The banner module SHALL be implemented in
`src/components/gameplay/pages/EncounterDetailPage.repairBanner.tsx`
(or co-located on the page module).

#### Scenario: Banner renders when player force is broken

- **GIVEN** the detail page is rendering an encounter with
  `playerForce: null` AND `rawForceIds.playerForceId === 'F'`
- **WHEN** the page mounts
- **THEN** a banner SHALL be visible above the form
- **AND** the banner body SHALL contain the literal text
  `"The force F referenced as the player force was deleted."`
- **AND** a button labelled `"Clear missing player force"` SHALL be
  present

#### Scenario: Clear-action wires through to existing setPlayerForce

- **GIVEN** the detail page is rendered with a broken player force
- **WHEN** the user clicks `"Clear missing player force"`
- **THEN** the `setPlayerForce(encounterId, null)` store action SHALL
  be called
- **AND** the page SHALL reload the encounter after success
- **AND** the banner SHALL no longer be visible

#### Scenario: Both sides broken renders two action buttons

- **GIVEN** an encounter with both player and opponent forces broken
- **WHEN** the detail page renders
- **THEN** the banner SHALL contain both
  `"Clear missing player force"` AND
  `"Clear missing opponent force"` buttons

#### Scenario: No broken refs hides banner

- **GIVEN** an encounter with both forces resolved (or both slots
  `undefined`)
- **WHEN** the detail page renders
- **THEN** no repair banner SHALL be visible

### Requirement: Sample Encounter Seeding

The system SHALL provide a `POST /api/encounters/seed-samples`
endpoint at `src/pages/api/encounters/seed-samples.ts` that creates
one encounter per `SCENARIO_TEMPLATES` entry inside a single SQLite
transaction. The endpoint SHALL return
`{ success: true, ids: readonly string[] }` containing the created
encounter ids on success, or `{ success: false, error: string }` with
HTTP 500 on any creation failure mid-transaction (the entire seed
operation MUST roll back).

The encounter list page SHALL render a
`"Seed sample encounters"` button alongside the existing
`"Create First Encounter"` button on the empty-state, visible only
when the filtered list is empty AND no search query AND
`statusFilter === 'all'`. Clicking the button SHALL POST to the
endpoint, then call `loadEncounters()` to refresh the page.

The seeded encounters SHALL be auto-named with a date-and-template
suffix (e.g. `"Sample Duel - 2026-05-08"`). Repeated invocations SHALL
use a numeric suffix on collisions (e.g. `"Sample Duel - 2026-05-08 (2)"`)
so the operation is repeatable without unique-name conflicts. Seeded
encounters SHALL NOT have forces or `opForConfig` auto-assigned —
the user wires those manually after the seed.

#### Scenario: Seed endpoint creates one encounter per template

- **GIVEN** an empty encounters table
- **WHEN** `POST /api/encounters/seed-samples` is called
- **THEN** the response body SHALL be
  `{ success: true, ids: <one id per ScenarioTemplateType value> }`
- **AND** `getAllEncounters()` SHALL return one row per
  `ScenarioTemplateType` value
- **AND** each row's `template` field SHALL match the corresponding
  enum value exactly once

#### Scenario: Repeated seed appends with suffixed names

- **GIVEN** the encounters table contains one prior seed batch
- **WHEN** `POST /api/encounters/seed-samples` is called again
- **THEN** the response SHALL succeed with as many new ids as there
  are templates
- **AND** the new rows SHALL have names ending with the `(2)` suffix

#### Scenario: Empty-state button visibility

- **GIVEN** the encounter list is empty AND there is no search query
  AND `statusFilter === 'all'`
- **WHEN** the list page renders
- **THEN** the empty-state SHALL display both
  `"Create First Encounter"` AND `"Seed sample encounters"` buttons

#### Scenario: Empty-state button hidden under filters

- **GIVEN** the encounter list is empty AND a non-default search query
  is active (or `statusFilter !== 'all'`)
- **WHEN** the list page renders
- **THEN** the empty-state SHALL NOT display the
  `"Seed sample encounters"` button

#### Scenario: Mid-transaction failure rolls back

- **GIVEN** a database-level error injected on the second template
  insert
- **WHEN** `POST /api/encounters/seed-samples` runs
- **THEN** the response SHALL be
  `{ success: false, error: <string> }` with HTTP 500
- **AND** zero encounters SHALL be present in the database after the
  failed call (no partial seed)

### Requirement: One-Time Cleanup Script for Broken Drafts

The system SHALL provide a one-time CLI cleanup tool at
`scripts/cleanup-broken-encounters.ts` (Node-only via the `tsx` runner)
that classifies every encounter in the database into one of:

- `'abandoned-empty'` — `status === EncounterStatus.Draft` AND
  `playerForce === null/undefined` AND
  `opponentForce === null/undefined` AND
  `opForConfig === null/undefined`. These rows are deleted.
- `'orphaned-force-reference'` — at least one stored
  `playerForceId` / `opponentForceId` is non-null AND the
  corresponding `getForceById` lookup returns `null`. These rows are
  repaired in place via `EncounterRepository.clearForceReference`
  (NULLing the dangling slot).
- `'still-valid'` — anything else. Status MUST NOT be modified.

The script SHALL write the full classification manifest to
`simulation-reports/cleanup-encounters-<ISO>.json` BEFORE performing
any deletes. The manifest SHALL contain every encounter (full row
plus the classification verdict and a `classificationReason` string)
so the operator can audit what changed before re-running.

The script SHALL gate deletion to encounters whose status is `Draft`
even when the row otherwise classifies as `'abandoned-empty'`. Rows
with status `Launched` or `Completed` SHALL be reclassified as
`'still-valid'` with a reason explaining the status gate.

The script SHALL be idempotent — re-running on a database that no
longer contains any abandoned-empty rows SHALL still write a manifest
classifying every encounter, but the `deletedIds` array SHALL be
empty.

The script SHALL accept two CLI flags:

- `--manifest-only` — write the manifest but skip all deletes and
  repairs. Used for pre-flight audits.
- `--cwd <path>` — override the working directory for the manifest
  output (used by tests).

#### Scenario: Manifest written before any DELETE

- **GIVEN** a database with 5 encounters (2 abandoned-empty,
  2 orphaned, 1 still-valid)
- **WHEN** the cleanup script runs without flags
- **THEN** the file `simulation-reports/cleanup-encounters-<ISO>.json`
  SHALL exist before any DELETE statement is executed
- **AND** the file SHALL contain 5 manifest entries with the correct
  classification for each
- **AND** the script SHALL return
  `{ deletedIds: <2 ids>, repairedIds: <2 ids>, retainedIds: <1 id> }`

#### Scenario: Idempotent re-run on cleaned database

- **GIVEN** the cleanup script has already been run once and there
  are no abandoned-empty rows remaining
- **WHEN** the cleanup script is run a second time
- **THEN** a new manifest file SHALL be written with the new ISO
  suffix
- **AND** `deletedIds` SHALL be an empty array

#### Scenario: manifest-only flag skips deletes

- **GIVEN** the database has 2 abandoned-empty encounters
- **WHEN** the cleanup script runs with `--manifest-only`
- **THEN** the manifest SHALL be written
- **AND** `deletedIds` SHALL be an empty array
- **AND** all encounters SHALL still be present in the database

#### Scenario: Status-gated deletion preserves Launched and Completed rows

- **GIVEN** an encounter `E` that classifies as `'abandoned-empty'`
  by content BUT has status `EncounterStatus.Launched`
- **WHEN** the cleanup script runs
- **THEN** `E` SHALL NOT be deleted
- **AND** the manifest SHALL classify `E` as `'still-valid'` with a
  reason mentioning the status gate

#### Scenario: Orphan rows repaired in place

- **GIVEN** an encounter `E` whose stored `playerForceId` is `F` AND
  `getForceById(F)` returns `null`
- **WHEN** the cleanup script runs
- **THEN** `E` SHALL be reclassified as `'orphaned-force-reference'`
- **AND** `E.playerForce` SHALL be set to `null` via
  `clearForceReference('F')`
- **AND** `E` SHALL remain present in the database

### Requirement: Encounter Detail Watch Replay Link

The encounter detail page SHALL render a "Watch Replay" navigation control linking to `/gameplay/games/<gameSessionId>/replay` whenever the loaded `IEncounter` has a populated `gameSessionId` (i.e. the encounter has been launched and `EncounterRepository.linkSession` has stamped the launched session id onto the row). The page module is at `src/pages/gameplay/encounters/[id].tsx`. The control SHALL be hidden when `gameSessionId` is `undefined`.

The control SHALL be implemented as a button that uses the
existing `Button` component from `@/components/ui` for styling
parity with the surrounding `EncounterActionsFooter`. The button
SHALL invoke `router.push('/gameplay/games/' + gameSessionId +
'/replay')` on click — it SHALL NOT use a raw `<a href>` because
the navigation needs to flow through Next.js's client-side router
to preserve the encounter store state for back-navigation.

The button SHALL be discoverable on the page without scrolling
past the existing forces / map / validation cards. The placement
SHALL be co-located with the existing encounter action surfaces
(`EncounterActionsFooter`) so the user finds replay-related
actions in the same visual region as launch / quick-resolve / delete.

The button label SHALL be the literal text `"Watch Replay"`. The
button SHALL carry a `data-testid` of `'encounter-watch-replay-link'`
so test specs can target it deterministically.

#### Scenario: Launched encounter with gameSessionId shows the link

- **GIVEN** an encounter loaded into the detail page with
  `status: EncounterStatus.Launched` and
  `gameSessionId: 'session-abc-123'`
- **WHEN** the page mounts
- **THEN** a button labelled `"Watch Replay"` SHALL be visible
- **AND** the button SHALL carry the test id
  `'encounter-watch-replay-link'`

#### Scenario: Draft encounter without gameSessionId hides the link

- **GIVEN** an encounter loaded into the detail page with
  `status: EncounterStatus.Draft` and `gameSessionId: undefined`
- **WHEN** the page mounts
- **THEN** no button with the test id
  `'encounter-watch-replay-link'` SHALL be present in the
  rendered DOM

#### Scenario: Click navigates to the replay route

- **GIVEN** the Watch Replay button is visible for an encounter
  with `gameSessionId: 'session-abc-123'`
- **WHEN** the user clicks the button
- **THEN** `router.push` SHALL be called with the literal
  string `'/gameplay/games/session-abc-123/replay'`
- **AND** the call SHALL go through `next/router`, not a raw
  `<a href>` browser navigation

#### Scenario: Button hides immediately when encounter is unlaunched

- **GIVEN** an encounter that was previously launched and then
  had its `gameSessionId` cleared (e.g. a test scenario or a
  future un-launch flow)
- **WHEN** the page re-renders with `gameSessionId: undefined`
- **THEN** the Watch Replay button SHALL no longer be visible
- **AND** the page SHALL NOT throw or warn about a missing
  `gameSessionId`

### Requirement: Explicit Restart and Visible Launch Refusal
Only explicit pre-battle force or skirmish launch intent SHALL replace a Launched encounter's linked session. Completion and replay persistence SHALL reject an abandoned session after that replacement. Every pre-battle launch refusal SHALL display a visible error and restore the launch control to its enabled state. Manual same-seed restarts of a still-Launched encounter SHALL retain their same-encounter proof. Completed auto-resolve reproducibility runs SHALL use two fresh encounters prepared from identical battle inputs before either run; the second run SHALL preserve the first Completed encounter's session link and saved history. Matching-session retries SHALL remain idempotent, and Completed SHALL remain terminal.

#### Scenario: Explicit restart abandons the prior session
- **GIVEN** an encounter launched with game A
- **WHEN** pre-battle explicitly launches game B
- **THEN** the persisted link SHALL atomically become B
- **AND** completion or replay submission for A SHALL be refused
- **AND** matching terminal completion for B SHALL succeed

#### Scenario: Implicit reassignment is refused
- **GIVEN** a Launched encounter linked to A
- **WHEN** a caller links B without explicit pre-battle restart intent
- **THEN** the operation SHALL fail without changing A

#### Scenario: Completed encounters remain terminal
- **GIVEN** a Completed encounter
- **WHEN** a caller supplies explicit restart intent
- **THEN** launch SHALL be refused and the stored link SHALL remain unchanged

#### Scenario: Launch refusal is visible and retryable
- **GIVEN** the pre-battle page and an enabled launch button
- **WHEN** the session-link request is refused
- **THEN** an inline alert SHALL display the refusal
- **AND** the button SHALL become enabled again without navigation

#### Scenario: Completed auto-resolve comparisons preserve the first history
- **GIVEN** two fresh encounters prepared before either launch with identical unit selections, pilot stats, forces, map and deployment, rules, turn limit and seed
- **WHEN** each encounter is auto-resolved through an independent pre-battle page load
- **THEN** their encounter IDs and session IDs SHALL be distinct
- **AND** their persisted seeds and battle inputs SHALL match, allowing only identity and presentation metadata to differ
- **AND** their winners, turn counts and event counts SHALL match without a fixed seed-to-outcome golden
- **AND** the first encounter SHALL remain Completed with its original session link and saved history unchanged after the second run

### Requirement: Guarded Encounter Lifecycle Writes

The encounter repository SHALL allow transitions between Draft and Ready, from either to Launched, and from Launched to Completed. Completed has no outgoing transitions. The force-deletion exception SHALL allow Launched to Draft only when both force slots have been cleared and the encounter has no stored match. This transition SHALL clear session linkage. Deleting a Launched encounter SHALL be refused. Missing rows and invalid transitions SHALL fail without mutations. Repeated linking or completion for the same session SHALL be idempotent. An explicit pre-battle restart SHALL be allowed to replace a Launched encounter's session linkage atomically. Default link operations SHALL continue refusing reassignment.

#### Scenario: Terminal state cannot reopen

- **GIVEN** a Completed encounter linked to game A
- **WHEN** a caller tries to launch game B or edit its configuration
- **THEN** the operation SHALL fail and preserve the stored row

#### Scenario: Cascade removes both force slots

- **GIVEN** a Launched encounter with no stored match whose last force is deleted
- **WHEN** the cascade recalculates its lifecycle
- **THEN** it SHALL become Draft and gameSessionId SHALL be cleared

#### Scenario: Cascade spares a stored campaign battle

- **GIVEN** a Launched encounter whose ordinary campaign launch stored its opening
- **WHEN** both of its forces are deleted
- **THEN** it SHALL stay Launched with the same gameSessionId and the same stored opening
- **AND** deleting it SHALL be refused while it remains Launched
- **AND** the linked session's matching terminal history SHALL still complete it, after which it can be deleted

### Requirement: Local Encounter Session Linkage
Local skirmish, interactive, spectator and auto launches SHALL link the actual session as Launched before exposing it to gameplay navigation. A failed link SHALL prevent publication/navigation. Clones SHALL receive fresh status and no game linkage; template application SHALL not reopen terminal encounters.

#### Scenario: Skirmish records its session
- **GIVEN** an editable encounter and valid picked units
- **WHEN** the skirmish launches
- **THEN** the persisted encounter SHALL be Launched and linked to the actual session

### Requirement: Matching Terminal Encounter Completion
The server SHALL complete only the linked game whose event log starts with GameCreated carrying the encounter ID, contains events for that game, and ends with GameEnded. Replay first-persist and dedup retries SHALL invoke the same completion operation. Local auto-resolve SHALL complete without waiting for a gameplay-page mount. Unlinked simulations SHALL not write encounter state.

#### Scenario: Replay retry completes the linked encounter
- **GIVEN** the replay is already persisted and its encounter remains Launched with the matching game ID
- **WHEN** the terminal replay is submitted again
- **THEN** the encounter SHALL become Completed without another replay write

#### Scenario: Unfinished or mismatched history
- **GIVEN** a Launched encounter linked to game A
- **WHEN** submitted history has no terminal event or identifies another game or encounter
- **THEN** the operation SHALL fail without replay persistence or encounter mutation

### Requirement: Read-only Legacy Encounter Audit
Existing encounters SHALL remain unchanged on reads, including inconsistent status/linkage combinations. Cleanup guidance SHALL use read-only queries and SHALL require review before any future remediation. This change SHALL introduce no migration or automatic repair.

#### Scenario: Legacy inconsistent row is read
- **GIVEN** a Draft encounter retaining an old gameSessionId
- **WHEN** it is read
- **THEN** its status and linkage SHALL remain unchanged

### Requirement: Encounter Mutation Refresh Outcome

Encounter store actions that reload the encounter list after a successful mutation SHALL return their existing failure value if that reload fails. This applies to creation, update, deletion, force assignment and clearing, template application, sample seeding, cloning, launch, session linking, and session completion. The store SHALL retain cached encounter data, clear loading, and store an error that explicitly states the change was saved but the list could not be refreshed and instructs the user to reload. The error SHALL preserve the reload failure detail. These actions SHALL NOT retry the server mutation automatically.

#### Scenario: Created encounter cannot be refreshed

- **GIVEN** the creation request succeeds and returns an encounter ID
- **WHEN** the list reload fails with an HTTP, network, or JSON error
- **THEN** createEncounter SHALL return null
- **AND** the error SHALL say "Encounter saved, but the list could not be refreshed. Reload to see it."
- **AND** the error SHALL include the reload failure detail
- **AND** the mutation SHALL be sent exactly once

#### Scenario: Other saved mutations cannot be refreshed

- **GIVEN** any other affected encounter mutation succeeds
- **WHEN** the list reload fails
- **THEN** the action SHALL return false, or null for ID/list-returning actions
- **AND** the store SHALL show the saved-change refresh error with loading cleared and cached encounter data retained
- **AND** deletion SHALL retain its existing selected-encounter clearing behavior

#### Scenario: Reload succeeds

- **GIVEN** an affected encounter mutation succeeds
- **WHEN** the subsequent list reload succeeds, including an empty list
- **THEN** the action SHALL return its existing success value and update the cached list with no error

#### Scenario: Mutation is rejected

- **GIVEN** the server rejects an encounter mutation
- **WHEN** the store handles the response
- **THEN** it SHALL return the existing failure value without reloading
- **AND** it SHALL preserve the mutation error without saying the change was saved

#### Scenario: Standalone loading fails

- **GIVEN** a caller loads the encounter list without a preceding mutation
- **WHEN** that load fails
- **THEN** the loader SHALL resolve without rejecting and retain its existing error behavior
- **AND** the error SHALL NOT claim a saved change

### Requirement: Single In-Flight Pre-Battle Launch

Force-based interactive, spectator, auto-resolve, and unit-picker skirmish launches SHALL accept at most one launch per mounted hook while session preparation or navigation is pending. Successful launches SHALL preserve explicit restart linkage and existing publication order. A failed or cancelled navigation SHALL release busy state and show an error through the existing launch error surface, allowing retry. Existing recovery, link, and completion refusal messages SHALL remain unchanged.

#### Scenario: Repeated clicks during preparation and navigation

- **GIVEN** a pre-battle launch is preparing a session or awaiting navigation
- **WHEN** the launch handler is called again
- **THEN** no second preparation, encounter linkage, session publication, or navigation SHALL occur

#### Scenario: Navigation failure allows retry

- **GIVEN** a prepared launch whose navigation rejects or returns false
- **WHEN** navigation settles
- **THEN** the existing error toast SHALL report failure and busy state SHALL clear
- **AND** a subsequent explicit launch attempt SHALL be accepted

### Requirement: Session-Scoped Completion Persistence

The mounted game-session page SHALL track match-log and encounter-replay persistence independently by session ID. Each eligible session SHALL receive one attempt per persistence channel during that page mount. Failure SHALL be recorded separately from success and SHALL show an error toast without blocking victory navigation or automatically retrying on rerender. Completion persistence SHALL remain disabled for non-completed or demo sessions.

#### Scenario: Two games on one mounted page

- **GIVEN** completed session A has persisted on the mounted game page
- **WHEN** completed session B is loaded without unmounting the page
- **THEN** B's match log and encounter replay SHALL each receive their own attempt
- **AND** revisiting A SHALL not submit A again during the same mount

#### Scenario: Previous session completes asynchronously

- **GIVEN** session A's persistence remains pending when the page switches to B
- **WHEN** A's request settles
- **THEN** it SHALL update only A's persistence status and SHALL not suppress B's attempt

#### Scenario: Failed persistence remains visible

- **GIVEN** a match-log or encounter-replay attempt fails, including module-loading or transport failure
- **WHEN** the failure settles, even after navigation to victory
- **THEN** an error toast SHALL identify the failed save
- **AND** rerendering SHALL not silently mark it successful or create an automatic retry loop

### Requirement: Guarded solo battle creation

A solo development preview SHALL bind the effective values and pinned version in canonical key order separately from roster and scenario checks. The service SHALL authenticate, check existing launch identity first, and resolve a fresh selection and campaign snapshot under the final write guard. It SHALL record a fingerprint of the accepted request, the actual match and its encounter linkage. Only a matching terminal result SHALL complete the encounter.

#### Scenario: Launch races a settings change

- **WHEN** an edit wins before a fresh launch with an obsolete review
- **THEN** the launch fails with the current review and no match is created
- **AND** unrelated saves do not change the settings digest

#### Scenario: The original launch already committed

- **WHEN** the owner retries the exact launch after another rules change
- **THEN** the same playable match and original rules are returned and a changed request is refused

#### Scenario: A ready unit deploys for the first time

- **WHEN** a roster unit has no saved combat state and its authoritative readiness is Ready
- **THEN** its opening condition comes from its assigned construction, with full armor, structure and mounted ammunition bins, zero heat and the assigned pilot's current wounds
- **AND** a damaged unit missing its condition is refused

#### Scenario: A second launch competes for the same deployment

- **WHEN** an encounter lacks a source binding to the selected campaign, mission and scenario, or its scenario, roster unit or pilot is already deployed in that campaign
- **THEN** launch fails without linking a match
- **AND** a completed match releases its deployment while retaining the original identities

#### Scenario: An opponent uses a campaign identity

- **WHEN** the opposing force claims a campaign unit or a pilot on the campaign roster, including a reserve pilot
- **THEN** the service refuses the deployment before linking an encounter
- **AND** pilots on either side of an active battle remain unavailable for another deployment in the same campaign

### Requirement: Solo review and withdrawal

For an enrolled workspace the source SHALL require the same open review before and after launch preparation. The deployment SHALL bind the selected roster instances and pilots, the scenario, and an equal number of canonical opponents. The offer, map, turn limit, effective rules and opposing force SHALL be reviewable before launch. A changed deployment SHALL require withdrawal and a fresh review.

#### Scenario: A review closes during preparation

- **WHEN** another request cancels the review while preparation is running
- **THEN** the pending launch fails without creating or linking a match
- **AND** calling the headless launch service cannot bypass this check

#### Scenario: Withdrawal with shared vault records

- **WHEN** the owner cancels an unlaunched review
- **THEN** the service releases the pending mission and closes the review in one transaction
- **AND** only staging still matching the stored server fingerprints and free of surviving references may be deleted
- **AND** an edited encounter retained with the exact unlaunched binding loses that binding

#### Scenario: Missing proof or a launched match

- **WHEN** a review lacks staging evidence
- **THEN** withdrawal preserves its vault records
- **AND** a launched operation cannot be withdrawn, even after combat ends

### Requirement: Encounter preparation and return

Quick Sim and Pre-Battle SHALL use the same encounter preparation and retain the campaign and mission carried by the route. A preview SHALL NOT start or save a battle. The source SHALL check campaign launch settings against its own saved selection.

#### Scenario: A linked preview returns to setup

- **WHEN** the player follows a back link or breadcrumb from preview or setup
- **THEN** the entire encounter ID occupies one path segment and the campaign and mission survive
- **AND** a standalone route acquires no campaign merely by returning

#### Scenario: A map edit is saved but cannot be refreshed

- **WHEN** the edit succeeds and loading the latest encounters fails
- **THEN** the player sees the refresh error and cannot launch or edit stale settings
- **AND** reloading reads the saved encounter without submitting the edit again

#### Scenario: Launch was accepted before a local failure

- **WHEN** setup offers a retry for an unfinished launch
- **THEN** the retry uses the original battle and settings and prevents a replacement launch
