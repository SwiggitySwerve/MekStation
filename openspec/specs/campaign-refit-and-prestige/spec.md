# campaign-refit-and-prestige Specification

## Purpose

Defines Campaign Refit And Prestige requirements for Refit Order Model, Refit Classification, Refit Cost and Hours Estimation, and Refit Construction Validation Gate, preserving the source-of-truth scope introduced by archived change add-campaign-refit-and-prestige.
## Requirements
### Requirement: Refit Order Model

The system SHALL define an `IRefitOrder` describing a target configuration for
an owned campaign unit, carrying a refit class, cost and hour estimates,
progress, and a status lifecycle.

#### Scenario: A refit order carries the required fields

- **GIVEN** the player commits a refit of an owned campaign unit
- **WHEN** an `IRefitOrder` is created
- **THEN** it SHALL carry `unitId`, `targetConfiguration`, `refitClass`, `estimatedCost`, `estimatedHours`, `hoursCompleted`, and `status`
- **AND** its initial status SHALL be `proposed`

### Requirement: Refit Classification

The system SHALL classify a refit by diffing the unit's current configuration
against the target and returning the least-disruptive refit class that covers
the change.

#### Scenario: An equipment swap classifies as equipment-swap

- **GIVEN** a target configuration differing from the current only in mounted equipment
- **WHEN** `classifyRefit` runs
- **THEN** the refit class SHALL be `EquipmentSwap`

#### Scenario: A structural change classifies as chassis-conversion

- **GIVEN** a target configuration that changes the engine or internal structure
- **WHEN** `classifyRefit` runs
- **THEN** the refit class SHALL be `ChassisConversion`

### Requirement: Refit Cost and Hours Estimation

The system SHALL estimate a refit's C-bill cost and tech-hours from the
configuration diff and a per-refit-class multiplier, fixing the estimate when
the order is committed.

#### Scenario: A heavier refit class costs more

- **GIVEN** an equipment-swap order and a chassis-conversion order on comparable units
- **WHEN** both are estimated
- **THEN** the chassis-conversion estimate SHALL exceed the equipment-swap estimate in both cost and hours

#### Scenario: Estimation is deterministic

- **GIVEN** the same configuration diff
- **WHEN** the refit is estimated twice
- **THEN** both estimates SHALL be identical

### Requirement: Refit Construction Validation Gate

The system SHALL block a refit order from advancing to `in-progress` unless its
target configuration passes the existing construction-rules validation.

#### Scenario: A valid target advances the order

- **GIVEN** a `proposed` refit order whose target configuration is a valid unit
- **WHEN** the order is submitted to advance
- **THEN** its status SHALL become `in-progress`

#### Scenario: An invalid target blocks the order

- **GIVEN** a `proposed` refit order whose target configuration fails construction validation
- **WHEN** the order is submitted to advance
- **THEN** its status SHALL remain `proposed`
- **AND** the construction validation errors SHALL be surfaced

### Requirement: Refit Day Processor

The system SHALL provide a refit day processor that advances each in-progress
refit by the day's available tech-hours and completes a refit when its hour
budget is met.

#### Scenario: A refit advances each day

- **GIVEN** an `in-progress` refit order with `hoursCompleted` below `estimatedHours`
- **WHEN** the player advances the day
- **THEN** `hoursCompleted` SHALL increase by the day's available tech-hours

#### Scenario: A refit completes and swaps the configuration

- **GIVEN** an `in-progress` refit order whose `hoursCompleted` reaches `estimatedHours`
- **WHEN** the day processor runs
- **THEN** the order status SHALL become `completed`
- **AND** the unit's campaign configuration SHALL be replaced with the `targetConfiguration`
- **AND** a day event SHALL be emitted

#### Scenario: No active refits is a no-op

- **GIVEN** a campaign with no in-progress refit orders
- **WHEN** the refit day processor runs
- **THEN** the campaign SHALL be unchanged

### Requirement: Refit Launch from the Mech Bay

The system SHALL provide a refit launch flow reachable from the mech bay that
classifies and estimates the refit and commits a refit order.

#### Scenario: Launching a refit shows class and estimate

- **GIVEN** an owned campaign unit in the mech bay
- **WHEN** the player opens the refit launch flow and selects a target configuration
- **THEN** the classified refit class SHALL be shown
- **AND** the estimated cost and hours SHALL be shown

#### Scenario: Committing a refit creates an order

