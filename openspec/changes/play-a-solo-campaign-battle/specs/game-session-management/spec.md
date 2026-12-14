## ADDED Requirements

### Requirement: Filtered solo battle display

The event-log owner SHALL derive the local player's display from the visible events and the verified development opening. It SHALL preserve the visible events' original identities and sequence numbers. The response SHALL omit the seed, private roll records and unrevealed opposing choices. Display mode SHALL be separate from continuation.

#### Scenario: A sealed choice leaves a sequence gap

- **WHEN** the source withholds an opposing declaration and displays a later visible event
- **THEN** the visible log starts at sequence zero and may have gaps
- **AND** it rejects a second opening, a foreign match ID or a sequence that is unsafe, repeated or out of order

#### Scenario: A display is offered for continuation

- **WHEN** a caller requests both modes, requests a filtered display of a historical opening or tries to resume from the seedless response
- **THEN** the owner refuses the request
- **AND** ordinary historical review remains available and development continuation still requires the complete verified log
