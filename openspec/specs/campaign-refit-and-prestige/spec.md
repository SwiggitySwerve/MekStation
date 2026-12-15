# campaign-refit-and-prestige Specification

## Purpose

Defines refit and prestige rules: refit orders, classification, estimates, construction gate, daily progress, admission and cancellation; per-unit prestige; the company morale state machine; and the applied-outcome time domain.

## Requirements
### Requirement: Refit Order Model

The system SHALL model `IRefitOrder` with `unitId`, `targetConfiguration`, `refitClass`, `estimatedCost`, `estimatedHours`, `hoursCompleted`, and `status`, starting `proposed`.

#### Scenario: A refit order carries the required fields

- **THEN** a committed refit creates an order with those fields in `proposed`

### Requirement: Refit Classification

`classifyRefit` SHALL diff current against target configuration and return the least-disruptive class covering the change.

#### Scenario: An equipment swap classifies as equipment-swap

- **THEN** an equipment-only difference is `EquipmentSwap`

#### Scenario: A structural change classifies as chassis-conversion

- **THEN** an engine or internal-structure change is `ChassisConversion`

### Requirement: Refit Cost and Hours Estimation

The system SHALL estimate C-bill cost and tech-hours deterministically from the configuration diff and a per-class multiplier, fixing the estimate at commit.

#### Scenario: A heavier refit class costs more

- **THEN** chassis conversion exceeds equipment swap in both cost and hours on comparable units

#### Scenario: Estimation is deterministic

- **THEN** the same diff always gives the same estimate

### Requirement: Refit Construction Validation Gate

A refit order SHALL advance to `in-progress` only if its target passes construction validation; otherwise it stays `proposed` and surfaces the errors.

#### Scenario: A valid target advances the order

- **THEN** a valid target moves the order to `in-progress`

#### Scenario: An invalid target blocks the order

- **THEN** an invalid target stays `proposed` with its validation errors shown

### Requirement: Refit Day Processor

Each day the refit processor SHALL add the day's available tech-hours to each in-progress order; on reaching `estimatedHours` the order SHALL become `completed`, the unit's configuration SHALL become `targetConfiguration`, and a day event SHALL be emitted.

#### Scenario: A refit advances each day

- **THEN** `hoursCompleted` grows by the day's tech-hours

#### Scenario: A refit completes and swaps the configuration

- **THEN** at the budget the order completes, the configuration is replaced, and an event is emitted

#### Scenario: No active refits is a no-op

- **THEN** without in-progress orders the campaign is unchanged

### Requirement: Refit Launch from the Mech Bay

The Mech Bay SHALL offer a refit flow that shows the class and estimate for a chosen target and commits a `proposed` order, which advances to `in-progress` on passing validation.

#### Scenario: Launching a refit shows class and estimate

- **THEN** selecting a target shows its class, cost, and hours

#### Scenario: Committing a refit creates an order

- **THEN** committing creates a `proposed` order that advances on validation pass

### Requirement: Unit Prestige Score

The system SHALL keep a bounded per-unit prestige score, updated when an outcome is applied: raised by victories and notable performance, lowered by heavy damage and crew loss, never past its bounds.

#### Scenario: A victory raises prestige

- **THEN** a win raises the unit's prestige

#### Scenario: Heavy damage lowers prestige

- **THEN** heavy damage lowers it

#### Scenario: Prestige stays within bounds

- **THEN** signals at the maximum or minimum do not exceed the bounds

### Requirement: Company Morale State Machine

The system SHALL model company morale as an ordered state machine moving at most one step per day from enumerated signals. Victories raise morale one step; defeats, missed pay, or desertions lower it one step. Paying daily costs SHALL be the baseline and never raise morale or offset a defeat or desertion; a day with no daily-costs event gives no pay signal. Each applied outcome SHALL move morale exactly once, on its first evaluation, even across save/load. This pay rule is an application design rule (Root ruling K-M4), not a MekHQ port.

#### Scenario: Morale moves at most one step per day

- **THEN** several negative signals in a day move morale one step

#### Scenario: Victories raise morale

- **THEN** a recent victory below maximum moves up one step, whether or not costs were paid

#### Scenario: Defeats and missed pay lower morale

- **THEN** defeats, missed pay, or desertions above minimum move down one step, and paid costs do not offset them

#### Scenario: Paid costs are the baseline

- **THEN** a solvent company paying daily with no battles or desertions never changes morale

#### Scenario: A day with no costs event is neutral

- **THEN** no costs event gives no pay signal

#### Scenario: No signal yields no transition

- **THEN** no signals leaves morale unchanged

#### Scenario: Each applied outcome counts once

- **THEN** an outcome staying in the recently-applied window moves morale only on its first evaluation, including after reload

#### Scenario: A morale change emits a day event

- **THEN** each transition emits an event whose reason names only the moving signals (victories, defeats, missed pay, desertions), never paid costs

### Requirement: Prestige and Morale UI Surface

The system SHALL provide a read-only Prestige & Morale page showing current morale, recent transitions, and per-unit prestige, with no editing controls.

#### Scenario: The surface shows morale and prestige

- **THEN** current morale, recent transitions, and each unit's prestige are shown

#### Scenario: The surface exposes no mutation controls

- **THEN** morale and prestige cannot be edited there

### Requirement: Applied Outcome Time Domain

`ICombatOutcome.capturedAt` SHALL be treated as a wall-clock derivation instant and never compared with a campaign date. Every application path SHALL stamp `appliedOn` (the campaign date at application) on the `recentlyAppliedOutcomes` entry, and retention SHALL count calendar days from `appliedOn`. The field is additive: saves without it load, and readers that do not know it ignore it.

#### Scenario: A battle counts on an era campaign

- **THEN** in a campaign dated far from the wall clock, a won battle raises morale one step (a lost one lowers it) and stays in `recentlyAppliedOutcomes`

#### Scenario: A battle counts on a new campaign's first day and on a lagging campaign

- **THEN** a battle fought after the campaign's current instant counts once, whatever the date comparison

#### Scenario: Applied outcomes are retained for 31 in-game days

- **THEN** an outcome applied on day 0 is retained on day 31, removed on day 32, and counted for morale once

#### Scenario: An old save loads

- **THEN** entries lacking `appliedOn` are stamped with the loaded campaign date, none dropped, without reading `capturedAt`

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

### Requirement: Assigned refit baseline

A campaign refit SHALL resolve the assigned construction using its campaign, roster identity, source and version. A frozen design SHALL take precedence over library edits. An unreadable reference or an incompatible applied configuration SHALL prevent the editor from guessing a baseline.

#### Scenario: The library has a newer design

- **WHEN** a player opens a supported BattleMech with an assigned copy
- **THEN** the editor loads the assigned equipment and armor
- **AND** a conflicting version cannot be substituted using a matching name or ID

#### Scenario: The roster predates design binding

- **WHEN** the assignment owner confirms there is no binding
- **THEN** the existing legacy lookup remains available
- **AND** a failed lookup of a bound design cannot invoke that fallback
