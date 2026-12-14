# day-progression Specification

## Purpose

Defines day advancement: the phased processor pipeline and the daily, weekly and monthly rules it runs — healing, contracts, costs, monthly finances, turnover, maintenance, acquisition, training, aging, awards, random events, markets — plus reports and previews.

## Requirements

### Requirement: Day Advancement

The system SHALL advance the campaign date one day through a registry of self-registering processors run in deterministic phase order, including monthly financial processing on the 1st of each month.

#### Scenario: Advance date by one day

- **THEN** `advanceDay` moves 2025-01-15 to 2025-01-16

#### Scenario: Process multiple daily events via pipeline

- **THEN** all registered processors run in phase order (healing, contract payments, daily costs) and a DayReport is returned

#### Scenario: Day report contains all events

- **THEN** DayReport has `personnelHealed`, `contractPayments`, `dailyCosts`, `date`, and `allEvents` from every processor

#### Scenario: Process monthly financial events on 1st of month

- **GIVEN** 2025-01-31 with `useRoleBasedSalaries`
- **THEN** advancing to 2025-02-01 processes salaries, overhead, food and housing, loan payments, and taxes

#### Scenario: Skip monthly financial processing on non-1st days

- **THEN** on the 15th only daily maintenance costs are processed

### Requirement: Personnel Healing

The system SHALL heal personnel daily using the selected medical system (Standard/Advanced/Alternate), with doctor skill checks and capacity limits. Injuries heal independently; permanent injuries never heal.

#### Scenario: Reduce injury duration

- **THEN** `daysToHeal` drops according to the medical-system outcome

#### Scenario: Heal completed injuries

- **THEN** an injury at `daysToHeal` 1 that passes its check reaches 0 and is removed

#### Scenario: Return to active status

- **THEN** when the last injury heals the person becomes ACTIVE with `daysToWaitForHealing` 0

#### Scenario: Multiple injuries heal independently

- **THEN** injuries at [5, 10, 15] are each checked separately

#### Scenario: Medical system determines healing rate

- **THEN** under STANDARD a doctor Medicine check decides whether an injury heals

#### Scenario: Doctor capacity affects treatment

- **THEN** a doctor with 30 patients against capacity 25 takes an overload penalty

#### Scenario: Natural healing for unassigned patients

- **THEN** a patient without a doctor rolls natural healing every `naturalHealingWaitingPeriod` days

### Requirement: Contract Processing

The system SHALL credit scheduled contract payments (recording a transaction) and expire contracts past `endDate` as SUCCESS or FAILED by completion.

#### Scenario: Credit monthly payment

- **THEN** a payment due today is credited and recorded

#### Scenario: Expire completed contract

- **THEN** a contract that ended yesterday becomes SUCCESS or FAILED

#### Scenario: No payment on non-payment days

- **THEN** nothing is credited when the next payment is 15 days away

### Requirement: Daily Costs

The system SHALL deduct daily salary (500 C-bills per active person × `salaryMultiplier`) and maintenance (100 per unit × `maintenanceCostMultiplier`) costs as one recorded transaction; `payForSalaries` false zeroes salaries.

#### Scenario: Calculate salary costs

- **THEN** 10 personnel at 1.0 cost 5000

#### Scenario: Calculate maintenance costs

- **THEN** 8 units at 1.0 cost 800

#### Scenario: Deduct total daily costs

- **THEN** 5000 + 800 = 5800 is deducted and recorded

#### Scenario: Respect campaign options

- **THEN** `payForSalaries` false gives salary cost 0

### Requirement: Healing Rate Modifiers

The system SHALL reduce `daysToHeal` per day by `healingRateMultiplier`.

#### Scenario: Normal healing rate

- **THEN** 1.0 takes 10 to 9

#### Scenario: Faster healing rate

- **THEN** 2.0 takes 10 to 8

#### Scenario: Slower healing rate

- **THEN** 0.5 reduces by 0.5 (rounded to 0 or 1 by the implementation)

### Requirement: Cost Multipliers

The system SHALL apply `salaryMultiplier` and `maintenanceCostMultiplier` to the base daily rates.

#### Scenario: Increased salary multiplier

- **THEN** 10 × 500 × 1.5 = 7500

#### Scenario: Reduced maintenance multiplier

- **THEN** 8 × 100 × 0.5 = 400

#### Scenario: Combined multipliers

