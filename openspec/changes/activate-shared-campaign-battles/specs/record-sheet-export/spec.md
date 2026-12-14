## ADDED Requirements

### Requirement: Distinguish equipment identity and current condition

A BattleMech preview SHALL preserve each mount instance and its catalog identity when selecting sheet figures. The live sheet SHALL use the battle's visible unit and pilot facts and the same weapon legality, ammunition and heat calculations as the action preview.

#### Scenario: Similar names have different equipment data

- **WHEN** the editor renders a known weapon mount
- **THEN** the sheet uses its catalog entry even when a different item has a similar name
- **AND** the row still identifies the mounted instance

#### Scenario: A unit takes damage

- **WHEN** equipment jams, a heat sink is lost or ammunition is spent
- **THEN** the next visible sheet reflects the battle state without editing the saved design
- **AND** opening the sheet does not reveal a hidden unit
