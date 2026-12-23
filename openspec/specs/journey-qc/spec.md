# journey-qc Specification

## Purpose
Defines repeatable journey-level QC for major MekStation user flows, including scenario catalogs, configurable run commands, evidence bundles, bug extraction, log search, validation graph lookup, and explicit known-gap accounting.

## Requirements

### Requirement: Required Journey Scenario Catalog

The system SHALL define a versioned journey scenario catalog for the required player journeys: `character-build`, `mek-build`, `combat-1v1`, `combat-4v4`, `contract-campaign`, `campaign-short`, and `campaign-long`. Each scenario entry MUST declare its supported tiers, execution mode, configurable parameters, required steps, expected terminal state, evidence assertions, and explicit known limitation references when applicable. Each scenario entry MUST also declare a `subsystems` facet: an array of gameplay-subsystem tags drawn from the closed six-tag vocabulary shared with the flow-audit registry (`navigation`, `combat`, `economy`, `maintenance`, `personnel`, `experience` — the same literal set; a guard test SHALL assert the catalog validator's allowed set and the flow registry's subsystem vocabulary are identical), with no duplicate members. The facet MAY be an explicitly authored empty array only for a journey whose surface lies outside the gameplay-subsystem taxonomy (construction journeys); the catalog validator SHALL reject a missing `subsystems` field, an unknown tag, or a duplicated tag, naming the journey id and the offending value. The catalog is the facet's single home: downstream surfaces (graph queries, lane tooling) SHALL resolve a journey's subsystems by joining the catalog, never by duplicating the facet into another registry.

#### Scenario: Catalog contains all required journeys
- **WHEN** the journey catalog validator runs
- **THEN** it confirms that all seven required journey IDs are present exactly once

#### Scenario: Catalog exposes BattleMech construction parameters
- **WHEN** the `mek-build` journey is validated
- **THEN** the scenario exposes era, unitTechBase, chassis, variant, weight class, and equipment-selection parameters needed to generate a repeatable BattleMech construction flow

#### Scenario: Subsystem facet is validated against the closed vocabulary
- **WHEN** the journey catalog validator runs against an entry whose `subsystems` field is missing, contains a tag outside the six-tag vocabulary, or contains a duplicate tag
- **THEN** validation fails naming the journey id and the offending value

#### Scenario: Facet vocabulary stays aligned with the flow registry
- **WHEN** the vocabulary guard test runs
- **THEN** it SHALL assert the catalog validator's allowed subsystem set equals the flow-audit registry's subsystem literal set
- **AND** a divergence in either direction SHALL fail the guard

### Requirement: Configurable Journey Command Surface
The system SHALL provide a single journey runner command that can execute one journey or all journeys with configurable major parameters. The command MUST support journey selection, tier, mode, seed, run count, run ID, evidence directory, dry-run, continue-on-error, failure severity gate options, and an opt-in gate that requires non-synthetic execution backing.

#### Scenario: Run one combat journey
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=combat-1v1 --seed=42 --player-units=1 --opponent-units=1`
- **THEN** the runner executes only the `combat-1v1` journey with the requested seed and unit counts

#### Scenario: Dry run produces a plan without execution
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=campaign-short --contracts=5 --dry-run`
- **THEN** the runner writes a resolved run plan and does not execute journey steps

