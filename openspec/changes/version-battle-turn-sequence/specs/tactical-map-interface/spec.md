## ADDED Requirements

### Requirement: Legible live turn progression

A new playable battle SHALL present the initiative roll, winner's choice, active unit, pass and phase lock as distinct decisions. It SHALL distinguish early melee, shooting, regular melee, heat and end of turn.

#### Scenario: Inspect movement while deciding

- **WHEN** a visible unit moves during the movement phase
- **THEN** the map shows its route from the starting hex to the destination through other units' activations
- **AND** the route disappears at movement lock and does not reveal a concealed unit

#### Scenario: Declare then inspect a volley

- **WHEN** the last shooter commits and the player locks shooting
- **THEN** the player can inspect resolved shots individually with their actors, targets, rolls and available damage details
- **AND** navigating those results leaves the settled battle unchanged

#### Scenario: Last shots of a battle

- **WHEN** a volley ends the battle
- **THEN** the completed battle still offers individual shot review from the events visible to the viewer
- **AND** a hit without a disclosed damage value never appears as zero damage
- **AND** a hit with a location but no damage value retains the disclosed location

#### Scenario: Early physical choice

- **WHEN** a pilot can attack before shooting
- **THEN** the interface distinguishes legal early options from passing and explains that an early attack spends the turn's melee

#### Scenario: Active evading unit

- **WHEN** the viewer's own evading unit is active in shooting, early melee or ordinary melee
- **THEN** the interface explains that evading units cannot attack and offers the pass
- **AND** an opposing viewer does not receive that explanation

#### Scenario: Void second strike

- **WHEN** a later charge or Death From Above resolves void because its target is no longer adjacent
- **THEN** the event log shows it as declined with no roll, not as a rolled miss
