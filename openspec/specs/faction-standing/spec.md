# faction-standing Specification

## Purpose

Defines faction standing rules: regard and its 9 levels, contract-outcome adjustments, daily decay, the per-level effects (negotiation, pay, recruitment, barracks, market rarity, support points, outlaw status, command circuit), accolade and censure escalation, and the day processor.

## Requirements

### Requirement: Faction Standing Levels

The system SHALL map regard, clamped to −60..+60, to 9 levels from LEVEL_0 Outlawed (−60 to −50) through LEVEL_4 Neutral to LEVEL_8 Honored (+50 to +60), with exact thresholds. Named levels: 0 Outlawed, 1 Hostile, 2 Unfriendly, 4 Neutral, 5 Warm, 6 Friendly, 7 Allied, 8 Honored.

#### Scenario: Map regard to standing level

- **THEN** −55 is LEVEL_0

#### Scenario: Neutral standing at zero regard

- **THEN** 0 is LEVEL_4

#### Scenario: Allied standing at high regard

- **THEN** +45 is LEVEL_7

#### Scenario: Regard clamped to maximum

- **THEN** +70 clamps to +60

#### Scenario: Regard clamped to minimum

- **THEN** −70 clamps to −60

### Requirement: Regard Adjustments

The system SHALL adjust regard by MekHQ contract deltas — success +1.875, failure −1.875, breach −5.156 — multiplied by the regard multiplier, and SHALL record each change with date, delta, reason, previous/new regard, and previous/new level.

#### Scenario: Contract success increases regard

- **THEN** 0 → 1.875

#### Scenario: Contract failure decreases regard

- **THEN** 0 → −1.875

#### Scenario: Contract breach severely decreases regard

- **THEN** 0 → −5.156

#### Scenario: Regard multiplier applies to deltas

- **THEN** success × 2.0 adds 3.75

#### Scenario: Change event recorded in history

- **THEN** each adjustment appends a history event with the fields above

### Requirement: Daily Regard Decay

When `factionStandingDecayEnabled`, regard SHALL move 0.375 per day toward 0, stopping at 0.

#### Scenario: Positive regard decays toward zero

- **THEN** +10 → +9.625

#### Scenario: Negative regard decays toward zero

- **THEN** −10 → −9.625

#### Scenario: Small regard decays to zero

- **THEN** +0.2 → 0

#### Scenario: Decay respects campaign option

- **THEN** decay disabled leaves regard unchanged

### Requirement: Negotiation Effect

The system SHALL give negotiation modifiers from −4 (LEVEL_0) through 0 (LEVEL_4) to +4 (LEVEL_8).

#### Scenario: Outlawed faction has -4 negotiation

- **THEN** LEVEL_0 → −4

#### Scenario: Honored faction has +4 negotiation

- **THEN** LEVEL_8 → +4

#### Scenario: Neutral faction has 0 negotiation

- **THEN** LEVEL_4 → 0

### Requirement: Contract Pay Effect

The system SHALL multiply contract pay from 0.6 (LEVEL_0) through 1.0 (LEVEL_4) to 1.2 (LEVEL_8).

#### Scenario: Outlawed faction pays 60% of base

- **THEN** LEVEL_0 → 0.6

#### Scenario: Honored faction pays 120% of base

- **THEN** LEVEL_8 → 1.2

#### Scenario: Neutral faction pays 100% of base

- **THEN** LEVEL_4 → 1.0

### Requirement: Recruitment Effect

The system SHALL give recruitment tickets and a roll modifier by level: LEVEL_0 0 tickets / −4, LEVEL_8 3 tickets / +4.

#### Scenario: Outlawed faction has no recruitment tickets

- **THEN** LEVEL_0 → 0 tickets, −4

#### Scenario: Honored faction has maximum recruitment tickets

- **THEN** LEVEL_8 → 3 tickets, +4

### Requirement: Barracks Cost Effect

The system SHALL multiply barracks costs from 3.0 (LEVEL_0) to 0.75 (LEVEL_8).

