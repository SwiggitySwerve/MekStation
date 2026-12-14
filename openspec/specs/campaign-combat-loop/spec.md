# campaign-combat-loop Specification

## Purpose

Defines the campaign combat loop: generated scenarios become launchable encounters, campaign-linked launches carry the selected roster, outcomes are enqueued and applied once with pilot attribution, and post-battle repair, salvage and medical state are projected into the campaign inventory.

## Requirements
### Requirement: Frozen Post-Battle Inventory Schema

The system SHALL define a frozen, fully read-only `ICampaignInventory` with `repairBay`, `salvageBay`, `medicalBay`, and `summary`; consuming UI changes MUST NOT alter it. Every `IRepairBayItem` field SHALL derive from `IRepairTicket` and every `ISalvageBayItem` field from `ISalvageCandidate`.

#### Scenario: Inventory carries the three bays and a summary

- **THEN** the inventory has the three bays and a summary, all read-only

#### Scenario: Bay items project from existing engine types

- **THEN** bay items derive entirely from the engine ticket and candidate types

### Requirement: Scenario-Event to Encounter Bridge

A bridge processor, running after `scenarioGenerationProcessor`, SHALL persist one launchable `IEncounter` per `scenario_generated` event, with `campaignMeta` {`campaignId`, `contractId`, `scenarioId`}. `buildEncounterFromScenario` SHALL BV-match the OpFor to `opForBV`, derive victory conditions from `scenarioType`, and derive map config from scenario conditions.

#### Scenario: A generated scenario becomes a launchable encounter

- **THEN** event (S, C) persists an encounter carrying campaign, contract C, and scenario S

#### Scenario: Encounter is built from scenario data and the contract

- **THEN** OpFor, victory conditions, and map follow `opForBV`, `scenarioType`, and conditions

#### Scenario: Bridge runs after scenario generation

- **THEN** scenario generation runs before the bridge

### Requirement: Scenario Bridge Idempotency

The system SHALL bridge each `scenarioId` at most once.

#### Scenario: A re-run does not duplicate the encounter

- **THEN** re-running a day with the same event creates no second encounter, and `campaign.bridgedScenarioIds` holds S once

### Requirement: Campaign-Linked Encounter Launch

The system SHALL launch a campaign-generated encounter into a `GameSession` stamped with `campaignId`, `contractId`, and `scenarioId`. The player force SHALL contain every roster unit selected at mission launch with its exact admitted `unitRef`, explicit source, and assigned pilot's `pilotRef`; the opponent force SHALL have the same unit count as the fielded player force. Browser launch admits canonical units and supported server-saved biped custom units in the ready custom combat catalog (see mission-contracts, custom-unit-combat). Unknown, unavailable, mismatched, or unsupported references SHALL block launch with a per-unit reason before any force, encounter, or session mutation, with no fallback substitution.

These roster, sizing, and rejection guarantees SHALL hold for both browser fetch and an in-process fetch over the same handler modules. Headless fast-forward SHALL stay canonical-only, rejecting custom sources before materialization. Transport parity proves roster linkage, admission, and sizing only: the materializer REST path uses a fixed radius-8, clear-terrain, north/south, destroy-all configuration, so fast-forward battles are campaign-linkage-faithful but SHALL NOT be treated as scenario-composition-faithful.

#### Scenario: Launching a generated encounter creates a linked session

- **THEN** launching the encounter for (C, K, S) creates a session from its launch snapshot carrying C, K, S

#### Scenario: Full mission selection reaches the player force

- **THEN** four ready canonical units with pilots produce four assignments with their `unitRef`s and `pilotRef`s, and four session units whose pilots resolve (no "Unknown Pilot")

#### Scenario: Opponent force is sized to the player deployment