#### Scenario: Strict backing gate rejects synthetic-only journey evidence
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=combat-1v1 --require-domain-backed`
- **THEN** the runner fails any required step that only has synthetic/catalog-backed execution evidence
- **AND** the evidence bundle records the missing non-synthetic backing as bug and log evidence

### Requirement: QC Validation Graph
The system SHALL define a versioned QC validation graph that maps top-level capabilities, main modules, submodules, journey scenarios, validation commands, evidence artifacts, structured diagnostic events, and known gaps. The graph MUST support on-demand lookup of which commands validate a given capability, module, submodule, or journey.

#### Scenario: Graph maps combat journey coverage
- **WHEN** the validation graph is queried for the combat module
- **THEN** it identifies the `combat-1v1` and `combat-4v4` journeys, their runnable commands, produced evidence artifacts, and related structured diagnostic events

#### Scenario: Graph validator rejects orphaned journey
- **WHEN** the validation graph references a journey ID that is not present in the journey scenario catalog
- **THEN** the graph validator fails and names the orphaned journey ID

### Requirement: QC Graph Query Command

The system SHALL provide a local command that queries the QC validation graph by capability, module, submodule, journey, command, known gap, or subsystem. Query output MUST include matched graph nodes, related validation commands, evidence artifacts, logging events, and gap references. A subsystem query MUST accept one tag from the closed six-tag gameplay-subsystem vocabulary, MUST resolve the matching journeys by joining the journey catalog's `subsystems` facet at query time (the validation graph data file carries no duplicate subsystem field), and MUST fail naming the six allowed tags when given an unknown tag.

#### Scenario: Query Mek build validation
- **WHEN** the user queries the QC validation graph for `mek-build`
- **THEN** the command returns the Mek build journey, related construction modules, runnable validation command, produced evidence, and logging events

#### Scenario: Query journeys by subsystem
- **WHEN** the user queries the QC validation graph with a subsystem tag (for example `economy`)
- **THEN** the command returns every journey whose catalog `subsystems` facet carries that tag, with each journey's graph nodes, validation commands, and evidence artifacts

#### Scenario: Unknown subsystem tag is rejected
- **WHEN** the user queries with a subsystem value outside the six-tag vocabulary
- **THEN** the command fails before querying
- **AND** the failure message names the six allowed tags

### Requirement: Deterministic Run Plan Materialization
The system SHALL materialize a run plan before executing journey steps. The run plan MUST include run ID, timestamp, selected journeys, tier, mode, seed, run count, evidence directory, resolved parameters, step list, and expected terminal states. Re-running with the same catalog version, seed, and parameters MUST produce equivalent generated inputs.

#### Scenario: Repeatable campaign input generation
- **WHEN** the user runs the `campaign-short` journey twice with the same seed and parameter set
- **THEN** generated contract order, selected opposing forces, and expected terminal state inputs are equivalent across both run plans

### Requirement: Journey Execution Proves Generated Sequences
The system SHALL verify that generated journey sequences are carried out, not merely generated. Each journey MUST assert the required terminal state and at least one domain or UI evidence point that proves the sequence completed. Each executed step MUST also record its execution backing, whether that backing is synthetic, and the backing evidence source so callers can distinguish catalog-shaped projections from domain-backed or UI-backed execution.

#### Scenario: Combat journey reaches a terminal state
- **WHEN** the `combat-4v4` journey finishes
- **THEN** the result records movement, attack, heat or resolution activity, and a combat terminal state for the generated encounter

#### Scenario: Campaign journey processes contract outcome
- **WHEN** the `contract-campaign` journey finishes
- **THEN** the result records contract selection, combat or outcome resolution, campaign state update, and objective or payment processing evidence

#### Scenario: Step result exposes execution backing
- **WHEN** a journey step writes evidence from a synthetic projection
- **THEN** the step result, structured diagnostic metadata, and generated artifact record `executionBacking` and `syntheticBacking`
- **AND** the run report summarizes synthetic-backed step counts

### Requirement: Journey Evidence Bundle
The system SHALL write each run to `.sisyphus/evidence/qc-journeys/<runId>/` by default. The evidence bundle MUST include `run-plan.json`, `result.json`, `system.ndjson`, `bugs.json`, `report.md`, stdout artifacts, stderr artifacts, generated inputs, and any browser or domain artifacts collected by executed steps. The evidence bundle MUST preserve execution backing metadata for every executed step so downstream bug triage can tell whether evidence came from a synthetic projection, a domain adapter, a browser adapter, or a hybrid adapter.

#### Scenario: Evidence bundle is complete after a failed step
- **WHEN** a journey step fails
- **THEN** the evidence bundle still contains the run plan, partial result, structured diagnostics, captured stdout/stderr, and bug candidates for the failure

#### Scenario: Evidence bundle preserves backing metadata
- **WHEN** a journey run completes
- **THEN** `result.json`, `system.ndjson`, and step artifacts expose the execution backing used for each executed step

### Requirement: Bug Candidate Extraction
The system SHALL extract bug candidates from journey failures, structured logs, Playwright or browser errors, invariant violations, missing terminal states, catalog misses, failed persistence, unprocessed campaign outcomes, fallback warnings, and missing required non-synthetic execution backing. Each bug candidate MUST include severity, journey ID, run ID, step ID when available, fingerprint, summary, evidence references, and affected module.

#### Scenario: Reporter filters medium-or-higher bugs
- **WHEN** the user runs `npm.cmd run qc:journeys:bugs -- --since=latest --min-severity=medium`
- **THEN** the reporter lists only bug candidates from the latest journey evidence whose severity is medium or higher

#### Scenario: Missing required backing becomes a bug
- **WHEN** a strict backing-required run encounters a synthetic-only required step
- **THEN** the bug reporter lists a missing non-synthetic backing candidate for that journey step

### Requirement: Structured Log Search
The system SHALL provide a local log-search command for journey evidence. The command MUST filter structured diagnostic logs by run ID, journey ID, step ID, level, service, event, fingerprint, and time window.

#### Scenario: Search warnings for latest run
- **WHEN** the user runs `npm.cmd run qc:logs -- --run-id=latest --level=warn,error`
- **THEN** the command returns warning and error diagnostic entries from the latest journey evidence

### Requirement: Known Gap Accounting
The system SHALL report unsupported mechanics, non-BattleMech exclusions, or implementation limitations as explicit gaps in journey results. Known gaps MUST NOT suppress failures unless the catalog marks the exact assertion as non-gating and links the gap reference.

#### Scenario: Unsupported mechanic remains visible
- **WHEN** a journey touches an unsupported combat mechanic
- **THEN** the run result records the unsupported mechanic as a gap and preserves any unrelated failed assertions as failures

### Requirement: Bug Triage Packets
The system SHALL include a triage packet on each journey bug candidate. The packet MUST include actor, action, stateBefore, stateAfter, ruleDecision, validationResult, warnings, failureCause, logFingerprints, and nextDebuggingHint fields when the source evidence provides them. The packet MUST use compact summaries and artifact references rather than unbounded domain object dumps.

#### Scenario: Failed journey step produces actionable bug packet
- **WHEN** a journey step fails during `qc:journeys`
- **THEN** `bugs.json` records the failing actor, action, state before/after summary, validation result, failure cause, related log fingerprint, and next debugging hint for that bug
- **AND** the text bug reporter displays the failure cause, action, validation result, and log fingerprint without requiring manual inspection of `system.ndjson`

#### Scenario: Bug reporter remains compatible with older evidence
- **WHEN** the bug reporter reads a bug candidate that does not contain a triage packet
- **THEN** it still lists the bug using the existing summary, fingerprint, and evidence references

### Requirement: Journey UI flow mapping validation
The journey QC validator SHALL verify that every required journey ID is represented by the gameplay UI flow registry and that every UI flow journey ID exists in the journey catalog and validation graph.

#### Scenario: Required journey lacks UI flow
- **WHEN** `npm.cmd run qc:journeys:validate` runs and a required journey ID is missing from the UI flow registry
- **THEN** validation fails and names the missing journey ID

#### Scenario: UI flow references unknown journey
- **WHEN** the UI flow registry references a journey ID that is not present in the journey scenario catalog
- **THEN** validation fails and names the unknown journey ID

### Requirement: Long Campaign Stability Gate
The journey QC system SHALL provide a dedicated long-campaign stability command that executes `campaign-long` with configurable seed, contract count, run count, run ID, and evidence directory. The command MUST enforce the `campaign-long` journey, MUST default to the extended tier and a 10-contract run, and MUST write a `stability-manifest.json` into the same evidence bundle as the journey run.

#### Scenario: Long campaign stability command completes
- **WHEN** the user runs `npm.cmd run qc:campaign-long:stability -- --seed=42 --contracts=10 --runs=2`
- **THEN** the command executes the `campaign-long` journey with the requested parameters
- **AND** the evidence bundle contains `run-plan.json`, `result.json`, `bugs.json`, `system.ndjson`, `report.md`, and `stability-manifest.json`
- **AND** the manifest records pass status when all attempts reach `campaign-sequence-complete`

#### Scenario: Contract count is bounded to the long campaign range
- **WHEN** the user runs the long-campaign stability command with a contract count below 6 or above 10
- **THEN** the command fails before claiming stability
- **AND** the failure message names the supported 6-10 contract range

### Requirement: Stable Campaign Evidence Digest
The long-campaign stability command SHALL compare deterministic campaign evidence across repeated attempts. The comparison MUST normalize volatile fields, including run ID, timestamps, generated IDs, and attempt numbers, before computing digests. Any unexplained digest mismatch MUST fail the command and MUST be recorded as drift in the stability manifest.

#### Scenario: Repeated attempts are stable
- **WHEN** `campaign-long` runs twice with the same seed and parameters
- **THEN** the manifest records a baseline digest and matching attempt digests for generated campaign sequence, campaign result, and campaign economy artifacts
- **AND** the manifest records no drift entries

#### Scenario: Drift becomes a bug candidate
- **WHEN** repeated `campaign-long` attempts produce different normalized digests for the same artifact role
- **THEN** the command fails
- **AND** `bugs.json` includes a medium-or-higher bug candidate naming the artifact role, affected attempts, digest mismatch, and stability manifest evidence reference

### Requirement: Long Campaign Save Round-Trip Evidence
The long-campaign stability command SHALL validate JSON save/load round trips for the run plan, result, and required campaign artifacts. Each round trip MUST parse the evidence file, serialize and parse it again, and compare canonical normalized digests. Round-trip mismatch or unreadable JSON MUST fail the command and MUST be recorded in the stability manifest.

#### Scenario: Required artifacts survive round trip
- **WHEN** the long-campaign stability command completes successfully
- **THEN** the stability manifest records passing round-trip checks for `run-plan.json`, `result.json`, `generated/campaign-sequence.json`, `artifacts/campaign-result.json`, and `artifacts/campaign-economy.json`

#### Scenario: Broken artifact save is reported
- **WHEN** a required long-campaign artifact cannot be parsed or does not match after canonical round trip
- **THEN** the command fails
- **AND** the stability manifest and `bugs.json` identify the broken artifact path and failure cause

### Requirement: Long Campaign Stability Logging
The long-campaign stability command SHALL write structured diagnostic logs for stability completion, detected drift, save round-trip failures, and UI flow linkage failures. Stability failure logs MUST be queryable through the existing journey log search command and MUST include a triage packet when converted into a bug candidate.

#### Scenario: Stability logs are searchable
- **WHEN** the long-campaign stability command detects drift
- **THEN** `system.ndjson` includes a `campaign.stability_drift_detected` entry
- **AND** `npm.cmd run qc:logs -- --event=campaign.stability_drift_detected` can return the entry from the latest evidence bundle

#### Scenario: Successful stability writes completion log
- **WHEN** the long-campaign stability command completes without drift or save round-trip failures
- **THEN** `system.ndjson` includes a non-blocking `campaign.stability_checked` entry that records the compared artifact roles and run count

### Requirement: Catalog-valid journey parameter overrides
The journey runner SHALL validate every provided parameter override against the selected journey catalog definition before writing execution evidence. Validation MUST reject malformed integer, boolean, enum, and string-list values; MUST enforce declared numeric minimum and maximum bounds; and MUST name the journey ID, parameter name, offending value, and expected constraint in the failure message.

#### Scenario: Invalid integer override is rejected
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=campaign-short --contracts=abc`
- **THEN** the command fails before claiming journey execution
- **AND** the failure message names `campaign-short`, `contracts`, `abc`, and the integer requirement

#### Scenario: Out-of-range integer override is rejected
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=campaign-short --contracts=1`
- **THEN** the command fails before claiming journey execution
- **AND** the failure message names `campaign-short`, `contracts`, `1`, and the minimum allowed value

#### Scenario: Invalid enum override is rejected
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=mek-build --unitTechBase=NOT_REAL`
- **THEN** the command fails before claiming journey execution
- **AND** the failure message names `mek-build`, `unitTechBase`, `NOT_REAL`, and the allowed enum values

