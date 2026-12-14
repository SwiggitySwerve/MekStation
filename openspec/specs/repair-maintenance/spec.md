# repair-maintenance Specification

## Purpose

Defines repair and maintenance rules: quality grades A-F, 2d6 maintenance checks and their target numbers, quality degradation and improvement, maintenance history, and repair ticket completion, priority, GM completion and pruning.

## Requirements

### Requirement: Part Quality Grades

The system SHALL grade equipment from A (worst) to F (best), each grade modifying the maintenance TN so poor quality makes maintenance harder: A +3, B +2, C +1, D 0, E −1, F −2. New units SHALL start at D; salvaged units at C.

#### Scenario: Quality affects maintenance difficulty

- **THEN** grade A adds +3

#### Scenario: Quality affects maintenance difficulty for best quality

- **THEN** grade F adds −2

#### Scenario: New units start at standard quality

- **THEN** purchased or manufactured units start at D (0)

#### Scenario: Salvaged units have below-average quality

- **THEN** salvaged units start at C (+1)

### Requirement: Maintenance Check System

The system SHALL roll 2d6 against TN = tech skill + quality modifier + situational modifiers, record every check, and accept an injectable `RandomFn` for deterministic tests.

#### Scenario: Successful maintenance check

- **THEN** TN 8, roll 9 succeeds, may improve quality on a high margin, and is recorded

#### Scenario: Failed maintenance check

- **THEN** TN 8, roll 6 fails, degrades quality one grade toward A, and is recorded as a failure

#### Scenario: Deterministic testing with injectable random

- **THEN** the same seed gives identical outcomes

### Requirement: Quality Degradation

The system SHALL degrade quality one grade toward A on each failed check, with A as the floor.

#### Scenario: Quality degrades on failure

- **THEN** D fails to C, and the next TN modifier is +1 instead of 0

#### Scenario: Quality cannot degrade below A

- **THEN** A stays A, and a critical failure may cause additional damage

#### Scenario: Multiple failures cascade quality

- **THEN** three failures take E to D, C, then B, each check harder than the last

### Requirement: Quality Improvement

The system SHALL improve quality one grade toward F when a check succeeds by a margin of 4 or more, with F as the ceiling.

#### Scenario: Quality improves on high success

- **THEN** D at TN 8 rolling 12 (margin 4) becomes E, and the next modifier is −1

#### Scenario: Quality cannot improve above F

- **THEN** F stays F and the success is recorded

#### Scenario: Marginal success does not improve quality

- **THEN** D at TN 8 rolling 9 (margin 1) stays D

### Requirement: Tech Skill Integration

The system SHALL include the tech's Tech skill value in the maintenance TN, so a better-skilled tech maintains more easily.

#### Scenario: Skilled tech improves maintenance success

- **THEN** Tech 5 on a D unit makes maintenance easier than an unskilled tech

#### Scenario: Unskilled tech struggles with maintenance

- **THEN** a lower-skilled tech (value 2) finds maintenance harder than a skilled one

### Requirement: Maintenance History Tracking

The system SHALL record per unit, in date order, each check's date, tech, roll, TN, margin, outcome, and quality before and after.

#### Scenario: Record maintenance check details

- **THEN** applying a result appends a record with those fields

#### Scenario: Query maintenance history

- **THEN** all records are available in date order, showing quality progression

### Requirement: Maintenance Target Number Calculation

The system SHALL compute TN = tech skill + quality modifier + mode penalty + quirks modifier + overtime modifier + shorthanded modifier. Rush mode SHALL add +1; extra time SHALL add −1.

#### Scenario: Calculate TN with all modifiers

- **THEN** tech 5, quality D, normal mode, no other modifiers gives TN 5

#### Scenario: Rush mode increases difficulty

- **THEN** rush adds +1

#### Scenario: Extra time decreases difficulty

- **THEN** extra time adds −1

### Requirement: Modifier Breakdown Visibility

The system SHALL list every modifier's name and value for each maintenance check, with the TN shown as their sum.

#### Scenario: View modifier breakdown

- **THEN** a completed check shows each named modifier and the total TN

### Requirement: Repair Ticket Completion