- **GIVEN** a refit launch flow with a target configuration selected
- **WHEN** the player commits the refit
- **THEN** a `proposed` `IRefitOrder` SHALL be created
- **AND** on construction-validation pass the order SHALL advance to `in-progress`

### Requirement: Unit Prestige Score

The system SHALL track a per-unit prestige score that rises with victories and
notable performance and falls with heavy damage and crew loss, updated when a
battle outcome is applied.

#### Scenario: A victory raises prestige

- **GIVEN** a unit with a current prestige score
- **WHEN** a battle outcome in which the unit's side won is applied
- **THEN** the unit's prestige score SHALL increase

#### Scenario: Heavy damage lowers prestige

- **GIVEN** a unit with a current prestige score
- **WHEN** a battle outcome in which the unit took heavy damage is applied
- **THEN** the unit's prestige score SHALL decrease

#### Scenario: Prestige stays within bounds

- **GIVEN** a unit whose prestige is at its maximum or minimum
- **WHEN** a prestige-raising or prestige-lowering signal is applied
- **THEN** the score SHALL not exceed its bounds

### Requirement: Company Morale State Machine

The system SHALL model company morale as an ordered state machine that applies
at most one step transition per day, driven by an enumerated set of
morale-affecting signals. Paying the company's daily costs SHALL be the
baseline and SHALL NOT by itself raise morale; a missed payment SHALL lower it.
Each applied battle outcome SHALL move morale once. The pay rule is an
application design rule (Root ruling for K-M4), not a port of MekHQ.

#### Scenario: Morale moves at most one step per day

- **GIVEN** a campaign at a given morale state
- **WHEN** the morale processor evaluates a day with multiple negative signals
- **THEN** the morale state SHALL move by at most one step

#### Scenario: Victories raise morale

- **GIVEN** a campaign at a non-maximum morale state
- **WHEN** the day's signals include a recent victory
- **THEN** the morale state SHALL move up by one step
- **AND** whether or not the day's costs were paid SHALL NOT change that result

#### Scenario: Defeats and missed pay lower morale

- **GIVEN** a campaign at a non-minimum morale state
- **WHEN** the day's signals include recent defeats, missed pay, or desertions
- **THEN** the morale state SHALL move down by one step
- **AND** paid costs SHALL NOT offset a defeat or a desertion

#### Scenario: Paid costs are the baseline

- **GIVEN** a solvent campaign that pays its daily costs each day and has no battle outcome or desertion
- **WHEN** the morale processor evaluates many consecutive days
- **THEN** the morale state SHALL remain unchanged on every day
- **AND** the company SHALL NOT drift toward the maximum state by paying its way

#### Scenario: A day with no costs event is neutral

- **GIVEN** a campaign whose day carries no daily-costs event
- **WHEN** the morale processor runs
- **THEN** that day SHALL contribute no pay signal in either direction

#### Scenario: No signal yields no transition

- **GIVEN** a campaign with no morale-affecting signals on a given day
- **WHEN** the morale processor runs
- **THEN** the morale state SHALL be unchanged

#### Scenario: Each applied outcome counts once

- **GIVEN** a battle outcome that remains in the recently-applied window for many days
- **WHEN** the morale processor evaluates each of those days, including after the campaign is saved and reloaded
- **THEN** the outcome SHALL move morale only on the first evaluation after it was applied

#### Scenario: A morale change emits a day event

- **GIVEN** a day on which the morale state transitions
- **WHEN** the morale processor completes
- **THEN** a day event describing the transition SHALL be emitted
- **AND** the stated reason SHALL name only signals that moved morale (victories, defeats, missed pay, desertions) and SHALL NOT cite paid costs

### Requirement: Prestige and Morale UI Surface

The system SHALL provide a read-only Prestige & Morale page showing the current
company morale state, recent morale transitions, and per-unit prestige scores.

#### Scenario: The surface shows morale and prestige

- **GIVEN** a campaign with a morale state, transition history, and units with prestige scores
- **WHEN** the Prestige & Morale page renders
- **THEN** the current morale state SHALL be shown
- **AND** recent morale transitions SHALL be listed
- **AND** each unit's prestige score SHALL be shown

#### Scenario: The surface exposes no mutation controls

- **GIVEN** the Prestige & Morale page is rendered
- **WHEN** the player inspects the page
- **THEN** no control SHALL allow editing morale or prestige directly

