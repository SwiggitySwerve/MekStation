## ADDED Requirements

### Requirement: Viewer-specific turn controls and routes

The networked battle surface SHALL use server events for turn choices, activations and results. It SHALL show commands only to an eligible seat and respect the audience for each event.

#### Scenario: A seat defers

- **WHEN** the authorized winner defers to the other side
- **THEN** the surface reflects the first side chosen by the server
- **AND** a spectator or a different seat cannot submit that choice

#### Scenario: Respond to a visible move

- **WHEN** a unit locks a move in an alternating game
- **THEN** an entitled viewer can follow its committed route through the rest of movement
- **AND** hidden contacts and other units' private plans remain concealed during both live play and reconnect

#### Scenario: Two physical windows

- **WHEN** the regular physical window closes after an early one
- **THEN** the reveal includes only orders newly finalized in that window

#### Scenario: Rejoin and review a volley

- **WHEN** one player reloads after the initiative winner chooses the other side to lead
- **THEN** both seats keep the same movement and shooting order
- **AND** only the acting seat receives the local movement range and target controls for the respective phases
- **AND** a visible enemy can be chosen for shooting
- **AND** both seats receive their permitted results only after shooting locks
- **AND** reviewing each shot from first to last and back on one seat leaves the other seat's review position unchanged
