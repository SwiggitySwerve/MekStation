## ADDED Requirements

### Requirement: Ground route cost and distance

A ground projection SHALL include the cost of changing facing when comparing routes. It SHALL keep the existing path on equal cost. An explicit final facing SHALL cost the same for a submitted path and a destination-only move. Movement events for new player and AI moves SHALL distinguish the number of hexes traveled from the MP spent. An older event without a recorded distance SHALL retain its original MP fallback.

MegaMek `48fcb2f64`, MoveStep.java:580,3293,3575, TurnStep.java:77–79, MovePathFinder.java:55, ShortestPathFinder.java:101 and Compute.java:3099–3146.

#### Scenario: A turn determines whether a route fits

- **WHEN** a unit facing southwest at (6, −4) has 3 MP to run to (5, −2) on clear ground
- **THEN** it can enter (5, −3) first and turn south for a total of 3 MP
- **AND** the south-first route through (6, −3) requires 4 MP

#### Scenario: Facing changes cost movement points

- **WHEN** a BattleMech travels four clear hexes straight ahead and then turns one hexside
- **THEN** the event records 5 MP spent and four hexes traveled
- **AND** the standard target movement modifier is +1