#### Scenario: Unknown override is rejected
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=mek-build --unitTechBaseTypo=CLAN`
- **THEN** the command fails before claiming journey execution
- **AND** the failure message names `unitTechBaseTypo` as an unknown journey parameter for `mek-build`

#### Scenario: Valid overrides remain evidence inputs
- **WHEN** the user runs `npm.cmd run qc:journeys -- --journey=mek-build --era=3050 --unitTechBase=CLAN --weight-class=Heavy`
- **THEN** the command succeeds
- **AND** the resolved run plan and generated artifacts record `era` as integer `3050`, `unitTechBase` as `CLAN`, and `weight-class` as `Heavy`

### Requirement: Deduplicated journey bug packets
The journey QC runner SHALL collapse duplicate bug candidates that describe the same failed journey step and failure cause before writing `bugs.json`, `report.md`, or the bug-extraction diagnostic. Deduplication MUST preserve the highest severity candidate, all unique evidence references, all unique log fingerprints, and the most complete triage packet.

#### Scenario: Failed step produces one canonical bug
- **WHEN** a required `combat-1v1` step fails and the matching error diagnostic also contains triage metadata
- **THEN** `bugs.json` contains one bug candidate for that journey step and failure cause
- **AND** the bug candidate keeps the step failure summary, high severity, related `system.ndjson` fingerprint, and triage packet

#### Scenario: Log-only bug remains reportable
- **WHEN** an error diagnostic has no matching failed step result
- **THEN** the runner keeps a log-derived bug candidate with its log fingerprint and triage metadata when present

### Requirement: Readable journey bug reporter triage
The journey bug reporter SHALL display compact triage context for every bug candidate that includes a triage packet. The reporter output MUST include actor, action, state before summary, state after summary, rule decision, validation result, warning list when present, failure cause when present, next debugging hint when present, and log fingerprints when present.

#### Scenario: Reporter shows failure context without raw log inspection
- **WHEN** the user runs `npm.cmd run qc:journeys:bugs -- --since=latest --min-severity=medium` after an injected combat journey failure
- **THEN** the reporter shows the actor, action, state before summary, state after summary, rule decision, validation status, failure cause, next debugging hint, and log fingerprint for the canonical bug
- **AND** the user does not need to open `system.ndjson` to identify the failed step context

### Requirement: Long Campaign QC Protection Gate
The journey QC system SHALL protect the long-campaign stability lane with a dedicated metadata validator and global verification wiring. The validator MUST confirm that `verify:qc` runs `verify:qc:campaign-long`, that `verify:qc:campaign-long` runs both the metadata validator and the 10-contract, 2-run stability command, that the QC registry exposes a first-class `long-campaign-stability` surface with claim `campaign.long-stability`, that `campaign-long` catalog bounds are 6-10 contracts, that the gameplay UI flow points at the stability command, that validation graph nodes expose the stability and verification commands, and that stale OpenSpec active refs fail validation.

#### Scenario: Global QC includes long-campaign stability
- **WHEN** the operator runs `npm.cmd run verify:qc`
- **THEN** the global QC command runs `npm.cmd run verify:qc:campaign-long`
- **AND** `verify:qc:campaign-long` validates long-campaign metadata before running `qc:campaign-long:stability -- --seed=42 --contracts=10 --runs=2`

#### Scenario: Metadata validator catches orphaned coverage
- **WHEN** `npm.cmd run qc:campaign-long:validate` runs
- **THEN** it fails if the long-campaign registry surface, package script wiring, journey catalog bounds, UI flow command, validation graph nodes, source anchors, or active OpenSpec refs drift away from the long-campaign stability contract

#### Scenario: Catalog contract matches stability command
- **WHEN** the journey catalog is validated for `campaign-long`
- **THEN** the `contracts` parameter declares an integer minimum of 6 and maximum of 10
- **AND** the stability command still rejects values outside that range before claiming stability

### Requirement: Playable command screen E2E journeys
Journey QC SHALL include automated E2E journeys for combat command, campaign starmap logistics, mission readiness roster handoff, Mek stable to customizer return, GM intervention redaction, and campaign persistence reload. The mission-readiness roster handoff journey SHALL verify the deployment-validation surface up to and including the enabled launch control; the verification that encounter materialization actually receives the selected campaign roster SHALL be delivered by the roster materialization handoff trust anchor journey (see "Roster Materialization Handoff Trust Anchor Journey"), which crosses the launch boundary that the readiness/customizer journey stops at.

#### Scenario: Combat command journey validates preview and commit
- **WHEN** the combat command E2E journey runs
- **THEN** it SHALL select a unit, preview movement or attack, assert legal/illegal reasons, commit an action, and verify the committed state/log matches the preview

#### Scenario: Campaign logistics journey validates reload truth
- **WHEN** the campaign logistics E2E journey runs
- **THEN** it SHALL preview travel, commit travel, reload the campaign, and assert persisted location, date, finance, activity, and downstream state match the committed preview

#### Scenario: Readiness and customizer journey validates deployment handoff
- **WHEN** the readiness/customizer E2E journey runs
- **THEN** it SHALL select a mission roster, follow a blocker to stable or customizer, return to readiness, refresh validation, and verify the launch control becomes enabled for the selected campaign roster
- **AND** the verification that encounter materialization receives that selected roster SHALL be delivered by the roster materialization handoff trust anchor journey, which continues through the launch click this journey stops before

#### Scenario: GM redaction journey validates player and GM views
- **WHEN** the GM redaction E2E journey runs
- **THEN** it SHALL commit a GM intervention, assert the GM view shows private rationale and full diff, assert the player view shows only public net effect, and repeat after reload

### Requirement: Capture-Tolerant Walkthrough Steps

The UX walkthrough recorder SHALL provide a capture-tolerant step mode that records a step's screenshot, route, timing, and console/page errors even when the step's action or assertion fails, and MUST NOT rethrow the failure. A journey MUST be able to continue to subsequent steps after a capture-tolerant step records a failure, so a single broken screen does not abort the catalog of every screen after it. A capture-tolerant step that fails MUST mark its status as failed in the journey record so the failure remains visible in the run manifest and review artifacts.

#### Scenario: Soft step records failure and continues

- **GIVEN** a deep-play journey with a capture-tolerant step whose action throws
- **WHEN** the recorder executes that step
- **THEN** the step record SHALL capture a failure screenshot when one is obtainable, the failure message, and any console or page errors
- **AND** the recorder SHALL NOT rethrow, and the journey SHALL proceed to the next step

#### Scenario: Strict step still fails the journey

- **GIVEN** a journey step invoked in the existing strict (non-tolerant) mode whose action throws
- **WHEN** the recorder executes that step
- **THEN** the recorder SHALL record the failure evidence and SHALL rethrow so the strict step still fails the journey as before

### Requirement: Structured Journey Findings

The UX walkthrough recorder SHALL let a journey record structured findings, each with a stable finding id, a severity, a summary, and references to the step indices whose screenshots evidence the finding. Recorded findings MUST be written into the journey record and MUST be aggregated into the run manifest so a reviewer can map an observed blocker to the exact captured screenshots without reading the journey source.

#### Scenario: Finding maps a blocker to its evidence

- **WHEN** a deep-play journey observes a current blocker and records a finding referencing the steps that captured it
- **THEN** the journey record SHALL contain the finding with its id, severity, summary, and evidence step references
- **AND** the run manifest SHALL include that finding in an aggregated findings total

#### Scenario: A clean journey records no findings

- **WHEN** a deep-play journey completes without recording any finding
- **THEN** the journey record SHALL contain an empty findings collection
- **AND** the run manifest findings total for that journey SHALL be zero

### Requirement: Multi-Surface Journey Capture

The UX walkthrough recorder SHALL support capturing more than one browser page within a single journey record. The recorder MUST allow a journey to register additional named surfaces (for example a host client and a guest client), MUST buffer console and page errors per surface, and MUST let a step act on and screenshot a chosen surface. A multi-surface journey MUST produce one interleaved journey record whose step screenshots identify which surface each step captured.

#### Scenario: Two-client journey records both surfaces in one journey

- **GIVEN** a co-op journey with a registered host surface and guest surface
- **WHEN** the journey records host steps and guest steps
- **THEN** the single journey record SHALL contain the interleaved steps
- **AND** each step SHALL identify the surface it captured, and per-surface console/page errors SHALL attach to the steps taken on that surface

### Requirement: Per-Run REVIEW.md Skeleton

The UX walkthrough runner SHALL write a `REVIEW.md` skeleton into each per-run evidence directory alongside `manifest.json` and `index.html`. The skeleton MUST list every journey, its status, its steps, and its recorded findings, and MUST provide review placeholders for a human to complete. The skeleton MUST be generated after the journeys run so it reflects the run that just executed, including partial results when a journey did not finish cleanly.

#### Scenario: REVIEW.md skeleton reflects the run

- **WHEN** `npm run qc:ux-audit` completes a run
- **THEN** the per-run directory SHALL contain `REVIEW.md` listing each journey with its status, steps, and recorded findings
- **AND** each recorded finding SHALL appear in the skeleton with its id, severity, summary, and the screenshots that evidence it

#### Scenario: Skeleton is written even when a journey did not finish cleanly

- **WHEN** a deep-play journey records failures through capture-tolerant steps
- **THEN** the run SHALL still write `REVIEW.md` capturing that journey's partial steps and findings

### Requirement: Single-Player Campaign Deep-Play Journey

Journey QC SHALL include a capture-tolerant single-player campaign deep-play journey in the UX walkthrough audit. The journey SHALL create a campaign through the wizard, accept a contract, launch a mission, attempt manual battle control, walk the auto-resolve path, and sweep the campaign surfaces (missions, dashboard, finances, personnel, forces, mech bay, starmap) ending at Advance Day and a ledger check. The journey MUST record the current battle-handoff and manual-play blockers as findings and MUST NOT hard-assert outcomes that are currently broken.

#### Scenario: SP deep-play journey captures the manual-play attempt

- **WHEN** the single-player campaign deep-play journey reaches the battle surface and attempts unit selection and movement
- **THEN** the journey SHALL capture whatever state results, record a finding for any Initiative soft-lock or unhandled error it encounters, and continue to the auto-resolve path
- **AND** the journey SHALL NOT fail the run when the manual-play control is absent or errors

#### Scenario: SP deep-play journey sweeps campaign surfaces

- **WHEN** the single-player campaign deep-play journey runs after the mission attempt
- **THEN** the journey SHALL capture the missions, dashboard, finances, personnel, forces, mech bay, and starmap surfaces, and the Advance Day and ledger result
- **AND** a surface that crashes or errors SHALL be recorded as a finding rather than aborting the remaining sweep

### Requirement: Two-Client Multiplayer Deep-Play Journey

Journey QC SHALL include a capture-tolerant two-client deep-play journey in the UX walkthrough audit that uses two browser contexts as separate clients. The journey SHALL provision two vault identities, drive a co-op campaign create-and-join flow and the `/multiplayer` 1v1 create-and-join lobby flow, and capture the join outcome and lobby state on both clients. The journey MUST record the connection or handshake outcome as a finding and MUST NOT hard-assert a successful networked session, so it captures either the connected flow or a current failure. The guest read-only ledger observation MUST be hydration-aware: it SHALL wait for the guest player-only ledger view to become visible before reading each redaction sub-fact, and its reload-survival sub-fact SHALL distinguish a slow post-reload mount from a genuine guest-to-GM authority flip by also asserting the GM control-plane surface is absent — so a pre-hydration loading shell is never recorded as a redaction leak.

#### Scenario: Co-op journey captures host and guest join outcome

- **WHEN** the two-client journey creates a co-op campaign on the host client and joins with the room code on the guest client
- **THEN** the journey SHALL capture the host room code and the guest join outcome on both surfaces
- **AND** the journey SHALL record a finding describing the resulting connection state instead of failing the run

#### Scenario: Connected guest sees a read-only GM ledger

- **GIVEN** the two-client co-op journey where the guest client successfully joined the shared campaign
- **WHEN** the guest navigates directly to the campaign GM ledger route (`/gameplay/campaigns/<id>/gm-ledger`)
- **THEN** the journey SHALL capture the guest's ledger view and record a finding for whether it is read-only: public summaries present, no approve or preview controls, no GM-private fields
- **AND** before reading each redaction sub-fact the journey SHALL wait for the guest player-only ledger view to become visible within a bounded wait, so a pre-hydration loading shell (which stamps the same `page-title`) is not mistaken for an authority regression
- **AND** the reload-survival sub-fact SHALL be a conjunction of (a) the guest player-only view reappearing after reload within a bounded wait AND (b) the GM control-plane surface being ABSENT after reload, so a slow guest mount is distinguished from a real guest-to-GM authority flip
- **AND** this guest-ledger check SHALL be guarded on join success and SHALL be skipped (not failed) when the guest did not connect

#### Scenario: 1v1 lobby journey captures both clients

- **WHEN** the two-client journey mints a token and creates a `/multiplayer` match on the host and joins it on the guest
- **THEN** the journey SHALL capture the lobby state on both clients
- **AND** the journey SHALL record a finding when either client does not reach an occupied-seat lobby state

### Requirement: GM Surfaces Deep-Play Journey

Journey QC SHALL include a capture-tolerant GM surfaces deep-play journey in the UX walkthrough audit. The journey SHALL exercise the campaign GM ledger (generate a correction, approve the cascade, and capture the Player Action Log versus GM Ledger redaction split, including a conflict variant that blocks approval, and including a time-cascade correction whose preview is captured expanded to show the per-projected-day ordered summaries) and the `?gm=1` battle GM dock (Advance Phase preview, approve, and capture whether the engine phase actually changes). The journey SHALL record the engine phase before and after a GM tactical approval, SHALL document that GM mode is entered by the `?gm=1` / `?mode=gm` query param (no UI toggle exists), MUST record whether each GM intervention commits to engine or campaign state as a finding, and MUST NOT hard-assert commit behavior that is currently display-only.

#### Scenario: GM ledger journey captures the redaction split

- **WHEN** the GM surfaces journey generates a ledger correction and approves the cascade
- **THEN** the journey SHALL capture the approved result and the Player Action Log versus GM Ledger redaction split
- **AND** the conflict variant SHALL capture the blocked-approval state as evidence

#### Scenario: Time-cascade preview captures per-day summaries

- **WHEN** the GM surfaces journey generates a time-advance correction
- **THEN** the journey SHALL capture the correction preview expanded so the per-projected-day ordered summaries (one summary per projected day plus changed-state references) are visible in the screenshot

#### Scenario: GM battle dock journey records engine phase before and after

- **WHEN** the GM surfaces journey opens the battle with the `?gm=1` param, records the engine phase, previews Advance Phase, and approves it
- **THEN** the journey SHALL capture the surface state and record the engine phase before and after approval
- **AND** the journey SHALL record a finding stating whether the engine phase actually changed versus only the turn-rail display, and SHALL document the query-param entry it used
- **AND** the journey SHALL NOT fail the run when the GM intervention is display-only

### Requirement: Deep-Play Journey Selection

The UX walkthrough audit SHALL keep `qc:ux-audit` as the umbrella command that runs both the shell journeys and the deep-play journeys, and SHALL provide a way to run only the deep-play journeys and to select a single journey. The umbrella command MUST continue to produce one aggregated per-run catalog covering every journey it ran.

#### Scenario: Umbrella runs shell and deep-play journeys

- **WHEN** the user runs `npm run qc:ux-audit`
- **THEN** the run SHALL execute both the shell walkthrough journeys and the deep-play journeys
- **AND** the aggregated manifest and REVIEW.md SHALL cover every journey that ran

#### Scenario: Deep-play journeys run in isolation

- **WHEN** the user runs the deep-play-only command
- **THEN** the run SHALL execute only the deep-play journeys and still write a complete per-run catalog and REVIEW.md

### Requirement: Deep-Play Review Evidence Persistence

The UX walkthrough audit SHALL persist its review-grade text artifacts to version control while excluding its screenshot, video, and rendered-HTML artifacts. Specifically, the per-run `REVIEW.md`, `manifest.json`, and `journeys/*.json` for the `ux-walkthrough` evidence tree, and the `*.md` and `*.json` artifacts for the `playtest` evidence tree, SHALL be committable, while per-journey screenshot directories, videos, and `index.html` SHALL remain ignored. Because git cannot re-include a file whose parent directory is excluded, the ignore policy SHALL both (a) provide a negation ladder that re-includes only the text artifacts and (b) ensure no ancestor catch-all pattern excludes the `.sisyphus` directory itself, and SHALL carry a comment explaining the parent-directory-exclusion rule so the policy is not later collapsed back into a directory-level ignore.

#### Scenario: Review text is committable and screenshots are ignored

- **GIVEN** a completed `qc:ux-audit` run under `.sisyphus/evidence/ux-walkthrough/<runId>/`
- **WHEN** the repository ignore rules are evaluated for that run directory
- **THEN** `REVIEW.md`, `manifest.json`, and files under `journeys/` SHALL NOT be ignored
- **AND** the per-journey screenshot directories, video artifacts, and `index.html` SHALL remain ignored
- **AND** `git status` SHALL list only the review-text artifacts as untracked additions for that run

#### Scenario: Playtest evidence text is committable

- **GIVEN** a playtest evidence directory under `.sisyphus/evidence/playtest/<name>/`
- **WHEN** the repository ignore rules are evaluated
- **THEN** the `*.md` and `*.json` review artifacts SHALL NOT be ignored
- **AND** the screenshots under that directory SHALL remain ignored

#### Scenario: Ignore policy documents the parent-directory rule

- **WHEN** a reader inspects the `.sisyphus` ignore rules
- **THEN** a comment SHALL explain that git cannot re-include a file under an excluded parent directory
- **AND** the policy SHALL keep both the negation ladder and the non-directory-matching catch-all so a future edit does not silently re-hide the review text

### Requirement: Flow-Scoped Walkthrough Invocation
The walkthrough evidence machinery (step recorder, per-run catalog, manifest, index.html contact sheet, REVIEW skeleton) SHALL be invocable for a single named flow with checkpoint granularity via the flow-audit runner, in addition to the all-journeys `qc:ux-audit` umbrella. A flow-scoped run SHALL produce the same per-run catalog contract as the umbrella run, scoped to the selected flow, so downstream review tooling works unchanged.

#### Scenario: Single-flow run produces a standard catalog
- **WHEN** an agent invokes the flow-audit runner for one named flow
- **THEN** the per-run output directory contains the same manifest, per-checkpoint JSON, screenshot, and index.html structures the umbrella `qc:ux-audit` run produces, restricted to that flow

#### Scenario: Umbrella run remains intact
- **WHEN** `qc:ux-audit` is invoked without flow selection
- **THEN** all registered walkthrough journeys still run and aggregate into one catalog, unchanged by the existence of flow-scoped invocation

### Requirement: Interactive Evidence and CI Authority Split
The journey-qc documentation and harness output SHALL state the authority split explicitly: interactive walkthrough and flow-audit catalogs are review evidence for humans and agents, and are never PR-blocking CI gates; assertion-based suites (unit/integration/e2e assertions and headless invariant nets) are the source of permanent authority for CI.

#### Scenario: Authority split is discoverable in run output
- **WHEN** a walkthrough or flow-audit run completes
- **THEN** the generated REVIEW/manifest output identifies itself as review evidence (not a CI gate), so a green evidence run is never mistaken for merge authority

#### Scenario: Graded findings do not block merges
- **WHEN** a walkthrough or flow-audit catalog contains severity-graded findings
- **THEN** those findings inform review and backlog triage but do not flip any PR-blocking check

### Requirement: Seam Trust Anchor Journeys

Journey QC SHALL maintain three named seam trust anchor journeys — recovery rehydration (`e2e/active-session-recovery.spec.ts`), roster materialization handoff (`e2e/seam-roster-materialization-handoff.spec.ts`), and fresh-construction no-instant-defeat (`e2e/seam-fresh-construction-no-instant-defeat.spec.ts`) — as permanent, un-sliced, route-mounted Playwright journeys. Each anchor SHALL enter the application exclusively through a real route mount (`page.goto` against the production route), never through store injection past the seam it guards, and SHALL use hard blocking assertions, never capture-tolerant findings. Scenario packs, headless fast-forward shortcuts, and store-injection fixtures MAY complement the anchors but SHALL NEVER replace them; deleting an anchor, softening one to capture-tolerant mode, or substituting synthetic-entry coverage for one SHALL require an explicit delta to this requirement. Each anchor SHALL be runnable locally through a dedicated `verify:qc` package script at a single worker under the desktop chromium project, SHALL be scheduled under the desktop chromium project only — under any Playwright project topology, no viewport- or touch-emulation project SHALL schedule an anchor spec, whatever mechanism the topology uses for selection (per-project exclusion lists, tag scoping, or match patterns) — SHALL mint unique per-run identifiers for any server-persisted state it creates and delete that state in teardown, and SHALL NOT be added to the required seven-journey scenario catalog (the anchors are Playwright specs, not catalog journeys).

#### Scenario: Anchors are registered and locally runnable
- **WHEN** an operator runs the seam-anchor verify lane (`npm run verify:qc:seam-anchors`)
- **THEN** it SHALL execute the targeted regression jest suites for the guarded seams and all three anchor specs under the chromium project at a single worker

#### Scenario: Anchors are excluded from viewport multiplication
- **WHEN** an operator lists the scheduled tests for any anchor spec (`npx playwright test --list <anchor spec>`)
- **THEN** the anchor's tests SHALL be scheduled only under the desktop chromium project
- **AND** no other registered project SHALL schedule any anchor spec — under the tag-then-scope topology, anchor specs SHALL NOT carry the `@mobile-touch` tag or any other project-selecting tag
- **AND** anchor specs SHALL NOT carry a tag that any grep-scoped project selects by (historically `@smoke`, while a grep-scoped smoke project existed) — a tag-selected anchor would double-schedule and violate the chromium-only clause

#### Scenario: Packs and shortcuts never displace an anchor
- **WHEN** a scenario pack, headless fast-forward path, or store-injection fixture covers surface overlapping a seam trust anchor
- **THEN** the anchor SHALL remain in the suite with its hard assertions intact
- **AND** any proposal to remove or soften an anchor SHALL be expressed as a delta to this requirement, never as a silent spec deletion

#### Scenario: Anchors isolate their persisted state
- **WHEN** an anchor creates campaigns, forces, or encounters through the live API
- **THEN** it SHALL name that state with unique per-run identifiers
- **AND** it SHALL delete the created campaigns, forces, and encounters in teardown so repeated and parallel runs do not collide

#### Scenario: Anchor stability is proven by repetition
- **WHEN** an anchor spec is added or modified
- **THEN** the change SHALL include evidence of three consecutive green local runs of that spec under the desktop chromium project at a single worker

### Requirement: Recovery Rehydration Trust Anchor Journey

Journey QC SHALL include a recovery rehydration trust anchor journey that seeds the browser IndexedDB match log directly — the `mekstation-match-log` database's `matchEvents` and `matches` stores, with a `GameCreated`-first event stream — and then cold-navigates to `/gameplay/games/:id`, so recovery runs through the production recovery factory chain (`recoverInteractiveSession` → `hydrateRecoverableSessionFromMatchLog` → `fromSessionAsync`) with no prior in-memory session state. The seeded roster SHALL mirror at least one canonical `unitRef` across the player and opponent sides under distinct deployed unit ids, so the journey exercises the recovery-side per-instance id aliasing that a fixture with all-distinct `unitRef`s cannot reach. The journey SHALL hard-assert the recovery invariants below and SHALL re-assert them after a page reload.

#### Scenario: Cold route mount recovers the seeded match
- **GIVEN** a seeded IndexedDB match log for match id M and no prior in-memory gameplay store state
- **WHEN** the browser cold-navigates to `/gameplay/games/M`
- **THEN** the gameplay store SHALL report loading complete with no error
- **AND** the recovered session SHALL have id M and active status, and the interactive session SHALL be non-null

#### Scenario: Mirrored canonical refs survive recovery without id collision
- **GIVEN** a seeded roster where the player and opponent sides share at least one canonical `unitRef` under distinct deployed unit ids
- **WHEN** recovery completes
- **THEN** every deployed unit id in the seeded roster SHALL resolve to a non-null movement capability on the recovered interactive session
- **AND** the recovered state SHALL contain exactly the seeded roster's unit count, with no id-collision collapse
- **AND** a bare canonical `unitRef` shared across sides SHALL NOT itself resolve as a deployed unit id

#### Scenario: Recovery does not manufacture a terminal outcome
- **WHEN** recovery of an active seeded match completes
- **THEN** the recovered session's status SHALL be active, not completed
- **AND** the recovered event stream SHALL contain no terminal-outcome event that the seeded log did not already contain

#### Scenario: Reload re-recovers idempotently
- **WHEN** the recovered page is reloaded
- **THEN** every recovery invariant above SHALL hold again on the re-recovered session

#### Scenario: Seeded recovered continuations are deterministic at the route level
- **GIVEN** a seeded match log whose persisted `config.seed` is a finite number (per the game-engine-orchestration "Recovered Session Dice Re-Seeding" contract)
- **WHEN** the match is recovered twice through two independent cold page loads and each recovered session is driven through an identical short continuation
- **THEN** the two continuations' normalized event streams SHALL be equal to each other
- **AND** the assertion SHALL be run-to-run equality only — no roll value, outcome, or uninterrupted-run claim SHALL be pinned

### Requirement: Roster Materialization Handoff Trust Anchor Journey

Journey QC SHALL include a roster materialization handoff trust anchor journey that click-drives the live campaign path — contract acceptance, mission launch briefing, full roster selection, and the launch click — through encounter materialization into the pre-battle route, and hard-asserts the roster-parity invariants of the campaign-combat-loop "Campaign-Linked Encounter Launch" requirement at the route-mounted layer. The journey SHALL use blocking Playwright assertions, not capture-tolerant findings: a roster collapse (fewer rendered units than selected, or zero battle value) SHALL fail the spec.

#### Scenario: Full roster selection reaches pre-battle intact
- **GIVEN** a live campaign with N ready roster units selected in the mission readiness panel
- **WHEN** the launch control is clicked and the browser lands on the encounter pre-battle route
- **THEN** the pre-battle player unit list SHALL render exactly N units
- **AND** the rendered player force battle value SHALL be greater than zero
- **AND** each rendered player unit row SHALL display the pre-battle pilot-assignment indicator, not a crewless row — the pre-battle roster renders an assignment marker rather than pilot names, so pilot identity itself SHALL be verified at the data layer per the "Force assignments verified at the data layer" scenario, not on this DOM
- **AND** these SHALL be hard assertions that fail the spec on violation, not recorded findings

#### Scenario: Force assignments verified at the data layer
- **WHEN** the journey reads the materialized player force through the live API after launch
- **THEN** the player force SHALL contain exactly N unit assignments with N distinct unit ids and their assigned pilots preserved

#### Scenario: Handoff journey cleans up its materialized rows
- **WHEN** the journey completes, whether passing or failing
- **THEN** its created campaign, forces, and encounter SHALL be deleted through the live API in teardown

### Requirement: Fresh Construction No-Instant-Defeat Trust Anchor Journey

Journey QC SHALL include a fresh-construction trust anchor journey that launches a materialized NvN encounter from the pre-battle route with an explicit `?seed=N` query parameter (per the game-engine-orchestration "Single-Player Launch Seed Threading" contract) and hard-asserts, at the route-mounted layer, the campaign-combat-loop "Launched Campaign Sessions Start Battle-Ready" invariants. The materialized player force SHALL field at least two units sharing one canonical `unitRef`, so the per-instance unit-id construction path is provably exercised regardless of opponent selection. The journey SHALL assert no golden traces: same-seed runs are compared to each other, never to pinned literal values.

#### Scenario: Seeded launch constructs a full battle with distinct unit identities
- **GIVEN** a materialized NvN encounter whose player force fields at least two units sharing one canonical `unitRef`
- **WHEN** the pre-battle route is loaded with `?seed=N` and the battle is launched
- **THEN** the mounted battle SHALL expose 2N distinct per-instance unit identities, counted by distinct unit ids rather than DOM node totals

#### Scenario: Initiative advance does not instant-defeat
- **WHEN** the launched battle advances out of Initiative and through at least two further rounds
- **THEN** no terminal outcome (victory, defeat, or draw) SHALL be presented unless justified by combat, withdrawal, or concession events
- **AND** absent such events, both sides SHALL retain at least one alive unit after each advance

#### Scenario: Same seed twice yields equal outcome markers
- **GIVEN** one materialized encounter
- **WHEN** it is launched twice through two independent page loads with the same `?seed=N` and driven through identical advance sequences
- **THEN** the per-round outcome markers observed on each run (phase, status, alive-unit counts per side) SHALL be equal between the two runs
- **AND** no marker SHALL be compared against a pinned literal value

### Requirement: Seam Anchor Pull-Request Gate

Pull-request CI SHALL execute all three seam trust anchor journeys (per the "Seam Trust Anchor Journeys" requirement) on every code-touching pull request that is ready for review (a draft pull request's run holds the job until the pull request is marked ready, which runs it on the same head), in the e2e-testing browser-gate job (`e2e`, per the e2e-testing "PR-Gated Customizer Browser Regressions" requirement): each shard of that job's fixed matrix runs its slice of the three anchor specs, together with the customizer gate specs, in a **single** Playwright invocation under the desktop chromium project against the E2E-mode production build that shard makes — one webServer boot per shard, never one invocation per spec — so the shards together run every anchor exactly once, with test retries explicitly disabled in the invocation, overriding any CI-default retry configuration, so an anchor that fails on first attempt can never retry to green inside the gate; and that job uses the same change-detection guards as the smoke suites so documentation-only pull requests no-op with the check reporting success. The job SHALL become pull-request-blocking exclusively through membership in the existing required aggregator check's `needs` set — the same mechanism the e2e-testing "PR-Gated Coverage Floor" requirement contracts — and because a dependent job whose `needs` entry fails is skipped by default while a skipped required check reports as passing, the aggregator SHALL be hardened, without changing its job id or check-run name, to run unconditionally and fail explicitly unless every member of its `needs` set concluded success or was gated off: a member MAY conclude skipped only when its job-level condition is a conjunction of `detect-changes` gates, the aggregator names exactly those gates for it, and at least one of them was `'false'` for the run (a path gate, or `ready` on a draft pull request's run); a missing gate, or any value other than `'false'`, SHALL NOT excuse a skip; a failed or cancelled fan-out job, or any other skip, SHALL produce a failed aggregator check, never a skipped one. Every pull-request run SHALL end with a reported aggregator conclusion: if a run finishes without creating the aggregator job, a guard workflow SHALL report the required check as failed on the run's head commit, so a missing report can never look mergeable. The aggregator SHALL conclude failure on every draft pull request's run, even when each of its jobs passed or was gated off, so a draft run's partial result never stands as the required check of a pull request marked ready. No other workflow SHALL publish the required context, except that the guard SHALL clear its own failure once a push or pull-request run on the same head completes with a successful aggregator. A change that wires or relocates the gate SHALL NOT rename or repurpose the required aggregator's job id or check-run name and SHALL NOT modify the branch-protection required-context list: designating any check as independently required is a manual repository-settings action performed by a human administrator, never a repository file change, and any future proposal to so designate this job SHALL name that manual step and its rollback explicitly. The gate SHALL first have landed as a non-blocking sibling and joined the aggregator's `needs` set only after recorded burn-in evidence — at least three green runs on real code-touching pull requests with the job's wall-clock recorded against the change's published budget, where green means first-attempt green: a run whose report records a retried or flaky result is a burn-in failure; an anchor that fails or flakes during burn-in SHALL block the gate wiring and be triaged as an anchor stability defect under the anchors' own stability obligations, never retried away or sliced out of the gate. A change that relocates the already-wired gate into another job SHALL keep it blocking throughout, and SHALL record on the relocating pull request at least three first-attempt-green runs of the new job with its wall-clock, plus the red-path proof below. The wired gate's blocking authority SHALL be proven red-path before it is trusted: recorded evidence of a deliberately failed anchor on a never-merged pull request showing the anchor job concluding failure, the aggregator check concluding failure rather than skipped, and the pull request reporting un-mergeable at that commit; if the exercise shows the pull request mergeable, the `needs` wiring SHALL be reverted and the gate treated as undelivered. The headless invariant jest suites guarding the same seams SHALL remain unconditionally scheduled in the pull-request unit-test lane: they SHALL NOT be added to any conditional exclusion pattern, and the gate SHALL NOT duplicate their execution in the anchor job.

#### Scenario: An anchor failure blocks the pull request

- **GIVEN** the `e2e` job is a member of the hardened required aggregator's `needs` set
- **WHEN** any of the three anchor specs fails on a code-touching pull request
- **THEN** the `e2e` shard that runs it SHALL fail on that first attempt, with retries disabled
- **AND** the aggregator's required check SHALL run and conclude failure — never skipped — so the pull request cannot merge

#### Scenario: A failed fan-out job cannot skip the aggregator to green

- **GIVEN** the hardened required aggregator
- **WHEN** any member of its `needs` set fails, is cancelled, or is skipped while a gate the aggregator names for it was on (or it has no named gates)
- **THEN** the aggregator job SHALL still run
- **AND** its check SHALL conclude failure, naming the non-successful dependency

#### Scenario: A run that never creates the aggregator still reports failure

- **GIVEN** a pull-request checks run that finishes without an aggregator job
- **WHEN** the guard workflow inspects the finished run
- **THEN** it SHALL report the required check as failed on the run's head commit
- **AND** a later run that creates the aggregator SHALL report a newer conclusion over it

#### Scenario: A gated-off job does not block the aggregator

- **GIVEN** a `needs` member whose job-level condition tests `detect-changes` gates, with those gates named for it in the aggregator
- **WHEN** at least one of those gates is off for the run and the member concludes skipped
- **THEN** the aggregator SHALL treat that member as passing
- **AND** if `detect-changes` itself did not succeed, no skip SHALL be treated as passing

#### Scenario: A flaky anchor cannot retry to green

- **GIVEN** a CI Playwright configuration whose default enables retries on CI runners
- **WHEN** the `e2e` job invokes the anchor specs
- **THEN** the invocation SHALL explicitly disable retries
- **AND** a burn-in run whose report records a retried or flaky result SHALL be treated as a failed burn-in that blocks the gate wiring

#### Scenario: Blocking authority is proven red-path, never assumed

- **WHEN** the gate wiring is delivered or relocated
- **THEN** recorded evidence SHALL exist of a deliberately failed anchor on a never-merged pull request, showing the aggregator check concluded failure and the merge state blocked at that commit
- **AND** if that exercise shows the pull request mergeable, the `needs` wiring SHALL be reverted and the gate reported undelivered

#### Scenario: Existing check names and branch protection are untouched

- **WHEN** a change that wires or relocates the seam-anchor gate is diffed against the prior workflow
- **THEN** the required aggregator's job id and check-run name SHALL be unchanged
- **AND** the branch-protection required-context list SHALL be identical before and after

#### Scenario: Documentation-only pull requests are not taxed

- **GIVEN** a pull request touching only documentation or OpenSpec files
- **WHEN** the `e2e` job runs
- **THEN** its work steps SHALL no-op under the change-detection guard within seconds
- **AND** the job SHALL still report success so the aggregator's `needs` chain stays green

#### Scenario: Burn-in precedes blocking

- **WHEN** the seam-anchor gate is first added to the pull-request workflow
- **THEN** it SHALL NOT yet be a member of the aggregator's `needs` set
- **AND** the `needs` membership SHALL land only with recorded evidence of at least three green runs on real code-touching pull requests and the measured job wall-clock

#### Scenario: A relocated gate stays blocking with fresh burn-in evidence

- **GIVEN** the seam-anchor gate is already a member of the aggregator's `needs` set
- **WHEN** a change moves its invocation into another job
- **THEN** the new job SHALL be a member of the aggregator's `needs` set in that same change, so the anchors never run non-blocking
- **AND** that change's pull request SHALL record at least three first-attempt-green runs of the new job with its wall-clock, plus the red-path proof

#### Scenario: The headless invariants cannot be silently excluded

- **WHEN** the pull-request unit-test lane's configuration is validated
- **THEN** the seam-guarding invariant jest suites SHALL be scheduled unconditionally in that lane
- **AND** adding them to a conditional exclusion pattern SHALL require a delta to this requirement

### Requirement: CAMP-01 Immutable Authority Command Registry

Journey QC SHALL provide a strict `camp01-authority-receipt/v1` registry whose source-controlled rows bind each CAMP wave to one command id, deterministic repo-relative run-root template, exact ordered command arrays, UTF-8 `JSON.stringify` SHA-256 digest, child OpenSpec, reporter/observation contracts, assertions, artifacts, predecessors, and `product-pr|audit-pr|none` cap subject with compatible file/changed-line caps. The registry SHALL include `camp-proof`, `proof-02-reproduction`, `proof-02-triage`, and `camp-00` through `camp-01h` with the exact roots, sequences, predecessor graph, cap subjects/caps, and digests in this change's design, plus exactly one later source-controlled cause-derived product row for every distinct repair-required PROOF triage or H observation cause.

#### Scenario: Known row executes its immutable sequence

- **WHEN** the writer receives a known wave and matching command id
- **THEN** it SHALL recompute the row's canonical digest before execution
- **AND** the caller run root SHALL equal the row template after its sole `<sha>` token is replaced by the expected SHA
- **AND** it SHALL spawn each exact sequence element in order with `shell:false`

#### Scenario: Command substitution fails before execution

- **WHEN** a caller supplies command text or a row has altered, omitted, reordered, substituted, chained, digest-mismatched argv, or a non-canonical run root
- **THEN** the writer SHALL reject the run before bootstrap or command execution

#### Scenario: CAMP-PROOF waits for every child specification

- **WHEN** a reviewed-head or exact-main `camp-proof` write begins
- **THEN** the controller SHALL require the exact ten-name `PROGRAM_CHILD_CHANGES` set and one approved merge tuple per name
- **AND** it SHALL verify every child directory and ledger entry at its merge SHA on freshly fetched canonical main
- **AND** any missing, extra, unmerged, unapproved, or unledgered child SHALL fail before the product command executes

#### Scenario: Repair registration derives an unknown row from its merged spec

- **WHEN** a cause-derived PROOF or H repair row is not yet present on main and its pre-edit product target is registered
- **THEN** the controller SHALL load only the canonical `camp01-repair-row.json` from the verified ledgered repair child merge and require its closed source receipt/observation/cause tuple to match exactly one reopened `repair-required` disposition
- **AND** reviewed-head proof SHALL require the implemented registry row, namespace-derived id, predecessor array, and command digest to match that declaration exactly
- **AND** a caller row, alternate path, duplicate declaration, arbitrary/stale/cross-observation source, cause/fingerprint/id mismatch, or declaration drift SHALL fail

#### Scenario: Predecessor and PR caps gate every row

- **WHEN** a row begins reviewed-head or exact-main proof
- **THEN** every concrete predecessor receipt and applicable cleanup receipt SHALL validate
- **AND** the PROOF and H dynamic required-repair row sets SHALL separately match their durable triage/observation causes exactly, H SHALL include its named virtual predecessor, and every required row SHALL have validated reviewed-head, exact-main, and cleanup receipts
- **AND** a product/audit row's reviewed-head base-to-owned-PR-head diff SHALL stay within its caps
- **AND** exact-main SHALL require the matching reviewed-head receipt and recompute that retained base-to-head count/digest rather than derive a post-merge base
- **AND** the no-PR reproduction row SHALL instead use clean fetched exact main and inherited validated CAMP-PROOF provenance
- **AND** missing predecessors, oversized/binary diffs, or bundled later-wave work SHALL fail

### Requirement: CAMP-01 Writer-Owned Receipt Identity

The authority writer SHALL create a cryptographically random parent run id, an exclusive temporary artifact directory, and a writer-owned `command-result.json`. It SHALL accept only the row-declared wave, byte-exact resolved run root, expected SHA, provenance tuples, and mode-specific disposition inputs; reject unknown/duplicate fields, root-template mismatch, and pre-existing finalized roots; require every recorder output to carry the writer's run identity; validate all declared predicates; and atomically publish exactly one finalized child below the run root.

#### Scenario: Fresh valid run publishes atomically

- **WHEN** every immutable command, reporter, predicate, provenance, and artifact requirement passes
- **THEN** the writer SHALL rename one complete temporary run into `<run-root>/<run-id>/`
- **AND** the validator SHALL observe exactly that one finalized child and its allowlisted artifacts

#### Scenario: Stale or cross-run evidence is rejected

- **WHEN** an artifact is caller-authored, pre-created, stale, from another run, missing the writer run id, duplicated, altered, extra, or incomplete
- **THEN** publication SHALL fail without a finalized receipt

### Requirement: Exact-SHA and Canonical-Provenance Execution

Reviewed-head and exact-main authority proof SHALL run from a new detached worktree at the verified commit with matching `HEAD`/tree, clean state, and expected outside-root manifest. The controller SHALL pin GitHub repository `1014984218`/`R_kgDOPH9uGg`/`SwiggitySwerve/MekStation`, base `main`, and literal HTTPS fetch URL; use the verified absolute Git binary plus zeroed config/environment to fetch into a writer-owned empty bare proof repository; require fetched head/main OIDs to equal canonical GitHub API OIDs; verify PR heads/merges and ancestry; and accept only a non-dismissed exact-head approval by a non-author with `WRITE|MAINTAIN|ADMIN`, EXCEPT under the solo-maintainer reduction (amended 2026-08-09, program-owner decision): in a repository whose collaborator set is API-verified to be exactly its owner, a citation MAY carry the sentinel approval tuple `solo-maintainer|<owner-login>` and the approval leg is then REDUCED to API-verified owner-authored (and, for merged citations, owner-merged) provenance — this is a REDUCTION of the independent-review claim, not satisfaction of it; receipts produced under the sentinel attest self-reviewed provenance, the sentinel arm SHALL reject the moment more than one collaborator exists, and the strict non-author clause resumes in full at that moment.

#### Scenario: Reviewed head binds spec and product provenance

- **WHEN** reviewed-head proof validates
- **THEN** the receipt SHA SHALL equal the product PR head
- **AND** the product commit SHALL descend from the ledgered child spec merge
- **AND** both exact PR heads SHALL have independently verified non-author approvals, or in a verifiably solo-maintainer repository the reduced sentinel provenance defined by this requirement

#### Scenario: Audit and no-PR rows use their own provenance subjects

- **WHEN** reviewed-head triage or exact-main reproduction validates
- **THEN** triage SHALL bind its owned audit PR while reproduction SHALL reject any owned PR tuple or target
- **AND** both SHALL inherit the validated CAMP-PROOF spec/product predecessor provenance

#### Scenario: Exact main is fetched from canonical identity

- **WHEN** exact-main proof validates after merge
- **THEN** fetched canonical main and receipt SHA SHALL equal the row's owned product or audit merge SHA
- **AND** a no-PR reproduction row SHALL accept no owned tuple/target and SHALL inherit validated CAMP-PROOF provenance
- **AND** a renamed/rewritten remote, local/system/global Git config, credential/proxy input, fork, wrong base, API-to-fetch OID drift, wrong merge/head, dismissed/self/unauthorized review, or nonliteral transport SHALL be rejected

### Requirement: Pinned CAMP-01 Execution Environment

Windows authority proof SHALL use Node `22.22.0`, npm `11.6.2`, Git `2.54.0.windows.1`, absolute verified Node/npm/Git/System32 binaries, logical `@node|@npm` registry tokens, and verified `@npm ci --fund=false --audit=false` against the exact lockfile. Each child environment SHALL be built from zero with only verified OS/tool roots, writer-owned temp/profile directories, writer-owned empty npm user/global configs, and declared `CAMP01_*`; the receipt SHALL bind safe tool/config/bootstrap/lockfile/environment-value digests without retaining paths or values.

#### Scenario: Ambient execution drift is rejected

- **WHEN** bootstrap is omitted/fails, a token expands through PATH/CWD, a tool/version/path/config/lockfile/environment digest changes, or ambient credentials, proxies, Git/Node/npm/CI/cloud/product/Playwright input survives the closed allowlist
- **THEN** authority publication SHALL fail

### Requirement: Privacy-Bounded CAMP-01 Evidence

Authority receipts SHALL retain only bounded ids/digests/status/provenance/manifest facts and exact fixture-safe PNGs where declared. They MUST NOT retain raw argv, environment values, paths, errors/stacks, reporter payloads, credentials, or non-fixture user/game data. Any PNG row SHALL use a writer-created empty browser profile/storage/runtime database seeded only from exact source-controlled fixture ids/aliases and a frozen capture contract mapping its command-sequence index to a fixed invocation id and exact sorted PNG paths; it SHALL retain one closed, sorted, digest-only attestation per contracted PNG that binds invocation/path/digest to equal guarded pre/post canonical state and mutation-counter digests plus pinned fixture-allowlist/barrier-policy digests. Waves without a capture contract require no PNGs or attestations; failure/cause fingerprints SHALL hash only bounded allowlisted canonical fields.

#### Scenario: Unsafe payload cannot enter a receipt

- **WHEN** a caller/reporter provides unsafe fields, a pre-existing profile/database/storage/privacy sentinel can reach JSON, PNG, HTML, trace, video, or another durable artifact, or a PNG capture attestation is missing, extra, reordered, substituted, or tampered
- **THEN** the writer SHALL reject the payload rather than retain or hash it

### Requirement: Durable Export and Creation-Bound Cleanup

After in-worktree validation, the controller SHALL copy only the finalized allowlisted artifact set into an exclusive sibling staging directory beneath the initiating checkout's non-reparse `.sisyphus/evidence/playtest` store, recompute every byte digest and the self-excluding `receipt-manifest.json` sorted relative-path/type/size/SHA-256 entries, externally supply/recompute the manifest-byte receipt digest, atomically rename the staging directory, and reopen and revalidate the durable export before removing the proof worktree.

The controller SHALL retain separate target records. The detached `proofTarget` SHALL contain canonical non-reparse path, Git administrative id, and expected detached HEAD with no branch ref. A PR-owning row SHALL record a subject-matched `ownedTarget` before its first product/audit edit with canonical path, administrative id, starting HEAD, exact local ref, and old OID; a no-PR row SHALL have no owned target. Pre-edited, unregistered, or wrong-subject adoption SHALL fail.

CAMP-PROOF alone MAY bootstrap its missing owned product target during reviewed-head validation. The controller SHALL derive all target facts from one explicitly selected registered worktree and require non-reparse/non-initiating identity, clean tracked/index state, the registry-pinned literal ref `refs/heads/codex/implement-camp01-authority-receipts`, `HEAD` and branch OID equal to the verified product PR head, the complete ten-child preflight, and no prior bootstrap record.

For CAMP-PROOF, reviewed-head validation SHALL derive `ownedDiffBaseSha` from the verified product head and freshly fetched canonical main, enforce its `15/500` cap, retain base/head/count/manifest-digest facts, and atomically persist the bootstrap owned target before proof-worktree creation. Exact-main SHALL require that durable reviewed-head receipt and recompute its retained base-to-head facts; deriving a post-merge base or accepting zero-diff substitution SHALL fail. Caller-authored target facts, repeated/exact-main bootstrap, bootstrap by another row, binary/alternate ranges, or any mismatch SHALL fail.

Cleanup SHALL re-read zero-delimited worktree porcelain, revalidate the proof and optional owned identities independently, advance only the owned target's expected HEAD/ref OID from matching subject-specific provenance, require clean state/manifests, use non-force removal for only recorded worktrees, compare-delete only the owned ref at its verified final OID, and publish writer-owned `wave-cleanup.json`. Every follower SHALL require all predecessor cleanup predicates to be true.

#### Scenario: Durable evidence survives proof-worktree removal

- **WHEN** a validated run is exported
- **THEN** later exact-main, repair, H, and archive consumers SHALL validate only the reopened durable bytes
- **AND** validation SHALL still pass after the proof worktree is absent

#### Scenario: Cleanup identity drift fails closed

- **WHEN** the proof or optional owned target is initiating, durable, unrecorded, dirty, reparse-backed, path/ref/HEAD/OID-drifted, mixed with another target, or selected through a glob, prefix, force flag, or recursive deletion
- **THEN** no worktree, branch, or durable evidence SHALL be deleted

#### Scenario: CAMP-PROOF bootstrap is single-use and exact-head bound

- **WHEN** CAMP-PROOF has no pre-edit owned product target because it introduces the controller
- **THEN** reviewed-head mode MAY derive one target from the clean registered exact PR-head worktree and atomically persist it before creating proof work
- **AND** a wrong local ref, second use, another command id, exact-main use, caller-authored facts, over-cap/binary/alternate-range committed diff, or identity mismatch SHALL fail without cleanup authority

### Requirement: PROOF-02 Complete Reproduction and Reviewed Triage

The `proof-02-reproduction` row SHALL publish a complete normalized aggregate for ordinary exit 0 or 1, including every observed test id/status/fingerprint, all three parent-declared historical anchors as `passed|failed|missing`, and every non-anchor failure. Passed observations SHALL have null fingerprint; failed and missing observations SHALL have a non-null writer-derived fingerprint, so every non-pass value is triageable, and null/non-null status mismatch SHALL fail. Its finalized JSON SHALL contain no self-digest; `command-result.json` SHALL contain the exact-byte digest and every consumer SHALL recompute it.

The zero-command `proof-02-triage` row SHALL require exactly one independently reviewed disposition per non-pass observation with exact set equality. For each `causeFingerprint`, the lexical-minimum observation id SHALL be the only non-alias root with null `primaryObservationId`, carry group maximum severity, and terminate in repair/blocker for Critical/Major or lower-severity otherwise; every other member SHALL be a same-fingerprint direct alias whose `primaryObservationId` equals that root. Self-reference, chains/cycles, another/nonterminal root, or missing focused repair SHALL fail.

#### Scenario: Fresh failures publish for triage

- **WHEN** the immutable aggregate completes normally with failed, missing, or unexpected tests
- **THEN** the reproduction receipt SHALL publish the complete normalized set instead of masking or vetoing it

#### Scenario: Incomplete triage blocks CAMP-00

- **WHEN** any non-pass observation lacks one valid disposition, a cause group has a self/cyclic/chained/nonterminal alias graph, or a required repair tuple is missing
- **THEN** triage validation SHALL fail
- **AND** CAMP-00 SHALL remain blocked

### Requirement: Isolated CAMP-01H Session Evidence

For `camp-01h`, the writer SHALL create exactly three labeled child execution ids for `custom-save-reload`, `campaign-mech-bay-readiness`, and `canonical-combat-post-battle`. Every witness SHALL carry the common parent run id, its assigned pairwise-distinct child id, a fresh browser-context id, an isolated artifact subtree, and a non-overlapping durable report-digest set. A schema-complete reviewed-head run MAY publish a follower-ineligible failed observation after six row-ordered ordinary exit-0/1 attempts with complete reports when every typed authority fact is present as observed or unavailable, each unavailable value exact-links the same witness's failed/missing report id/fingerprint, and every failed report maps once through the ranked finding/cause set to a deterministic repair source. Each Critical/Major cause SHALL receive one focused repair or blocker before a fresh rebased final H rerun; final requires complete unwrapped type-specific facts, non-empty route/API/store/persistence/navigation/cold-reload evidence, six passing invocations/reports, passed wave, and every H assertion.

#### Scenario: Three independent witnesses validate

- **WHEN** final H supplies exactly one complete witness of each required type
- **THEN** shared entity ids MAY establish continuity and every final authority fact SHALL be observed
- **AND** child execution ids, browser contexts, artifact subtrees, and report digests SHALL remain distinct

#### Scenario: Global, reused, or silently pending evidence cannot satisfy final H

- **WHEN** H reuses an execution id, context, report digest, or global assertion; omits a required fact/wrapper or observation receipt; has an unavailable final fact, abnormal exit, incomplete report, or unmapped/duplicate failed observation; has invalid backlog ranks; or leaves a Critical/Major finding outside the exact verified-repair/external-blocker/shared-cause set
- **THEN** authority validation SHALL fail, although a complete reviewed-head observation with only ordinary mapped failures MAY remain durable solely to source the required repair loop and cannot satisfy final H

### Requirement: CAMP Runner Integration Remains Opt-In

The Playwright wrapper, configuration, Next configuration, and every H sub-runner SHALL route Next output, runtime databases, Playwright results/HTML/snapshots/traces/videos/screenshots, UX artifacts, and declared run-aware reports below the writer-issued invocation subtree only in CAMP mode; otherwise current behavior SHALL remain unchanged. After normalized reports are written, the writer SHALL remove only the exact declared ephemeral invocation subtree and prove no ignored/untracked output changed outside the finalized run. The viewport package script SHALL invoke one Node orchestrator that owns H's same final three Playwright arrays, spawns them sequentially with `shell:false`, and returns the first failure.

#### Scenario: Default runner behavior is unchanged

- **WHEN** Playwright, UX walkthrough, or viewport commands run without CAMP environment values
- **THEN** they SHALL retain their established output locations and behavior

#### Scenario: Viewport command order cannot drift

- **WHEN** the viewport runner or H command row changes an argv element or order
- **THEN** the focused contract test SHALL fail until both literal arrays and their digest are intentionally updated

#### Scenario: H report bytes remain durable and disjoint

- **WHEN** H completes its six ordered invocations
- **THEN** it SHALL export the six exact normalized reports, two authority/experience reports per witness, and status-specific reconciliation declared in design D8/D10
- **AND** custom-save-reload SHALL own invocation reports `02,04`, campaign-mech-bay-readiness `01,05`, and canonical-combat-post-battle `03,06`
- **AND** every digest SHALL recompute from reopened durable bytes without sharing a report between witnesses

### Requirement: CAMP Receipt Artifacts Use Closed Versioned Schemas

Every artifact/environment payload SHALL satisfy closed D10 canonical schemas; identity derives exactly from observed kind/source facts; cap/manifest linkage SHALL round-trip; H observations use exact observed/unavailable fact wrappers while finals forbid unavailable facts. Failed reports map once through sorted findings to deterministic cause-row sources. Independently of D7's PROOF rule, each H `causeFingerprint` group has one lowest-backlog-rank root with null `primaryFindingId`; every other member directly names it, and self-reference, chains/cycles, another/nonterminal root, or the wrong terminal outcome fails. Manifests/digest ownership follow D10.

#### Scenario: Same-named or structurally incomplete evidence is rejected

- **WHEN** an artifact has an unknown/missing/type-invalid field, noncanonical ordering/bytes, wrong producer/schema/source/status/id set, or digest not owned by its command result
- **THEN** receipt publication and every later consumer SHALL reject it

### Requirement: CAMP Authority Controller Command

Journey QC SHALL expose `scripts/qc/run-camp01-authority-receipt.mjs` through `qc:camp01-authority-receipt:controller`. From a clean non-reparse initiating checkout it SHALL support only `register-pr-target`, `proof`, and `cleanup` with the exact subject/mode-specific arguments in design D9, store internal path-bearing target state only beneath `.sisyphus/evidence/playtest/.camp01-controller/<wave>/`, invoke low-level write/validate only inside exact-SHA proof worktrees, and never export internal state as receipt evidence.

#### Scenario: Reviewed-head and exact-main proof use the controller

- **WHEN** an operator requests authoritative proof
- **THEN** the controller SHALL create and validate the exact-SHA proof worktree, execute the immutable row, durably export/reopen the receipt, and preserve cleanup state
- **AND** direct low-level publication SHALL not satisfy authoritative proof

#### Scenario: Cleanup consumes exact internal state

- **WHEN** `cleanup` receives a validated exact-main receipt identity
- **THEN** it SHALL remove only the recorded proof target plus any subject-matched owned target/ref, publish and reopen `wave-cleanup.json`, then delete the internal target state
- **AND** unknown commands/options or mode-incompatible inputs SHALL fail
