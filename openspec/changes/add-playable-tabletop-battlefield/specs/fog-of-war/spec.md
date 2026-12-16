## ADDED Requirements

### Requirement: Fogged Live Log Movement Rejections

With fog on, the live event log SHALL show a display copy in place of each `MovementInvalid` event whose reason or details could disclose an occupied hex: an occupied destination, no legal path, or details that mention an occupied hex. One predicate SHALL decide which rejections disclose occupancy. The copy SHALL keep the event id, unit, origin, destination, facing and movement type, SHALL carry the reason `InvalidPath` with the details "Movement is not legal. Change the route or destination and try again.", and SHALL carry no path cost. Other rejections, and the log with fog off, SHALL show the stored text. The stored session events SHALL remain unchanged. This protects the rendered live log only; delivery to other recipients remains governed by the Event Visibility Classes and Event Redaction Rules requirements, and the composer's declined Lock-In notice is specified by `tactical-movement-intent`.

#### Scenario: A hidden occupant is not disclosed in the live log

- **GIVEN** fog is on and the player's move was rejected because a hex on the route or the destination is occupied
- **WHEN** the live log renders the rejection
- **THEN** the row SHALL read "Movement blocked: Movement is not legal. Change the route or destination and try again."
- **AND** the row SHALL NOT mention an occupied hex or its coordinates
- **AND** the session's stored events SHALL be the same array with identical content

#### Scenario: A non-disclosing rejection keeps its text

- **GIVEN** fog is on
- **WHEN** a move was rejected for insufficient MP
- **THEN** the live log SHALL show the stored event and its original details

#### Scenario: Fog off shows the stored text

- **GIVEN** fog is off
- **WHEN** the live log renders movement rejections
- **THEN** every row SHALL show the stored reason details unchanged