- **THEN** N fielded player units give N canonical opponents, selected deterministically from a seed of campaign id + mission id (not encounter id, and not the bridge's BV-matched OpFor)

#### Scenario: Unresolvable roster unit blocks launch

- **THEN** an unadmitted reference blocks launch naming the unit and reason, creating nothing

#### Scenario: Materialization contract holds under an in-process fetch implementation

- **GIVEN** headless fast-forward through an in-process fetch backed by the real `/api/forces` and `/api/encounters` handlers
- **THEN** N assignments keep `unitRef` and `pilotRef`, the opponent has N units, and any unit without a resolvable canonical `unitRef` (including custom) blocks with a per-unit reason
- **AND** neither the browser custom-catalog exception nor scenario-derived OpFor, victory, or map configuration is implied

### Requirement: Automatic Outcome Enqueue

On `CombatOutcomeReady`, the system SHALL append a campaign-linked session's outcome to that campaign's `pendingBattleOutcomes`, ignore unlinked sessions, and drop a duplicate `matchId`.

#### Scenario: Campaign-linked completion enqueues the outcome

- **THEN** campaign C's outcome is appended

#### Scenario: Standalone skirmish is ignored

- **THEN** no campaign's queue changes

#### Scenario: Duplicate outcome is dropped

- **THEN** a second outcome with the same `matchId` changes nothing

### Requirement: Post-Battle Inventory Projection

After `postBattleProcessor`, `salvageProcessor`, and `repairQueueBuilderProcessor`, the system SHALL project `ICampaignInventory`: active repair tickets (excluding completed and cancelled) as `IRepairBayItem`, salvage candidates as `ISalvageBayItem`, injured pilots as `IMedicalBayItem`, and an accurate `summary` of counts and totals.

#### Scenario: Projection reflects post-battle state

- **THEN** each bay lists its items and the summary matches

#### Scenario: Empty campaign yields an empty inventory

- **THEN** no battles gives empty bays and zero summary

#### Scenario: Projection runs after battle effects

- **THEN** the projection runs strictly after the three battle-effect processors

### Requirement: Launched Campaign Sessions Start Battle-Ready

A campaign-launched session SHALL start every deployed unit at full armor and structure from its canonical definition or immutable custom combat snapshot, and leaving Initiative SHALL NOT produce a terminal outcome unless combat, withdrawal, or concession events justify it.

#### Scenario: Fresh campaign battle survives the initiative roll

- **THEN** a fresh 4-vs-4 mission advances from Initiative to Movement with all eight units alive at full values and no terminal outcome

#### Scenario: Terminal outcomes require justifying events

- **THEN** every terminal outcome is preceded in the log by the combat, withdrawal, or concession events that produced it

### Requirement: Engine-Derived Outcome Pilot Attribution

Unit combat deltas from a completed session SHALL carry the session unit's `pilotRef` alongside its session-scoped unit id. Outcome application SHALL resolve roster entries and vault pilots by that `pilotRef`, falling back to the unit id only when it is absent (old outcomes, fixtures). Kill attribution SHALL still look up the session unit id in the after-action report's per-unit rows. An unresolvable `pilotRef` (opponents, NPC or statblock crews) SHALL skip pilot updates with a logged warning without failing the outcome. Session unit ids (side–slot–unitRef composites) SHALL NOT be treated as roster pilot ids, and no test SHALL rig pilot ids to that shape.

#### Scenario: An engine-derived outcome grants XP to the assigned pilot

- **THEN** each assigned pilot is resolved by `pilotRef` and gets XP, mission count, and kills

#### Scenario: Outcomes without pilot linkage keep the legacy resolution

- **THEN** deltas without `pilotRef` resolve by unit id

#### Scenario: Unresolvable pilot linkage skips without failing

- **THEN** that delta's pilot updates are skipped with a warning and the rest applies

### Requirement: Campaign Battle Ledger Hydration

Campaign activation and browser rehydration SHALL restore battle queues,
processed IDs, and available reviewed timestamps from the incoming campaign.
State for the same campaign SHALL be merged by match ID, with applied outcomes
excluded from the pending queue. Activating a different campaign SHALL replace
the old campaign's ledgers. Activation SHALL clear transient application errors.
Reviewed status alone SHALL NOT count as application.

#### Scenario: Server-loaded battle is republished

- **GIVEN** a server campaign containing an applied battle ID
- **WHEN** the campaign is activated, the outcome is republished, and a day advances
- **THEN** the ID SHALL remain applied and its effects SHALL NOT run again

#### Scenario: Switching campaigns isolates battle state

- **GIVEN** campaign A has pending, processed, reviewed, and error state
- **WHEN** campaign B is created or activated
- **THEN** A's state SHALL NOT be attached to B
- **AND** loading A again SHALL restore A's persisted battle state

#### Scenario: Same-campaign copies contain different battle records

- **GIVEN** the store and incoming campaign have different records for the same campaign
- **WHEN** the incoming campaign is activated
- **THEN** the pending and applied records SHALL be merged by match ID
- **AND** an applied ID SHALL NOT remain pending

### Requirement: Shared Applied Outcome Guard

Enqueue, retry, and review SHALL use the union of the active store and campaign
applied ledgers to prevent repeated application. Reviewing an unapplied outcome
SHALL NOT add it to the applied ledger.

#### Scenario: Either ledger records application

- **GIVEN** either the store or embedded campaign records battle M as applied
- **WHEN** enqueue, retry, or review attempts to apply M
- **THEN** M's battle effects SHALL NOT be applied again

### Requirement: Persisted Salvage Idempotency

A persisted salvage allocation marked processed SHALL prevent salvage
regeneration even when the transient reported-battle ledger is absent.

#### Scenario: Salvage survives a serialization round trip

- **GIVEN** a processed allocation survives save and load without the reported-ID ledger
- **WHEN** the same outcome reaches salvage processing again
- **THEN** the existing allocation and player decisions SHALL remain unchanged

### Requirement: Partial Battle Application Errors

Per-unit application errors SHALL reach the existing day-event, store-error,
and review surfaces. An outcome whose other effects have committed SHALL remain
applied and SHALL NOT be offered for whole-outcome reapplication. This change
SHALL preserve existing event payload shapes.

#### Scenario: One unit fails while the battle otherwise commits

- **GIVEN** a per-unit delta fails while other battle effects commit
- **WHEN** day advancement or manual application completes
- **THEN** the unit error SHALL be visible with its match ID
- **AND** enqueue, retry, and review SHALL NOT repeat the committed effects

### Requirement: Active Campaign Repair Projection
Campaign bay rows, repair summaries, dashboard depth and mission repair warnings SHALL count only active repair work. Completed, cancelled and projected done tickets SHALL NOT count as outstanding work. Canonical tickets SHALL override stale saved repair projections when present.

#### Scenario: Completed repairs disappear from outstanding work
- **GIVEN** a campaign containing both active and terminal tickets
- **WHEN** its bay, dashboard and readiness are projected
- **THEN** only active tickets SHALL contribute repair rows, hours, counts and warnings

#### Scenario: Old saved projection
- **GIVEN** canonical completed tickets and a stale cached repair projection
- **WHEN** the campaign bay selectors run
- **THEN** terminal tickets SHALL NOT reappear as outstanding work