### Requirement: Applied Outcome Time Domain

The system SHALL treat `ICombatOutcome.capturedAt` as a wall-clock instant that records when the outcome was derived, and SHALL NOT compare it with a campaign date. When a combat outcome is applied to a campaign, the system SHALL record the in-game application day (`appliedOn`, the campaign date at application) on the entry it keeps in `recentlyAppliedOutcomes`, on every application path. Retention of applied outcomes SHALL be counted in calendar days from `appliedOn`. The field SHALL be additive: a save without it SHALL load, and a reader that does not know it SHALL ignore it.

#### Scenario: A battle counts on an era campaign

- **GIVEN** a campaign dated in an era far from the wall clock
- **WHEN** a won battle derived with the production wall-clock `capturedAt` is applied and the morale processor runs
- **THEN** company morale SHALL move up one step, and a lost battle SHALL move it down one step
- **AND** the outcome SHALL remain in `recentlyAppliedOutcomes`

#### Scenario: A battle counts on a new campaign's first day and on a lagging campaign

- **GIVEN** a campaign created at the wall clock, or one whose date lags the wall clock
- **WHEN** a battle fought after the campaign's current instant is applied
- **THEN** it SHALL be counted once, however the campaign date compares with the wall clock

#### Scenario: Applied outcomes are retained for 31 in-game days

- **GIVEN** an outcome applied on day 0
- **WHEN** the morale processor runs on day 31
- **THEN** the outcome SHALL still be in `recentlyAppliedOutcomes`
- **AND WHEN** it runs on day 32 the outcome SHALL be removed
- **AND** the outcome SHALL be counted for morale once

#### Scenario: An old save loads

- **GIVEN** a save whose applied outcomes have no `appliedOn`
- **WHEN** it is loaded
- **THEN** each such entry SHALL be stamped with the loaded campaign's date, none SHALL be dropped, and `capturedAt` SHALL NOT be read to date it

### Requirement: Single Open Refit Admission

The refit owner SHALL define active as in-progress and open as proposed or active. The campaign action SHALL refuse a new order for a unit with an open order, an unowned unit, a stale campaign context or a guest mirror before mutation.

#### Scenario: A proposed order reserves its unit

- **GIVEN** a unit with a proposed or in-progress order
- **WHEN** another order is committed for that unit
- **THEN** the action SHALL refuse without mutation or dirty marking
- **AND** completed and cancelled history SHALL NOT prevent a later order

#### Scenario: Guest mirrors cannot author refits

- **GIVEN** a guest campaign mirror
- **WHEN** creation or cancellation is requested
- **THEN** the action SHALL refuse before changing the mirror

### Requirement: Refit Cancellation

The system SHALL allow cancellation by order ID from either open status, changing only status to cancelled. Terminal or missing orders SHALL remain unchanged. Cancellation SHALL NOT create money, inventory or configuration changes.

#### Scenario: Cancel work already started

- **GIVEN** an in-progress order with recorded hours
- **WHEN** the host cancels that order
- **THEN** its status SHALL become cancelled with all other fields preserved
- **AND** subsequent days SHALL neither advance it nor apply its target
- **AND** the saved record SHALL retain the cancelled order

### Requirement: Read-Safe Legacy Refit Conflicts

The system SHALL load and round-trip all duplicate orders without silently deduplicating them. Multiple open orders for a unit SHALL pause that unit's refit progress and report a conflict until explicit cancellations leave one open order.

#### Scenario: Resolve old duplicate orders explicitly

- **GIVEN** a saved campaign with multiple open orders for one unit
- **WHEN** the campaign loads and advances a day
- **THEN** all those orders and their hours SHALL remain intact
- **AND** other units' unconflicted refits SHALL continue
- **WHEN** the player cancels orders by ID until one open order remains
- **THEN** the remaining active order SHALL progress normally

### Requirement: Refit Cancellation Surface

The Mech Bay SHALL list every open order with progress and a Cancel Refit control. Guest controls SHALL be disabled. Labels SHALL use Title Case and messages SHALL be short sentence-case sentences, using existing bay styling. Save failures SHALL remain visible and retryable, without claiming durable success.

#### Scenario: A refit save is retried

- **GIVEN** an order was created or cancelled locally but persistence failed
- **WHEN** the player retries saving
- **THEN** the same order SHALL be saved without creating a second order
- **AND** durable success SHALL be reported only after acknowledgement
