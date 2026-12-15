## ADDED Requirements

### Requirement: Shared deployment for new simulations

The simulation and interactive engine SHALL use the common deployment rules for new battles. The opening SHALL retain the seed, effective choices and resolved starting placements. Review SHALL use the recorded positions.

#### Scenario: A proposed starting position is off the board

- **WHEN** the engine can place the unit in a free legal hex in its deployment half
- **THEN** a repeated launch with the same inputs selects the same position
- **AND** previously recorded games keep their original events and results
