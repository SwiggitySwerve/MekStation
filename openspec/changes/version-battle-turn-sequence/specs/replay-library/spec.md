## ADDED Requirements

### Requirement: Immutable alternating turn release

New alternating matches SHALL record producer 4 and the literal `alternating` sequence in the opening. Readers SHALL derive the rule set from the recorded opening and preserve historical readings for producers 1 through 3.

#### Scenario: Resume with a pending decision

- **WHEN** the log ends after a version 4 roll but before the order event
- **THEN** the recovered state has a winner and no first mover
- **AND** continuing the battle does not consume a second roll

#### Scenario: Reject incompatible playback

- **WHEN** an older reader encounters a producer beyond its maximum
- **THEN** it requests a reload
- **AND** a contradictory producer, sequence or runtime state cannot be adopted

#### Scenario: Continue an older battle

- **WHEN** a producer 1, 2 or 3 match is loaded after the release
- **THEN** its existing turn semantics, event boundaries and historical results remain unchanged

#### Scenario: Recorded auto-resolve

- **WHEN** a player auto-resolves a Quick Game or encounter, including during campaign fast-forward
- **THEN** its recording uses the same producer and turn sequence as interactive play
- **AND** the caller receives one completed session with its original linkage and seed
- **AND** the automatic player writes no intermediate recovery data or campaign result

#### Scenario: Play or review the demonstration

- **WHEN** a player starts the demonstration battle or opens its example replay
- **THEN** both start from the same seeded producer 4 battle with stock units
- **AND** the playable example uses the same edge controls as a live skirmish
- **AND** the replay records the engine’s orders and results through the end of the battle
- **AND** neither writes to the player's match history or publishes a campaign result

#### Scenario: Read a resolved shot at the playhead

- **WHEN** the current event is a resolved shot in a demo, match or imported recording
- **THEN** the event details SHALL describe the recorded result, roll, target number, damage and hit location when available
- **AND** the summary SHALL use only visible units and weapon names already revealed for the firing unit and mount
- **AND** rewinding SHALL exclude later declarations and terrain changes from the description
- **AND** an incomplete event with no recorded result SHALL retain its event details without asserting a hit or miss

#### Scenario: Read the battle log

- **WHEN** a player opens the Battle Log for any recording
- **THEN** the log SHALL list the battle by turn, with one row for each action and its result
- **AND** repeated bookkeeping, heat, damage and component events SHALL fold into the row of the action they belong to
- **AND** every recorded event SHALL belong to exactly one row, so the row for the current event is always marked
- **AND** choosing a row SHALL move the playhead to that action

#### Scenario: Name units and results in the log

- **WHEN** a log row or the current event is described
- **THEN** units SHALL carry the name and side colour they have on the map
- **AND** a unit the opening does not name SHALL read as an unidentified unit
- **AND** raw identifiers, placeholders and empty values SHALL NOT be shown
- **AND** an event that lacks the details for a full sentence SHALL show its plain event name

#### Scenario: Switch recordings

- **WHEN** the player opens a game replay, the demo recording or a local event file
- **THEN** one recording supplies the board, timeline, event details and playback controls
- **AND** opening or clearing a file stops playback and starts the selected recording at its first event
- **AND** clearing a file restores the underlying match, demo or load error
- **AND** navigating to a different game discards the previous upload and ignores any late response for the previous game

#### Scenario: Seek across gaps in a recording

- **WHEN** the available events have nonconsecutive sequence numbers
- **THEN** the playhead, event ticks, phase boundaries and damage badges share the same positions in the visible event list
- **AND** selecting a marker shows the recorded event at that position with its original sequence number and the board through that event
- **AND** stepping forward or backward moves by one visible event
