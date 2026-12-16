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

On `CombatOutcomeReady`, the browser campaign store SHALL append a campaign-linked session's outcome to that campaign's `pendingBattleOutcomes`, ignore unlinked sessions, and drop a duplicate `matchId`. The development solo source SHALL hold a completed operation for explicit settlement without publishing it to this browser queue.

#### Scenario: Campaign-linked completion enqueues the outcome

- **THEN** campaign C's outcome is appended

#### Scenario: Standalone skirmish is ignored

- **THEN** no campaign's queue changes

#### Scenario: Duplicate outcome is dropped

- **THEN** a second outcome with the same `matchId` changes nothing

#### Scenario: Solo completion awaits application

- **WHEN** a reviewed solo battle ends
- **THEN** the source offers the result for review and leaves its campaign effects unapplied until the owner requests settlement

### Requirement: Post-Battle Inventory Projection

After `postBattleProcessor`, `salvageProcessor`, and `repairQueueBuilderProcessor`, the system SHALL project `ICampaignInventory`: active repair tickets (excluding completed and cancelled) as `IRepairBayItem`, salvage candidates as `ISalvageBayItem`, injured pilots as `IMedicalBayItem`, and an accurate `summary` of counts and totals.

#### Scenario: Projection reflects post-battle state

- **THEN** each bay lists its items and the summary matches

#### Scenario: Empty campaign yields an empty inventory

- **THEN** no battles gives empty bays and zero summary

#### Scenario: Projection runs after battle effects

- **THEN** the projection runs strictly after the three battle-effect processors

### Requirement: Launched Campaign Sessions Start Battle-Ready

A fresh campaign unit SHALL start with full armor and structure from its admitted construction. A returning solo unit SHALL start with its verified remaining condition and retain its construction limits separately. A session SHALL require evidence of combat, withdrawal, concession or a reached configured turn limit before recording a terminal outcome.

#### Scenario: Fresh campaign battle survives the initiative roll

- **THEN** a fresh 4-vs-4 mission advances from Initiative to Movement with all eight units alive at full values and no terminal outcome

#### Scenario: Terminal outcomes require justifying events

- **THEN** the log justifies the terminal outcome through combat, withdrawal, concession or the recorded turn limit

#### Scenario: A survivor returns with damage

- **WHEN** a damaged survivor launches again without repairs
- **THEN** the opening preserves its saved armor, structure, heat, ammunition by bin and assigned pilot wounds

### Requirement: Engine-Derived Outcome Pilot Attribution

Unit combat deltas from a completed session SHALL carry the session unit's `pilotRef` alongside its session-scoped unit id. Outcome application SHALL resolve roster entries and vault pilots by that `pilotRef`, falling back to the unit id only when it is absent (old outcomes, fixtures). Kill attribution SHALL still look up the session unit id in the after-action report's per-unit rows. The browser processor SHALL skip an unresolvable `pilotRef` with a warning. Solo settlement SHALL require a matching roster and vault pilot for every deployed player unit and exclude opponents from player credit. Session unit ids (side–slot–unitRef composites) SHALL NOT be treated as roster pilot ids, and no test SHALL rig pilot ids to that shape.

#### Scenario: An engine-derived outcome grants XP to the assigned pilot

- **THEN** each assigned pilot is resolved by `pilotRef` and gets XP, mission count, and kills

#### Scenario: Outcomes without pilot linkage keep the legacy resolution

- **THEN** deltas without `pilotRef` resolve by unit id

#### Scenario: Unresolvable pilot linkage skips without failing

- **THEN** the browser processor skips that delta’s pilot updates with a warning and applies the rest

#### Scenario: A deployed solo pilot cannot be credited

- **WHEN** the assigned player pilot is missing or already has a conflicting career record
- **THEN** solo settlement refuses the entire application and keeps the battle available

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

### Requirement: One reviewed solo operation

An enrolled development campaign SHALL have at most one operation under review, in play or awaiting application. Preparing it SHALL verify the owner and campaign head, derive the offer from the campaign, check the selected force and pilot assignments, and persist the pending mission, deployment and review together. A refusal SHALL leave none of those changes.

#### Scenario: Assigning a reserve

- **WHEN** the owner seats an available reserve between operations
- **THEN** both sides of the assignment change together, the former pilot stays on the roster and both pilots keep their histories
- **AND** a pending operation prevents a different assignment

