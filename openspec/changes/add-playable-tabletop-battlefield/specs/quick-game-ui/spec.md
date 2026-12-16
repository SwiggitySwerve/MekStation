## MODIFIED Requirements

### Requirement: Results Verdict Explanation

The quick game results screen SHALL present a verdict whose stated reason is consistent with the displayed battle statistics, including enough context for the player to understand why they won or lost.

#### Scenario: Turn-limit verdict shows turn context

- **GIVEN** a battle that ended with reason 'turn_limit'
- **WHEN** the results banner renders
- **THEN** it SHALL display the turns played relative to the turn limit (e.g., "Turn limit reached (9/9)")
- **AND** the displayed turns played SHALL match the Battle Statistics panel

#### Scenario: Verdict never contradicts statistics

- **GIVEN** a results screen showing 0 friendly losses and 0 enemy losses
- **WHEN** the verdict banner shows Defeat
- **THEN** the banner SHALL state the applicable cause, including withdrawal, objective adjudication or the turn limit

#### Scenario: Reopen completed Auto-Resolve results

- **GIVEN** a completed Auto-Resolve game with a recorded opening and no live session
- **WHEN** the player reloads Results
- **THEN** the UI SHALL recover the matching battle through the replay reader without running the simulation again
- **AND** if recovery fails, the player SHALL retain available setup and exit actions and see that details are unavailable

#### Scenario: A unit left the field before the battle ended

- **GIVEN** a recorded retreat or ejection and a damage assessment that would otherwise say Operational
- **WHEN** the player reads Units live or after a reload
- **THEN** the row SHALL report the recorded exit
- **AND** a destroyed unit SHALL show its destruction, preserve any recorded exit and omit remaining-condition bars

#### Scenario: Measure condition from recorded locations

- **GIVEN** the battle opening records armor and structure by location
- **WHEN** Units compares final condition to the opening
- **THEN** the row SHALL use matching locations including rear armor and honor a recorded zero
- **AND** legacy setup values MAY supply the comparison when the opening lacks the pools
- **AND** missing live values for positive maxima, unrecognized positive maxima or unsupported diagrams SHALL leave the comparison unavailable

#### Scenario: Explain inferred credit

- **GIVEN** the damage matrix includes amounts attributed from preceding hits
- **WHEN** the player opens Damage
- **THEN** the table SHALL state the inferred amount and explain its source
- **AND** it SHALL omit that note if the inferred amount is zero

#### Scenario: Count resolved critical hits once

- **GIVEN** a battle with two resolved critical hits and a third resolved hit preceded by its matching legacy critical event
- **WHEN** the player reads Battle Statistics
- **THEN** Critical Hits SHALL be three
- **AND** a legacy-only record SHALL use the recorded counts, treating an omitted count as one

### Requirement: Key Moments Initial Visibility

When the battle produced key moments, the results Key Moments panel SHALL render an initial visible subset of moments before offering any "show more" affordance. An empty visible list combined with a "show more" link SHALL NOT occur.

#### Scenario: Moments render before show-more

- **GIVEN** a completed battle with 4 key moments
- **WHEN** the Key Moments panel renders
- **THEN** at least the first moment SHALL be visible
- **AND** any "show more" affordance SHALL describe only the remaining hidden moments

#### Scenario: No moments means an honest empty state

- **GIVEN** a completed battle with 0 key moments
- **WHEN** the Key Moments panel renders
- **THEN** it SHALL show an explicit empty message and no "show more" affordance

#### Scenario: Distinguish importance from time

- **GIVEN** a tier 1 moment recorded on turn 9
- **WHEN** the row is visible
- **THEN** it SHALL display “Tier 1” and “Turn 9” separately