- **THEN** salary 1.2 and maintenance 0.8 each apply to their own base

### Requirement: Day Report Generation

The system SHALL report every event of the advanced day.

#### Scenario: Report includes personnel healed

- **THEN** 3 completed healings give `personnelHealed` 3

#### Scenario: Report includes contract payments

- **THEN** 2 payments (150000 total) give 2 `contractPayments` records

#### Scenario: Report includes daily costs

- **THEN** 5800 in costs gives `dailyCosts` 5800

#### Scenario: Report includes date

- **THEN** `date` is the new day (2025-01-16)

### Requirement: Pure Function Design

The system SHALL implement day advancement as a pure, deterministic function returning a new campaign.

#### Scenario: Original campaign unchanged

- **THEN** the input campaign is not mutated

#### Scenario: New campaign returned

- **THEN** a new campaign with updated state is returned

#### Scenario: Deterministic with same inputs

- **THEN** identical inputs give identical results

### Requirement: Edge Case Handling

The system SHALL handle empty and underfunded days without errors.

#### Scenario: No personnel to heal

- **THEN** no wounded personnel gives `personnelHealed` 0

#### Scenario: No active contracts

- **THEN** no contracts gives empty `contractPayments`

#### Scenario: Insufficient funds for costs

- **THEN** balance 1000 with 5000 costs either goes negative or raises an error, per campaign options

#### Scenario: Permanent injuries do not heal

- **THEN** a `permanent` injury keeps its `daysToHeal`

### Requirement: Test Coverage

The system SHALL have tests covering healing, contract payments, daily costs, date advancement, edge cases, and the end-to-end flow.

#### Scenario: All event types tested

- **THEN** each event type is covered

#### Scenario: Edge cases tested

- **THEN** no personnel, no contracts, and negative balance are covered

#### Scenario: Integration tests verify end-to-end

- **THEN** the full advancement flow is covered

### Requirement: Day Processing Phases

The system SHALL run 10 phases in ascending order — SETUP=0, PERSONNEL=100, FACILITIES, MARKETS, MISSIONS, UNITS, FORCES, FINANCES, EVENTS, CLEANUP=900 — with processors in one phase running in registration order.

#### Scenario: Phase ordering is deterministic

- **THEN** processors run in ascending phase order

#### Scenario: Multiple processors in same phase

- **THEN** same-phase processors run in registration order

### Requirement: Processor Registration

The system SHALL provide a `DayPipelineRegistry` with `register`, `unregister(id)`, and `getProcessorsByPhase`.

#### Scenario: Register a processor

- **THEN** a registered `IDayProcessor` runs during `processDay`

#### Scenario: Unregister a processor

- **THEN** `unregister("healing")` stops it running

#### Scenario: Get processors by phase

- **THEN** `getProcessorsByPhase(DayPhase.PERSONNEL)` returns only PERSONNEL processors

### Requirement: Processor Interface

The system SHALL define `IDayProcessor` with `id`, `phase`, `displayName`, and a pure `process(campaign, date)` returning `IDayProcessorResult` (new campaign plus events).

#### Scenario: Processor returns updated campaign state

- **THEN** a healing processor returns the updated campaign and healing events

#### Scenario: Processor is a pure function

- **THEN** the input campaign is not mutated

### Requirement: Campaign State Chaining

The system SHALL pass each processor's output campaign to the next. If any processor throws, the day SHALL fail atomically.

#### Scenario: Sequential state updates

- **THEN** A gets S0→S1, B gets S1→S2, C gets S2→S3, and the result is S3

#### Scenario: Processor failure fails the day

- **GIVEN** B throws
- **THEN** B's error is reported with its id, C does not run, the input campaign is returned unchanged, the date does not advance, and the caller does not save
- **AND** a co-op host computes the day before being asked to commit, so it is never told the day advanced

### Requirement: Built-in Processors

`registerBuiltinProcessors()` SHALL register "healing" (PERSONNEL), "contracts" (MISSIONS), and "daily_costs" (FINANCES).

#### Scenario: Healing processor registered

- **THEN** "healing" is in PERSONNEL

#### Scenario: Contract processor registered

- **THEN** "contracts" is in MISSIONS

#### Scenario: Daily costs processor registered

- **THEN** "daily_costs" is in FINANCES

### Requirement: Multi-Day Advancement

`advanceDays(campaign, n)` SHALL process n days sequentially, chaining state and returning one DayReport per day; a negative balance SHALL not stop advancement but SHALL emit warnings.