A registered daily repair-progress processor SHALL spend available tech-hours on tickets; a ticket reaching zero remaining hours SHALL become `completed`, restore its recorded armor/structure (clamped to each location's maximum), and recompute the unit's `combatReady`. Completion SHALL be deterministic and idempotent. This processor SHALL be the only completion authority; `useRepairStore.advanceRepairs` SHALL NOT complete tickets in parallel.

#### Scenario: Tech-hours advance a queued ticket to completion

- **THEN** over enough days a ticket moves `queued → in-progress → completed`, restores its points within maxima, and recomputes `combatReady`

#### Scenario: Completion is idempotent across pipeline re-runs

- **THEN** re-running the day leaves a completed ticket completed without restoring again

#### Scenario: A ticket whose required part is unavailable waits

- **THEN** a ticket whose part is not in inventory does not complete until the part is available

#### Scenario: Tech-hour budget is exhausted across competing tickets

- **THEN** when tickets need more hours than the day provides, the budget is spent and the unfunded remainder waits for later days

### Requirement: Repair Ticket Queue Priority

The player SHALL be able to order `ICampaign.repairQueue`. Reordering SHALL write ascending `priority` ordinals (0, 1, 2, ...) to the named tickets only, changing no other field and leaving unnamed tickets' priorities as they were. The processor SHALL fund tickets by ascending `priority`, then `createdAt`, with tickets lacking `priority` last, and SHALL NOT change the stored queue order.

#### Scenario: Reorder writes priority ordinals

- **THEN** reordering A, B, C to C, A, B gives C 0, A 1, B 2 and changes nothing else

#### Scenario: Tickets not named keep their priority

- **THEN** unnamed tickets keep their `priority`

#### Scenario: Higher-priority tickets are funded first

- **GIVEN** two parts-ready tickets needing more hours than available, where the later-created, second-in-queue ticket has the lower `priority`
- **THEN** that ticket is funded first and completes, the other stays in progress, and the stored `repairQueue` order is unchanged

### Requirement: Campaign Repair Ticket Completion

Campaign repair tickets SHALL restore their unit through the shared repair rules and consume their required parts exactly once, whether completed normally or by the GM. GM completion SHALL skip work hours but SHALL be blocked by missing required parts or missing unit state. Matched-part semantics are unchanged.

#### Scenario: GM completes a repair

- **THEN** the unit is repaired within its caps, parts are consumed once, and the ticket has zero hours remaining

#### Scenario: Missing parts prevent completion

- **THEN** previewing GM completion without the parts is blocked and changes nothing

### Requirement: Safe Terminal Repair Ticket Pruning

Repair processing SHALL prune completed or cancelled tickets only when no pending or recently applied outcome references their source match, without reapplying repairs, consuming parts, or altering the processed battle ledger.

#### Scenario: Old save cleanup

- **THEN** unreferenced terminal tickets in an old save are dropped on the next save without changing damage or parts

#### Scenario: References protect terminal tickets

- **THEN** terminal tickets referenced by pending or recently applied outcomes remain

#### Scenario: Reprocessing after pruning

- **THEN** reprocessing an outcome whose tickets were pruned creates no duplicates, repeats no repairs, and consumes no parts

### Requirement: GM Repair Ticket Correction Proof

The Wave 8 campaign ledger QC proof SHALL continue to cover GM repair ticket corrections.

#### Scenario: Repair ticket correction proof covers restoration and removal

- **THEN** the validator checks source and test anchors proving tickets can be restored, patched, or removed through approved projected effects

### Requirement: Outstanding repairs at solo settlement

The solo source SHALL calculate new repair work against the unit's construction limits after accounting for work already committed by active tickets. It SHALL preserve the actual damaged condition until work is performed. Completed and cancelled tickets SHALL reserve no future work.

#### Scenario: The second battle causes no additional loss

- **WHEN** a survivor returns with the same deficits and the original tickets are still queued
- **THEN** settlement retains those tickets and creates no duplicates

#### Scenario: Additional loss on a unit under repair

- **WHEN** a later battle increases a deficit with existing active tickets
- **THEN** only the uncovered deficit for that unit and location, bin or component can produce additional work
