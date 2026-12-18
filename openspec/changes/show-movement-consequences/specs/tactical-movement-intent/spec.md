## ADDED Requirements

### Requirement: Consequences before lock

The player SHALL be able to compare the movement cost, heat, defense, effect on the mover's own fire and expected piloting checks of legal modes before submitting an order. A forecast SHALL use the accepted path and facing without consuming dice, appending events or modifying the session.

#### Scenario: Compare walk with run

- **WHEN** the same destination is legal for walking and running
- **THEN** each option shows its own movement and heat costs, own-fire modifier and defensive modifier until the player chooses one
- **AND** after a choice the selected option's forecast stays visible beside Lock In and every other option's forecast stays available without submitting the order
- **AND** the pending route reflects the selected option without submitting the order
- **AND** each option's movement cost includes posture and any final facing turn in the draft
- **AND** a single affordable mode may drive the preview but SHALL NOT be locked until the player chooses it

#### Scenario: Facing changes the risk

- **WHEN** a running route ends with a qualifying turn on a paved road
- **THEN** the player sees a piloting warning before locking with the reason, affected hex and target number when known
- **AND** the warning stays visible with the order controls without opening another panel, and the affected mode and Lock In both indicate the forecast roll
- **AND** changing the path or facing recalculates the warning
- **AND** committing that route queues the checks in the forecast order

#### Scenario: Spending points without distance

- **WHEN** extra turning points move a route across an MP threshold without adding entered hexes
- **THEN** the route gains no extra distance bonus from those points
- **AND** a bent route's forecast uses the engine's actual entered-hex count while the map contours remain displacement guides

#### Scenario: Hosted authority

- **WHEN** a player reviews an order in a hosted battle
- **THEN** the planner uses the viewer's available movement and terrain data
- **AND** the server validates the submitted intent against its own live state
- **AND** missing capability data is identified without inventing a movement budget
