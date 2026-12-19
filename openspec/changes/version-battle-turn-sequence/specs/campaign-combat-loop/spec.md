## ADDED Requirements

### Requirement: Solo Operations use the recorded turn driver

New Solo Operations battles SHALL use alternating turns. Player commands and the automation stepper SHALL advance the same authoritative battle and respect pending activations.

#### Scenario: Resume and simulate

- **WHEN** a player leaves a partially played battle and later continues it with simulation
- **THEN** the command path continues from the recorded turn, choice and unit locks
- **AND** review and settlement use the resulting single battle history
