## MODIFIED Requirements

### Requirement: Auto-Resolve Mode

The GameEngine SHALL provide a runToCompletion method that executes a fully automated battle and returns the completed game session.

**Rationale**: Auto-resolve mode enables quick battle resolution for campaign management and AI vs AI testing.

**Priority**: Critical

#### Scenario: Run battle to completion

**GIVEN** player units, opponent units, and game unit configurations
**WHEN** calling runToCompletion
**THEN** the engine SHALL create a game session with the configured map radius and turn limit
**AND** the engine SHALL start the game with GameSide.Player as the starting side
**AND** the engine SHALL execute the 6-phase turn loop for each turn
**AND** the engine SHALL use BotPlayer AI for all unit decisions
**AND** the engine SHALL return a completed IGameSession when the game ends

#### Scenario: Battle ends by elimination

**GIVEN** a battle in progress
**WHEN** all units of one side are destroyed
**THEN** the engine SHALL call endGame with the winning side and reason='destruction'
**AND** the engine SHALL return the completed session immediately

#### Scenario: Battle ends by turn limit

**GIVEN** a battle in progress
**WHEN** the turn limit is reached without elimination or a decided objective
**THEN** the engine SHALL call endGame with winner 'draw' and reason='turn_limit', matching MegaMek 48fcb2f64 VictoryHelper for a game without victory points
**AND** damage dealt and surviving unit counts SHALL NOT decide the winner
**AND** the engine SHALL return the completed session

### Requirement: Winner Determination

The system SHALL determine the winner by elimination. When the turn limit is reached with units standing on both sides and no objective decided, the result SHALL be a draw. One owner, `resolveTurnLimitWinner`, SHALL decide that result for every path: interactive play, auto-resolve, quick results, the simulation runner and the winner helpers.

**Rationale**: MegaMek 48fcb2f64 ends an expired game by victory points when the scenario scores them and otherwise in a draw. MekStation battles keep no victory point tally.

**Priority**: Critical

#### Scenario: Winner by elimination (Player wins)

**GIVEN** a game state where all opponent units are destroyed
**WHEN** determining the winner
**THEN** the system SHALL return GameSide.Player

#### Scenario: Winner by elimination (Opponent wins)

**GIVEN** a game state where all player units are destroyed
**WHEN** determining the winner
**THEN** the system SHALL return GameSide.Opponent

#### Scenario: Draw by mutual elimination

**GIVEN** a game state where all units of both sides are destroyed
**WHEN** determining the winner
**THEN** the system SHALL return 'draw'

#### Scenario: Turn limit with both sides standing is a draw

**GIVEN** a game state at the turn limit with units standing on both sides
**AND** one side has more surviving units and has dealt more damage
**WHEN** determining the winner
**THEN** the system SHALL return 'draw'

#### Scenario: Recorded turn-limit winner is kept

**GIVEN** a completed session whose GameEnded event names a turn-limit winner
**WHEN** its outcome is calculated
**THEN** the recorded winner SHALL be reported unchanged
