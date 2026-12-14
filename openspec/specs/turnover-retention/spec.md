# turnover-retention Specification

## Purpose

Defines turnover rules: the 19-modifier target number, the 2d6 check, retirement vs desertion, payouts, commander immunity, eligibility, reports and options, and the terminal-departure lifecycle including legacy saves.

## Requirements
### Requirement: 19-Modifier Turnover Check System

The system SHALL compute the turnover TN as the sum of 19 additive modifiers, matching MekHQ's formula, with a per-modifier breakdown for reporting. Nine modifiers use real campaign data (e.g. founder −2, +1 per permanent injury); the rest (fatigue, loyalty, shares, etc.) are `@stub` modifiers returning 0 until their systems exist.

#### Scenario: Calculate target number from all modifiers

- **THEN** an eligible ACTIVE person's TN is the sum of all 19, with breakdown

#### Scenario: Real modifiers use campaign data

- **THEN** a founder with 2 permanent injuries gets founder −2 and injury +2

#### Scenario: Stub modifiers return neutral

- **THEN** each `@stub` modifier returns 0 and activates once its system is built

### Requirement: 2d6 Roll vs Target Number

Eligible personnel SHALL stay ACTIVE when 2d6 meets or exceeds the target number (TN). A lower roll causes departure.

#### Scenario: Personnel passes turnover check

- **THEN** at TN 8 a roll of 8 passes and the person stays ACTIVE

#### Scenario: Personnel fails turnover check

- **THEN** TN 8 with a roll of 7 or lower fails and departs as retired or deserted

#### Scenario: Deterministic testing with injectable random

- **THEN** injecting the same seeded `RandomFn` gives identical results

### Requirement: Departure Type Determination

Failure by 1–4 SHALL cause retirement. Failure by 5 or more SHALL cause desertion.

#### Scenario: Voluntary retirement

- **THEN** at TN 8 a roll of 4 gives "retired" and status RETIRED

#### Scenario: Desertion

- **THEN** TN 8, roll ≤ 3 (TN − 5 or worse) → "deserted", status DESERTED

### Requirement: Payout Calculation

The departure payout SHALL be monthly salary × the payout multiplier, recorded as a transaction and shown in the turnover report. The stub monthly salary is 1000 C-bills (`@stub`, to be replaced by role-based salary).

#### Scenario: Calculate departure payout

- **THEN** 1000 × 12 = 12,000, recorded and reported

#### Scenario: Stub salary calculation

- **THEN** the stub returns 1000

### Requirement: Commander Immunity

When `turnoverCommanderImmune` is true the commander SHALL be skipped; when false the commander is checked and may leave.

#### Scenario: Commander immune to turnover

- **THEN** immunity on: no check for the commander

#### Scenario: Commander not immune

- **THEN** immunity off: the commander is checked

### Requirement: Eligibility Filtering

The system SHALL check only ACTIVE personnel who are not prisoners, MIA, or students.

#### Scenario: Skip non-ACTIVE personnel

- **THEN** RETIRED, DESERTED, KIA, and MIA are skipped

#### Scenario: Skip prisoners and students

- **THEN** prisoners and students are skipped

#### Scenario: Check only eligible personnel

- **THEN** 10 ACTIVE + 5 non-ACTIVE gives exactly 10 checks

### Requirement: Turnover Report Generation

The turnover report SHALL list each departure with name, role, departure type, all 19 modifiers, roll vs TN, and payout; with no departures it SHALL say so and give the number checked.

#### Scenario: Generate turnover report with departures

- **THEN** 3 departures each appear with all fields

#### Scenario: Generate turnover report with no departures

- **THEN** the report states no departures and the total checked

### Requirement: Modifier Breakdown Visibility

Each check SHALL expose all 19 modifiers with id, display name, and value, marking stubs, with the TN shown as their sum.

#### Scenario: View modifier breakdown

- **THEN** the report lists every modifier, marks stubs, and shows the summed TN

### Requirement: Configurable Turnover Options

The system SHALL support `useTurnover` (false: no processor run), `turnoverFixedTargetNumber` (the base modifier), `turnoverUseSkillModifiers` (false: skill desirability = 0), `turnoverPayoutMultiplier`, and frequency.

#### Scenario: Disable turnover system

- **THEN** `useTurnover` false runs no checks

#### Scenario: Adjust base target number

- **THEN** `turnoverFixedTargetNumber` 5 contributes +5 before other modifiers

#### Scenario: Toggle skill modifiers

- **THEN** `turnoverUseSkillModifiers` false zeroes skill desirability only

#### Scenario: Configure payout multiplier

- **THEN** multiplier 6 on salary 1000 pays 6,000, recorded in finances

### Requirement: Terminal Departure Lifecycle

The system SHALL set a retiring or deserting pilot's status to Retired or
Deserted alongside the departure reason. A terminal departure status or any
non-null departure reason SHALL exclude the pilot from salary, deployment,
further turnover rolls, and the medical bay's return-to-duty projection.

#### Scenario: Retirement settles once

- **GIVEN** an Active pilot with a failed retirement check
- **WHEN** the report is applied, repeated, or contains duplicate entries
- **THEN** the pilot has Retired status and the retired reason
- **AND** exactly one payout is debited and recorded

#### Scenario: Desertion excludes future activity

- **GIVEN** a pilot who deserts
- **WHEN** the next monthly turnover, payroll, and launch checks run
- **THEN** the pilot has Deserted status and the deserted reason
- **AND** no further turnover roll, departure event, or payout occurs
- **AND** both payroll modes exclude the pilot and assigned deployment is blocked

#### Scenario: Missing person cannot receive a settlement

- **GIVEN** a departure report whose person is absent from the live roster
- **WHEN** the report is applied
- **THEN** no payout or roster mutation occurs for that person

### Requirement: Legacy Departure Compatibility

The system SHALL normalize loaded Active pilots with known retired or deserted
departure reasons on both roster hydration and durable campaign restoration.
Unknown non-null reasons SHALL still exclude the pilot without guessing a status.
Loading SHALL NOT add payouts, issue refunds, or rewrite historical transactions.

#### Scenario: Legacy departure loads through either persistence path

- **GIVEN** a saved Active pilot with the retired or deserted departure reason
- **WHEN** either persistence path restores the roster
- **THEN** the matching terminal status and existing reason are present
- **AND** salary, deployment, and turnover exclude the pilot
- **AND** finances retain their saved balance and transactions

#### Scenario: Other saved personnel retain their status

- **GIVEN** saved Active, Wounded, Critical, MIA, and KIA pilots without departure reasons
- **WHEN** the roster is restored
- **THEN** their statuses and salary eligibility remain unchanged
