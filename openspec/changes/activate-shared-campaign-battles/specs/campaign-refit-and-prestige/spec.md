## ADDED Requirements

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
