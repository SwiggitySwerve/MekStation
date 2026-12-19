## ADDED Requirements

### Requirement: Authoritative turn commands

The match host SHALL validate the seat, acting unit and current phase before accepting an order, declaration or pass. It SHALL derive ability eligibility from the admitted roster and resolve damage on the server.

#### Scenario: Wrong seat or unit

- **WHEN** a non-winner chooses order or a player submits a different unit's pass
- **THEN** the host refuses the command and the previous log remains authoritative

#### Scenario: Host resumes a pending choice

- **WHEN** the host recovers after a recorded initiative roll
- **THEN** it uses the recorded winner and waits for the remaining decision without rerolling