#### Scenario: Advance multiple days

- **THEN** 7 days from 2025-01-15 return reports for 2025-01-16 through 2025-01-22

#### Scenario: Each day uses previous day's state

- **THEN** 10,000 with 2,000/day becomes 8,000, 6,000, 4,000

#### Scenario: Negative balance does not stop advancement

- **THEN** 1,000 with 5,000/day becomes −4,000 then −9,000 with warning events

### Requirement: Store Integration

The campaign store's `advanceDay()` SHALL run the pipeline, update store state, return the DayReport, and persist the result.

#### Scenario: Store calls pipeline

- **THEN** the store state reflects the pipeline result and a DayReport is returned

#### Scenario: Store persists updated campaign

- **THEN** the updated campaign is persisted after processing

### Requirement: Day Report Panel UI

The system SHALL provide a UI component to display day advancement reports with healing, costs, and contract events. When more than one day is advanced at once, the panel SHALL display an aggregated summary AND a per-day breakdown listing each day's date, costs, healed personnel, expired contracts, and turnover departures. Days with no events SHALL be compressed so that advancing many days does not render one section per event-less day.

#### Scenario: Display day report after advancement

- **GIVEN** a campaign dashboard page
- **WHEN** the user clicks "Advance Day" and day advancement completes
- **THEN** a DayReportPanel is displayed showing personnel healed, contracts expired, and daily costs breakdown

#### Scenario: Advance week button

- **GIVEN** a campaign dashboard page
- **WHEN** the user clicks "Advance Week"
- **THEN** advanceDays(7) is called and an aggregated summary of all 7 days is displayed
- **AND** a per-day breakdown is displayed alongside the aggregate, listing each day's date and its own costs, healed personnel, expired contracts, and turnover departures

#### Scenario: Advance month button

- **GIVEN** a campaign dashboard page
- **WHEN** the user clicks "Advance Month"
- **THEN** advanceDays(30) is called and an aggregated summary of all 30 days is displayed
- **AND** a per-day breakdown is displayed alongside the aggregate, with event-less days compressed so the panel does not render 30 empty sections

#### Scenario: Per-day breakdown shows each event day

- **GIVEN** a multi-day advance whose reports include days with events (costs, healing, expired contracts, or turnover) and days with no events
- **WHEN** the DayReportPanel renders the multi-day report
- **THEN** each day with events SHALL appear as its own per-day section identified by that day's date
- **AND** each per-day section SHALL show that day's costs, healed personnel, expired contracts, and turnover departures
- **AND** the aggregated totals summary SHALL still be displayed

#### Scenario: Event-less days are compressed

- **GIVEN** a multi-day advance in which one or more days have no events
- **WHEN** the DayReportPanel renders the multi-day report
- **THEN** the event-less days SHALL be compressed rather than rendered as full per-day sections
- **AND** the per-day breakdown SHALL remain readable for a 30-day advance

### Requirement: Day Report Notifications Option

The system SHALL provide `enableDayReportNotifications`; when false the panel is not shown but the DayReport is still returned.

#### Scenario: Day report notifications enabled

- **THEN** true shows the DayReportPanel after processing

#### Scenario: Day report notifications disabled

- **THEN** false hides the panel and still returns the DayReport

### Requirement: Singleton Registry Pattern

The system SHALL expose one `DayPipelineRegistry` via `getDayPipeline()`, created lazily and reset by `_resetDayPipeline()` for tests.

#### Scenario: Get singleton instance

- **THEN** the first call creates the instance

#### Scenario: Singleton returns same instance

- **THEN** later calls return the same instance

#### Scenario: Reset singleton for testing

- **THEN** after `_resetDayPipeline()` the next call creates a fresh instance

### Requirement: Backward Compatibility

The system SHALL convert pipeline results to the legacy DayReport and keep `processHealing`, `processContracts`, and `processDailyCosts` exported.

#### Scenario: Convert pipeline result to legacy DayReport

- **THEN** `convertToLegacyDayReport(result)` returns `healedPersonEvents`, `expiredContracts`, `dailyCosts`, `allEvents`

#### Scenario: Existing tests continue to pass

- **THEN** the existing `dayAdvancement.test.ts` suite passes unmodified

#### Scenario: Exported functions remain available

- **THEN** the three legacy functions remain exported and working

