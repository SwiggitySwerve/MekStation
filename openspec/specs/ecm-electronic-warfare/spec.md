# ecm-electronic-warfare Specification

## Purpose

Defines ECM bubbles (Guardian, Angel, Clan), ECCM, stealth armor's ECM dependency, Beagle Active Probe counter-ECM, and ECM checks in the to-hit pipeline.

## Requirements

### Requirement: Guardian ECM Suite

An active Guardian ECM Suite SHALL create a 6-hex bubble that nullifies enemy electronics inside it: Artemis IV (+2 cluster bonus), Narc (+2 missile bonus), TAG, C3 network sharing and active probes.

#### Scenario: Guardian ECM nullifies enemy Artemis IV

- **WHEN** a friendly Guardian ECM is active
- **THEN** Artemis IV's +2 cluster bonus SHALL NOT apply to attacks on units within 6 hexes

#### Scenario: Guardian ECM nullifies enemy Narc

- **WHEN** a friendly Guardian ECM is active
- **THEN** Narc's +2 missile bonus SHALL NOT apply to targets within 6 hexes

#### Scenario: Guardian ECM nullifies enemy TAG

- **WHEN** a friendly Guardian ECM is active
- **THEN** enemy TAG designations in the bubble SHALL be nullified

#### Scenario: Guardian ECM nullifies enemy C3

- **WHEN** a friendly Guardian ECM is active
- **THEN** enemy C3 sharing SHALL be disrupted for units within 6 hexes

#### Scenario: Guardian ECM nullifies enemy active probes

- **WHEN** a friendly Guardian ECM is active
- **THEN** enemy active probe benefits in the bubble SHALL be nullified

### Requirement: Angel ECM Suite

Angel ECM SHALL provide all Guardian effects over the same 6-hex radius and SHALL require Angel ECCM to fully counter.

#### Scenario: Angel ECM provides enhanced protection

- **WHEN** a friendly Angel ECM is active
- **THEN** it SHALL provide all Guardian effects and only Angel ECCM SHALL fully counter it

### Requirement: Clan ECM Suite

Clan ECM SHALL be equivalent to Angel ECM, including the 6-hex radius.

#### Scenario: Clan ECM equivalence

- **WHEN** a Clan ECM is active
- **THEN** it SHALL provide Angel ECM protection over 6 hexes

### Requirement: ECCM Counter

An ECM-equipped unit SHALL support a controller-activated ECCM mode that counters one enemy ECM suite within its radius; ECCM and ECM protection SHALL NOT operate simultaneously on one unit.

#### Scenario: ECCM counters enemy ECM

- **WHEN** a Guardian unit activates ECCM
- **THEN** one enemy ECM within 6 hexes SHALL stop protecting and the ECCM unit SHALL NOT provide ECM protection

### Requirement: Stealth Armor ECM Dependency

Stealth armor SHALL require an active Guardian ECM and SHALL add to-hit by range: medium +1, long +2. Without active ECM (destroyed or off) the bonuses SHALL NOT apply.

#### Scenario: Stealth armor with active ECM at medium range

- **WHEN** a stealth unit with active Guardian ECM is attacked at medium range
- **THEN** the attack SHALL get +1

#### Scenario: Stealth armor with active ECM at long range

- **WHEN** the same unit is attacked at long range
- **THEN** the attack SHALL get +2

#### Scenario: Stealth armor without active ECM

- **WHEN** its Guardian ECM is destroyed or deactivated
- **THEN** no stealth bonus SHALL apply

### Requirement: Beagle Active Probe / BAP Counter

A Beagle Active Probe SHALL counter ECM at shorter range, for its own unit only.

#### Scenario: BAP counters ECM within probe range

- **WHEN** a BAP unit is within probe range of an enemy ECM source
- **THEN** ECM SHALL be countered for that unit only, restoring its Artemis, Narc and TAG

### Requirement: ECM Effects on Combat Pipeline

To-hit calculation SHALL check whether attacker or target is inside any ECM/ECCM bubble and enable or disable Artemis, Narc, TAG and C3 bonuses accordingly.

#### Scenario: ECM status checked during to-hit calculation

- **WHEN** to-hit modifiers are calculated
- **THEN** attacker and target bubble status SHALL gate Artemis, Narc, TAG and C3 bonuses
