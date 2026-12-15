## MODIFIED Requirements

### Requirement: Session Creation

`createGameSession(config, units)` SHALL return a session with a UUID v4 id by default, ISO 8601 `createdAt`/`updatedAt`, the stored config and units, an event log of exactly one GameCreated, and `currentState` derived from it.

#### Scenario: Create session with valid config and units

- **GIVEN** a valid config, no assigned match ID and 2 `IGameUnit`s (one Player, one Opponent)
- **THEN** the session SHALL have a unique UUID v4 id, ISO 8601 timestamps, the config and units, exactly 1 GameCreated event, and `currentState` = `deriveState` of that event

#### Scenario: Session initial state reflects setup status

- **THEN** a new session's state SHALL be status=GameStatus.Setup, turn=0, phase=GamePhase.Initiative

#### Scenario: A host creates an accepted match

- **WHEN** the authority supplies the accepted match ID
- **THEN** the session and its opening use that ID and later events retain it

### Requirement: Self-contained development opening

Every new producer 3 battle SHALL store a validated configuration in GameCreated with the seed, scenario flags, pinned base, rules revision and all resolved values. Projection, play, rewind and recovery SHALL use the opening copy. Post-launch changes to the rules SHALL be refused. New standalone games SHALL use the supported default. A linked game SHALL require an authorized selection.

#### Scenario: The campaign resets during a battle

- **WHEN** a battle started with zero wound penalty is reopened after the campaign changes
- **THEN** its original penalty, cover, flags and other launch facts govern the next command

#### Scenario: A damaged unit returns to battle

- **WHEN** the opening supplies campaign condition
- **THEN** the engine restores remaining armor, internal structure, heat, pilot wounds and ammunition by bin while retaining construction limits
- **AND** vehicle and aerospace damage calculations start with the same remaining points as the unit state
- **AND** missing locations, unknown bins, excess quantities and conflicting construction limits prevent play

### Requirement: Filtered solo battle display

The event-log owner SHALL derive the local player's display from the visible events and the verified opening. It SHALL preserve the visible events' original identities and sequence numbers. The response SHALL omit the seed, private roll records and unrevealed opposing choices. Display mode SHALL be separate from continuation.

#### Scenario: A sealed choice leaves a sequence gap

- **WHEN** the source withholds an opposing declaration and displays a later visible event
- **THEN** the visible log starts at sequence zero and may have gaps
- **AND** it rejects a second opening, a foreign match ID or a sequence that is unsafe, repeated or out of order

#### Scenario: A display is offered for continuation

- **WHEN** a caller requests both modes, requests a filtered display of a historical opening or tries to resume from the seedless response
- **THEN** the owner refuses the request
- **AND** ordinary historical review remains available and continuation still requires the complete verified log

## ADDED Requirements

### Requirement: Local random continuation

A new browser battle SHALL record dice and AI draw positions at complete batch boundaries. Recovery SHALL verify the recorded rolls against the seeded stream and resume both streams without ambient dice. A refused command SHALL return the dice it consumed.

#### Scenario: An earlier event is missing its stamp

- **WHEN** a stale caller appends events including a later stamp that matches the live log
- **THEN** the recorder restores known earlier stamps and keeps the live phase events consistent with the log
- **AND** an unverified prefix cannot skip the check solely because its last event matches

#### Scenario: A copy is missing a batch

- **WHEN** a current local log lacks complete evidence or includes server stamps
- **THEN** browser recovery refuses it
- **AND** old recordings keep their historical reading behavior
