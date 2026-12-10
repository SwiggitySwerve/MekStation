## MODIFIED Requirements

### Requirement: Victory Condition Evaluation

The system SHALL evaluate victory conditions based on elimination, mutual destruction, and turn limits. A turn limit reached with units standing on both sides SHALL be a draw.

#### Scenario: Player wins by elimination

- **GIVEN** a game state where all Opponent units have destroyed=true
- **AND** at least one Player unit has destroyed=false
- **AND** a config with turnLimit=10
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be GameSide.Player

#### Scenario: Opponent wins by elimination

- **GIVEN** a game state where all Player units have destroyed=true
- **AND** at least one Opponent unit has destroyed=false
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be GameSide.Opponent

#### Scenario: Mutual destruction results in draw

- **GIVEN** a game state where all Player units AND all Opponent units have destroyed=true
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be "draw"

#### Scenario: Turn limit reached with more player survivors

- **GIVEN** a game state at turn=11
- **AND** Player has 2 surviving units, Opponent has 1 surviving unit
- **AND** config.turnLimit=10
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be "draw"

#### Scenario: Turn limit reached with equal forces

- **GIVEN** a game state at turn=11
- **AND** Player has 2 surviving units, Opponent has 2 surviving units
- **AND** config.turnLimit=10
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be "draw"

#### Scenario: No turn limit (turnLimit=0)

- **GIVEN** a game state at turn=50
- **AND** both sides have surviving units
- **AND** config.turnLimit=0
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be null (game continues, no turn limit enforced)

#### Scenario: Game continues when both sides have surviving units

- **GIVEN** a game state at turn=5
- **AND** both sides have at least one surviving unit
- **AND** config.turnLimit=10
- **WHEN** `checkVictoryConditions(state, config)` is called
- **THEN** the result SHALL be null (game continues)