#### Scenario: Outlawed faction has 3x barracks cost

- **THEN** LEVEL_0 → 3.0

#### Scenario: Honored faction has 0.75x barracks cost

- **THEN** LEVEL_8 → 0.75

### Requirement: Unit Market Rarity Effect

The system SHALL give unit market rarity modifiers from −2 (LEVEL_0) to +3 (LEVEL_8).

#### Scenario: Outlawed faction has -2 rarity modifier

- **THEN** LEVEL_0 → −2

#### Scenario: Honored faction has +3 rarity modifier

- **THEN** LEVEL_8 → +3

### Requirement: Support Points Effects

The system SHALL give start support point modifiers from −3 (LEVEL_0) to +3 (LEVEL_8) and periodic modifiers from −4 (LEVEL_0) to +3 (LEVEL_8).

#### Scenario: Outlawed faction has -3 start support points

- **THEN** LEVEL_0 start → −3

#### Scenario: Honored faction has +3 start support points

- **THEN** LEVEL_8 start → +3

#### Scenario: Outlawed faction has -4 periodic support points

- **THEN** LEVEL_0 periodic → −4

#### Scenario: Honored faction has +3 periodic support points

- **THEN** LEVEL_8 periodic → +3

### Requirement: Outlaw Status Effect

`isOutlawed` SHALL be true at LEVEL_0 and LEVEL_1 only.

#### Scenario: Outlawed faction is marked

- **THEN** LEVEL_0 → true

#### Scenario: Hostile faction is marked as outlawed

- **THEN** LEVEL_1 → true

#### Scenario: Unfriendly faction is not outlawed

- **THEN** LEVEL_2 → false

### Requirement: Command Circuit Access Effect

`hasCommandCircuitAccess` SHALL be true at LEVEL_7 and above.

#### Scenario: Allied faction has command circuit access

- **THEN** LEVEL_7 → true

#### Scenario: Honored faction has command circuit access

- **THEN** LEVEL_8 → true

#### Scenario: Friendly faction has no command circuit access

- **THEN** LEVEL_6 → false

### Requirement: Accolade Escalation

The system SHALL escalate accolades through 5 levels (from 1 TAKING_NOTICE; 3 CASH_BONUS adds money to the campaign) as positive standing thresholds are reached, starting at LEVEL_5, capped at 5.

#### Scenario: Accolade triggers at Level 5

- **THEN** LEVEL_5 with accolade 0 → TAKING_NOTICE (1)

#### Scenario: Accolade escalates to cash bonus

- **THEN** LEVEL_7 with accolade 2 → CASH_BONUS (3) and money is added

#### Scenario: Maximum accolade level cannot be exceeded

- **THEN** accolade 5 stays 5

### Requirement: Censure Escalation

The system SHALL escalate censures through 5 levels while regard is negative (1 FORMAL_WARNING, 2 NEWS_ARTICLE, ...), capped at 5.

#### Scenario: Censure triggers at negative regard

- **THEN** regard −5 with censure 0 → FORMAL_WARNING (1)

#### Scenario: Censure escalates with worsening regard

- **THEN** LEVEL_1 with censure 1 → NEWS_ARTICLE (2)

#### Scenario: Maximum censure level cannot be exceeded

- **THEN** censure 5 stays 5

### Requirement: Faction Standing Day Processor

When `trackFactionStanding` is true, the day processor SHALL apply decay to every faction daily and check accolade and censure escalation on the 1st of each month, emitting events when triggered; otherwise it SHALL return the campaign unchanged.

#### Scenario: Daily decay processes for all factions

- **THEN** three positive factions all decay

#### Scenario: Accolade check on 1st of month

- **THEN** on the 1st a LEVEL_5 faction is checked for accolades

#### Scenario: Censure check on 1st of month

- **THEN** on the 1st a negative-regard faction is checked for censures

#### Scenario: Processor skipped when disabled

- **THEN** disabled tracking changes nothing