### Requirement: Turnover Processor Registration

The system SHALL register a "turnover" processor in PERSONNEL when turnover is enabled; it runs on the configured schedule, checks all eligible personnel, and emits departure events.

#### Scenario: Register turnover processor

- **THEN** "turnover" is registered in PERSONNEL and respects campaign turnover options

#### Scenario: Turnover processor executes on schedule

- **THEN** with "monthly" frequency it runs on the 1st and emits departure events

### Requirement: Configurable Turnover Frequency

The system SHALL support turnover frequency weekly (Mondays), monthly (1st), quarterly, annually, or never; other days SHALL not run checks.

#### Scenario: Weekly turnover checks

- **THEN** weekly runs on Mondays

#### Scenario: Monthly turnover checks

- **THEN** monthly runs on the 1st

#### Scenario: Turnover disabled

- **THEN** never runs no checks

#### Scenario: Skip non-scheduled days

- **THEN** monthly does not run on the 15th

### Requirement: Maintenance Processor Registration

When maintenance is enabled, the system SHALL schedule maintenance in the UNITS phase, check all active units on the configured dates and emit failure events.

#### Scenario: Register maintenance processor

- **THEN** "maintenance" is registered and respects campaign maintenance options

#### Scenario: Maintenance processor executes on schedule

- **THEN** with "monthly" frequency it runs on the 1st over all active units

### Requirement: Configurable Maintenance Frequency

The system SHALL support maintenance frequency weekly (Mondays), monthly (1st), quarterly, annually, or never; other days SHALL not run checks.

#### Scenario: Weekly maintenance checks

- **THEN** weekly runs on Mondays

#### Scenario: Monthly maintenance checks

- **THEN** monthly runs on the 1st

#### Scenario: Maintenance disabled

- **THEN** never runs no checks

#### Scenario: Skip non-scheduled days

- **THEN** monthly does not run on the 15th

### Requirement: Maintenance Event Generation

The system SHALL emit `maintenance_failure` (unit, quality before/after, roll), `maintenance_quality_improved` (unit, new grade), and `maintenance_critical_failure` (unit, damage, quality loss) events.

#### Scenario: Generate event for maintenance failure

- **THEN** a failed check emits `maintenance_failure`

#### Scenario: Generate event for quality improvement

- **THEN** a high-margin success that improves quality emits `maintenance_quality_improved`

#### Scenario: Generate event for critical failure

- **THEN** a critical failure emits `maintenance_critical_failure`

### Requirement: Acquisition Day Processing

The system SHALL run an acquisition processor daily when `useAcquisitionSystem` is true, attempting pending acquisitions, delivering arrivals, and emitting events for successes, failures, and deliveries.

#### Scenario: Acquisition processor runs daily

- **THEN** enabled, it attempts, delivers, and emits events

#### Scenario: Acquisition processor is skipped when disabled

- **THEN** disabled, it returns immediately

#### Scenario: Acquisition events are emitted

- **THEN** each roll outcome and delivery emits an event

### Requirement: Monthly Financial Processing

On the 1st of each month with role-based salaries enabled, the system SHALL deduct role-based salaries for active personnel, overhead (overhead percent × total monthly salary), food and housing per person by rank tier, loan payments (updating loan balances), and taxes on profits when `useTaxes`; each SHALL appear as a DayReport event.

#### Scenario: Process monthly salaries

- **THEN** salaries for all active personnel are deducted

#### Scenario: Process monthly overhead

- **THEN** 50,000 salary at 5% deducts 2,500

#### Scenario: Process food and housing costs

- **THEN** each person is charged by rank tier

#### Scenario: Process loan payments

- **THEN** two loans each pay and update their balances

#### Scenario: Process taxes

- **THEN** positive profits with `useTaxes` are taxed

#### Scenario: Financial events appear in day report

- **THEN** the report lists salary, overhead, food/housing, loan, and tax events

### Requirement: Daily Cost Processor Gating

With `useRoleBasedSalaries` true the daily cost processor SHALL skip salaries (paid monthly) and still deduct maintenance; with it false it SHALL deduct both.

#### Scenario: Daily cost processor skips salaries when role-based enabled

- **THEN** no daily salary is deducted

#### Scenario: Daily cost processor continues maintenance costs

- **THEN** daily maintenance is still deducted

#### Scenario: Daily cost processor works normally when role-based disabled

- **THEN** salary and maintenance are both deducted

