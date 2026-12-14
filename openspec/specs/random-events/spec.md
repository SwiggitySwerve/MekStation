# random-events Specification

## Purpose

Defines random events: the event framework, probability engine, prisoner and life events, the Gray Monday historical event, the daily processor, effect application and option toggles.

## Requirements

### Requirement: Random Event Framework

The system SHALL type each random event with a category (PRISONER, LIFE, CONTRACT, HISTORICAL), a severity (MINOR, MAJOR, CRITICAL) and effects applied to campaign state (morale, finances, personnel status, etc.).

#### Scenario: Event has category and severity

- **THEN** every generated event has one category and one severity from those sets

#### Scenario: Event has effects

- **THEN** processing an event applies its effects to campaign state

### Requirement: Probability Engine

The system SHALL provide `rollForEvent(probability)` and `selectRandomEvent(list)` over an injectable random function, so seeded runs are deterministic.

#### Scenario: Roll for event with probability

- **THEN** probability 0.5 returns true about 50% of the time

#### Scenario: Select random event from list

- **THEN** a seeded random function selects a deterministic event

### Requirement: Prisoner Events

The system SHALL generate about 30 prisoner events (minor and major). Prisoner capacity is 5 per conventional infantry unit plus 20 per battle armor unit. Overflow above capacity raises event probability by the overflow percentage. A major breakout lets 20% of prisoners escape.

#### Scenario: Calculate prisoner capacity

- **THEN** 2 infantry + 1 battle armor = 2×5 + 1×20 = 30

#### Scenario: Prisoner overflow increases event probability

- **THEN** 40 prisoners at capacity 30 (33% overflow) raises Monday event probability by the overflow percentage

#### Scenario: Major prisoner event has escape effect

- **THEN** a breakout lets 20% of prisoners escape

### Requirement: Life Events

The system SHALL generate life events, including 4 calendar celebrations (such as New Year's Day on 01-01) and coming-of-age on a person's 16th birthday, which awards 5 XP.

#### Scenario: New Year's Day celebration

- **THEN** on 3025-01-01 a New Year's Day event is generated

#### Scenario: Coming-of-age at 16

- **THEN** born 3009-06-15, on 3025-06-15 a coming-of-age event awards 5 XP

### Requirement: Gray Monday Historical Event

The system SHALL, when `simulateGrayMonday` is enabled, simulate the Gray Monday collapse (3132-08-03 to 3132-08-12). On day 7 (3132-08-09) the bankruptcy debits 99% of the balance.

#### Scenario: Bankruptcy on Gray Monday day 7

- **THEN** on 3132-08-09 with the option on, 99% of the balance is debited

#### Scenario: No Gray Monday when disabled

- **THEN** with the option off, no event is generated

### Requirement: Random Events Day Processor

The system SHALL route random events by frequency: life events daily, prisoner events on Mondays and contract events on the 1st of the month for every active contract, each gated by its option.

#### Scenario: Life events fire daily

- **THEN** with `useLifeEvents`, life events are checked every day

#### Scenario: Prisoner events fire on Mondays

- **THEN** with `usePrisonerEvents`, prisoner events run on Mondays

#### Scenario: Contract events fire on 1st of month

- **THEN** with `useContractEvents`, contract events run on the 1st for all active contracts

### Requirement: Event Effects Application

The system SHALL apply event effects to morale, finances, personnel status and XP.

#### Scenario: Financial effect updates balance

- **THEN** balance 100,000 with a −10,000 effect becomes 90,000

#### Scenario: Prisoner escape effect reduces prisoner count

- **THEN** 50 prisoners with a 20% escape lose 10

### Requirement: Campaign Options Integration

The system SHALL provide 5 options: the `useRandomEvents` master toggle, category toggles (e.g. `usePrisonerEvents`, `useLifeEvents`, `useContractEvents`) and `simulateGrayMonday`.

#### Scenario: useRandomEvents master toggle

- **THEN** with `useRandomEvents` off, no events are generated

#### Scenario: Category-specific toggles

- **THEN** with prisoner events off and life events on, only life events are generated
