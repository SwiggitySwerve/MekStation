## ADDED Requirements

### Requirement: One campaign action and event path

The solo development engine SHALL resolve player, automated and headless actions against the same campaign snapshot with the same validation, activation, dice and event path. It SHALL rebuild battle state at every event boundary and continue exact seeded play from a saved command boundary using only recorded battle facts. The service SHALL recheck access before loading or saving a battle. Terminal outcomes SHALL retain the original campaign, scenario, unit and pilot identities.

#### Scenario: Restart between two commands

- **WHEN** an encounter is saved mid-battle, reloaded and given the same remaining decisions
- **THEN** accepted actions, dice, ordered events, damage, state, next turn and terminal outcome equal uninterrupted play
- **AND** a refused command advances neither events nor random state

#### Scenario: A planner proposes an illegal action

- **WHEN** the proposed action fails validation or a physical attack produces a restriction without a declaration
- **THEN** the automated player submits one Pass through the same command path
- **AND** only the accepted command and its events enter the history

#### Scenario: The campaign replays a scenario

- **WHEN** the same campaign seed and scenario ID are used for a new encounter
- **THEN** the combat seed stays the same and the encounter gets a new match identity
- **AND** another accepted command advances its own match without applying campaign consequences