### Requirement: Vocational Training Processing

The system SHALL increment `vocationalXPTimer` daily; at 30 days it SHALL roll 2d6 against `vocationalXPTargetNumber` (default 7), award `vocationalXP` (default 1) on success, and reset the timer either way.

#### Scenario: Vocational check runs monthly

- **THEN** at 30 days a success awards XP and resets the timer

#### Scenario: Failed roll resets timer

- **THEN** a roll below TN awards nothing and resets the timer

#### Scenario: Timer increments daily

- **THEN** 15 becomes 16

### Requirement: Aging Day Processing

On a person's birthday the system SHALL compute age, apply milestone modifiers when a milestone is crossed, and emit aging events; other days SHALL do nothing.

#### Scenario: Aging processor runs on birthday

- **THEN** crossing a milestone applies modifiers and emits events

#### Scenario: Non-birthday skips processing

- **THEN** no modifiers and no events

### Requirement: Monthly Auto-Awards Processor

On the 1st of each month the system SHALL check every enabled award category for eligible personnel and grant qualifying awards, each reported as `IAwardGrantedEvent` (person, award, category, trigger type). Other days SHALL return immediately; manual granting SHALL work regardless.

#### Scenario: Monthly auto-award check

- **THEN** enabled categories are checked and awards granted on the 1st

#### Scenario: Skip non-1st days

- **THEN** the 15th performs no checks

#### Scenario: Opt-in via campaign option

- **THEN** all categories disabled grants nothing automatically

#### Scenario: Auto-award events in day report

- **THEN** each grant appears as an `IAwardGrantedEvent`

### Requirement: Random Events Processing

The system SHALL register 'random-events' in EVENTS and route by frequency: life events daily (`useLifeEvents`), prisoner events Mondays by capacity and overflow (`usePrisonerEvents`), contract events on the 1st for active contracts (`useContractEvents`), and Gray Monday on its historical dates (`simulateGrayMonday`, e.g. 3132-08-09, debiting 99% of balance). Disabled categories produce nothing; events enter `allEvents` with category, severity, and effects.

#### Scenario: Random events processor registered

- **THEN** 'random-events' is in `DayPhase.EVENTS`

#### Scenario: Life events fire daily

- **THEN** life events are checked every day

#### Scenario: Prisoner events fire on Mondays

- **THEN** prisoner events run on Mondays

#### Scenario: Contract events fire on 1st of month

- **THEN** contract events run on the 1st for every active contract

#### Scenario: Gray Monday fires on specific dates

- **THEN** 3132-08-09 generates a bankruptcy event debiting 99% of balance

#### Scenario: Disabled event categories produce no events

- **THEN** disabled prisoner events produce nothing on Monday

#### Scenario: Random events included in day report

- **THEN** generated events appear in `allEvents`

### Requirement: Market Processors

The system SHALL register 'unit-market', 'personnel-market', and 'contract-market' in `DayPhase.MARKETS`, and report refreshes with offer counts in `allEvents`.

#### Scenario: Unit market processor registered

- **THEN** 'unit-market' is in MARKETS

#### Scenario: Personnel market processor registered

- **THEN** 'personnel-market' is in MARKETS

#### Scenario: Contract market processor registered

- **THEN** 'contract-market' is in MARKETS

#### Scenario: Market events included in day report

- **THEN** refresh events with offer counts appear in `allEvents`

### Requirement: Time Cascade Day Processor QC Coverage

The system SHALL keep command-backed QC proof for the processors and campaign roots used by GM time-cascade projection.

#### Scenario: Validator proves time-cascade day processors

- **THEN** the validator checks anchors for repair progress, contract, daily costs, unit market, personnel market, and contract market processors, and focused tests for contract, daily cost, repair progress, and market behaviour

#### Scenario: Validator proves campaign roots

- **THEN** the proof covers campaign date, current system, repair queue, parts inventory, unit combat state, finances, missions, loans, and the three market roots

### Requirement: Time cascade preview for logistics

The system SHALL preview multi-day logistics sequentially without mutating campaign state until the command is approved.

#### Scenario: Preview travel days without mutation

- **THEN** a multi-day route preview yields day-by-day projected reports (repairs, medical recovery, contracts, daily costs, queued battle outcomes) without changing the campaign

#### Scenario: Commit reuses cascade semantics

- **THEN** the committed reports use the same processors and order as the preview
