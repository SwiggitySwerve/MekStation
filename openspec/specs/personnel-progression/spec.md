# personnel-progression Specification

## Purpose

Defines personnel progression: XP sources, trait cost multipliers, aging milestones, special ability acquisition, the vocational training timer and XP bookkeeping.

## Requirements

### Requirement: XP Source Configuration

The system SHALL make 8 XP sources configurable: `scenarioXP`, `killXPAward`, `taskXP`, `vocationalXP`, `adminXP`, `missionFailXP`, `missionSuccessXP` and `missionOutstandingXP`, with thresholds `killsForXP` and `nTasksXP`. Education XP exists as a stub that returns null until an academy system exists.

#### Scenario: All XP sources are configurable

- **THEN** all 8 award options and both thresholds are configurable

#### Scenario: Education XP is stubbed

- **THEN** the education XP function exists and returns null

### Requirement: Trait Multiplier System

The system SHALL add applicable modifiers to 100% of base cost. Slow Learner adds 20 percentage points and Fast Learner subtracts 20. On tech skills only, Gremlins adds 10 and Tech Empathy subtracts 10. Clamp the multiplier to at least 0.1, multiply once, round to the nearest whole XP (ties up) and charge at least 1 XP.

MekHQ `e7adc2c6f`, `Person.java:6671–6693`, defines the additive trait adjustments. MekStation uses a base multiplier of 1 and applies the minimums above.

#### Scenario: Fast Learner reduces all skill costs

- **THEN** Fast Learner alone gives a multiplier of 0.8 on any skill

#### Scenario: Gremlins only affects tech skills

- **THEN** tech-mech costs ×1.1
- **AND** gunnery is unaffected

#### Scenario: Minimum cost is 1 XP

- **THEN** Fast Learner and Tech Empathy together give a tech skill multiplier of 0.7. A base cost of 25 becomes 18 XP and a base cost of 1 stays at 1 XP.

### Requirement: Aging Milestone System

The system SHALL define 10 aging milestones (<25, 25-30, 31-40, 41-50, 51-60, 61-70, 71-80, 81-90, 91-100, 101+) whose attribute modifiers accumulate. On turning 61, a person without Toughness gains `glassJaw` and a person without Fast Learner gains `slowLearner`.

#### Scenario: Milestones cover full age range

- **THEN** all 10 brackets exist

#### Scenario: Attribute modifiers are cumulative

- **THEN** crossing from 51-60 to 61-70 adds the new modifiers and keeps the earlier ones

#### Scenario: Glass Jaw applied at 61 unless Toughness

- **THEN** turning 61 without Toughness sets `glassJaw`

#### Scenario: Slow Learner applied at 61 unless Fast Learner

- **THEN** turning 61 without Fast Learner sets `slowLearner`

### Requirement: Special Ability Acquisition

The system SHALL grant SPAs by veterancy, coming-of-age or purchase. The first time a person reaches Veteran, a veterancy SPA roll is made and `hasGainedVeterancySPA` is set. Turning 16 triggers a coming-of-age SPA roll. A purchase deducts the SPA's `xpCost` from `xp` and adds the ability.

#### Scenario: Veterancy SPA on reaching Veteran level

- **THEN** the first Veteran level triggers a roll and sets `hasGainedVeterancySPA`

#### Scenario: Coming-of-age SPA at age 16

- **THEN** turning 16 triggers an SPA roll

#### Scenario: Purchase SPA with XP

- **THEN** `xpCost` is deducted from `xp`
- **AND** the SPA is added

### Requirement: Vocational Training Timer

The system SHALL increment `vocationalXPTimer` daily for eligible personnel. When it reaches `vocationalXPCheckFrequency` (default 30), a check is made and the timer resets to 0 whatever the outcome. POW and KIA personnel neither increment nor check.

#### Scenario: Timer increments daily

- **THEN** 10 becomes 11 after a day

#### Scenario: Timer resets after check

- **THEN** at the check frequency the check runs and the timer resets to 0

#### Scenario: Ineligible personnel skip timer

- **THEN** POW or KIA: no increment
- **AND** no check

### Requirement: XP Application

The system SHALL add awarded XP to both `xp` and `totalXpEarned`. Spending reduces only `xp`.

#### Scenario: XP award updates both totals

- **THEN** awarding 5 changes `xp` 10 → 15
- **AND** `totalXpEarned` 50 → 55

#### Scenario: Spending XP only affects current total

- **THEN** spending 10 changes `xp` 15 → 5
- **AND** `totalXpEarned` stays 55