#### Scenario: Reopening the review

- **WHEN** an owner repeats an identical preparation while its review is open
- **THEN** the same deployment is available without duplicating a mission, encounter, force or pilot
- **AND** another operation or reuse of the command ID with different inputs is refused

#### Scenario: The selected force does not fit

- **WHEN** the formation or deployment zones cannot hold both sides
- **THEN** the player sees the constraint and no partial deployment is saved

### Requirement: Solo battle presentation and order preview

Solo Operations SHALL use disclosed session facts for the live board, unit list, orders, recent combat and replay. Displaying a design or quoting an order SHALL leave the recorded session, stored result and server decisions unchanged.

#### Scenario: Identify a stock unit on both sides

- **GIVEN** a session unit with an exact public stock design reference, no custom construction and no conflicting known mass
- **WHEN** the player reads its name or views its miniature
- **THEN** the presentation SHALL use the design name and preserve a distinct recorded name as a cue to tell copies apart
- **AND** a name equal to the unit ID or design reference SHALL add no suffix
- **AND** the miniature SHALL use recorded mass first, then the player's own adapted mass if available, then stock mass
- **AND** an unknown design, a custom construction or a mass conflict SHALL preserve the recorded identity without guessing a design from its ID
- **AND** this lookup SHALL neither reveal an opponent's private profile nor change the order of targets at equal distance

#### Scenario: Quote the whole move before sending it

- **GIVEN** a destination with a six-point path, a final turn worth three points and eight walking points available
- **WHEN** the player chooses the final facing
- **THEN** the panel SHALL quote nine of eight, explain the shortfall and disable Move Unit
- **AND** selecting a legal one-point turn instead SHALL quote seven and allow the order
- **AND** the preview SHALL use the committed movement validator with the player's available state and rules
- **AND** any other refusal SHALL withhold private details and the server SHALL still validate the order

#### Scenario: A limit is reached at the start of a turn

- **GIVEN** a solo battle configured to end when turn three begins
- **WHEN** the owner reviews deployment
- **THEN** the review SHALL explain that cutoff
- **AND** the running review SHALL label the current turn
- **AND** after completion the review and mission history SHALL identify the recorded ending turn without claiming three full turns of play

### Requirement: Atomic solo settlement

The local source SHALL derive the completed result from the authenticated saved battle, original deployment and current campaign. It SHALL commit the campaign ledger, condition, mission, pilot participation, wounds, experience, eligible awards, career records, contract payments, salvage allocation, repair tickets, any journal checkpoint, operation closure and a receipt in one transaction. A receipt SHALL identify the campaign and match, record the result and application time, and report affected units and pilots, payment, salvage value and new ticket count.

#### Scenario: An interrupted application

- **WHEN** a write fails after pilot credit begins but before the receipt commits
- **THEN** no consequence or receipt persists, the completed battle remains available and the owner can retry after reopening

#### Scenario: A lost reply

- **WHEN** the authorized owner applies a committed result again, including after another battle
- **THEN** the original receipt is returned without repeating any effect
- **AND** access is checked before returning that receipt

#### Scenario: Inconsistent evidence

- **WHEN** the stored match, owner, campaign, digest, receipt or applied ledger disagree during application
- **THEN** the source refuses the request without issuing replacement credit

#### Scenario: A casualty and an undeployed reserve

- **WHEN** a deployed pilot dies and the owner applies the outcome
- **THEN** the campaign records the casualty, the pilot career records the battle and survival result once, and the reserve receives no participation credit
- **AND** the roster and next deployment show the resulting availability

### Requirement: Settlement evidence on a copied battle

The rehearsal SHALL check the recorded deployment and the evidence that a suspended or completed solo battle needs for settlement. It SHALL distinguish a prepared operation from a launched battle and a settled result from a pending credit.

#### Scenario: An operation can be replayed but cannot settle

- **WHEN** a required review is missing, a launched roster construction is lost, a pilot cannot be read or an unsettled battle is already credited
- **THEN** the rehearsal reports the blocking identity or evidence problem
- **AND** a suspended battle with this problem is excluded from successful resumptions

#### Scenario: A career changes after settlement

- **WHEN** the stored receipt, owner, participants, result and applied battle agree
- **THEN** later removal of a pilot does not invalidate that settled history
- **AND** a receipt belonging to another owner cannot excuse a missing career check
