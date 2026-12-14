## ADDED Requirements

### Requirement: Self-contained development opening

Every development battle SHALL store a validated configuration in GameCreated with the seed, scenario flags, pinned base, rules revision and all resolved values. Projection, play, rewind and recovery SHALL use the opening copy. Post-launch changes to the rules SHALL be refused.

#### Scenario: The campaign resets during a battle

- **WHEN** a battle started with zero wound penalty is reopened after the campaign changes
- **THEN** its original penalty, cover, flags and other launch facts govern the next command

#### Scenario: A damaged unit returns to battle

- **WHEN** a development opening supplies campaign condition
- **THEN** the engine restores remaining armor, internal structure, heat, pilot wounds and ammunition by bin while retaining construction limits
- **AND** vehicle and aerospace damage calculations start with the same remaining points as the unit state
- **AND** missing locations, unknown bins, excess quantities and conflicting construction limits prevent play
