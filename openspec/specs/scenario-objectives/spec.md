# scenario-objectives Specification

## Purpose

Objective hexes for capture, defend and breakthrough scenarios: the marker model, seeded placement, per-turn control, objective victory and the lifecycle events that let replay rebuild objective state.

## Requirements
### Requirement: Objective Marker Data Model

The session SHALL carry `objectives: Record<HexKey, IObjectiveMarker>`, where `HexKey` is the canonical `"q,r"` string; `IHex` SHALL NOT change. Each marker SHALL carry `id`, `hexKey`, `objectiveType` (`capture` | `defend` | `breakthrough`), `owningSide`, `controlSide`, `controlRule`, `holdTurnsRequired` and `holdProgress`. An empty map SHALL behave exactly like a destruction-only scenario.

#### Scenario: Markerless session resolves as destruction

- **GIVEN** an empty `objectives` map
- **WHEN** the objective outcome is evaluated
- **THEN** the scenario SHALL be treated as `destroy` and decided by unit elimination

#### Scenario: Objective map survives serialization

- **WHEN** a session with three markers is serialized and deserialized
- **THEN** all three SHALL be present with identical `controlSide` and `holdProgress`

### Requirement: Objective Placement During Scenario Generation

`ScenarioGenerator` SHALL place objectives from the scenario seed, deterministically:

- `capture`: 1–3 hexes in the map interior;
- `defend`: hexes inside the defender deployment zone;
- `breakthrough`: exit-hex markers on the edge opposite the attacker deployment zone.

Each of these types SHALL always produce a non-empty objective map.

#### Scenario: Capture scenario places interior objectives

- **WHEN** a `capture` scenario is generated
- **THEN** it SHALL have 1 to 3 markers, all within map bounds and outside both deployment zones

#### Scenario: Placement is deterministic for a given seed

- **GIVEN** two scenarios with the same seed, objective type and map dimensions
- **THEN** their marker hex coordinates SHALL be identical

#### Scenario: Breakthrough places exit hexes opposite the attacker

- **GIVEN** a `breakthrough` scenario with the attacker on the south edge
- **THEN** all markers SHALL lie on the north edge

### Requirement: Objective Control Detection

At turn end, sole occupancy SHALL capture a marker and start `holdProgress` at 1. Each further turn of continuous sole occupancy adds 1. A contested or empty hex keeps its last controller and resets progress to 0.

#### Scenario: Sole occupancy takes control

- **GIVEN** a neutral objective hex with one attacker unit and no defender
- **WHEN** end-of-turn control detection runs
- **THEN** `controlSide` SHALL become the attacker

#### Scenario: Contested hex keeps the last controller

- **GIVEN** an attacker-controlled hex now holding an attacker and a defender
- **WHEN** control detection runs
- **THEN** `controlSide` SHALL remain the attacker and `holdProgress` SHALL reset to 0

#### Scenario: Vacated hex keeps the last controller

- **GIVEN** a defender-controlled hex with no units on it
- **WHEN** control detection runs
- **THEN** `controlSide` SHALL remain the defender

### Requirement: Objective-Based Victory Evaluation

`evaluateObjectiveOutcome(session)` SHALL return an `IObjectiveOutcome` once decided and `null` while undecided. The game-over check SHALL consult it before the destruction and turn-limit fallback, and an objective outcome SHALL beat a turn-limit draw.

- **Destroy**: a side wins when every enemy unit is destroyed or withdrawn.
- **Capture**: the attacker wins on holding every objective hex for `holdTurnsRequired` consecutive turns.
- **Defend**: the defender wins if it still controls the objective hex(es) at `turnLimit`; the attacker wins immediately on controlling all of them.
- **Breakthrough**: the attacker wins when `requiredUnits` of its units have reached an exit hex.

#### Scenario: Capture decided by sustained hold

- **GIVEN** one objective hex and `holdTurnsRequired = 2`
- **WHEN** the attacker controls it at the end of two consecutive turns
- **THEN** the outcome SHALL have `winningSide` = attacker and `reason` = `objective`

#### Scenario: Capture progress resets on lost control

- **GIVEN** the attacker held the objective one turn and then lost control
- **WHEN** control detection runs
- **THEN** `holdProgress` SHALL be 0 and `evaluateObjectiveOutcome` SHALL return `null`

#### Scenario: Defend decided at the turn limit

- **GIVEN** a Defend scenario at `turnLimit` with the defender still controlling the objective
- **THEN** the outcome SHALL have `winningSide` = defender

#### Scenario: Objective win overrides surviving units

- **GIVEN** a Breakthrough scenario where the required attackers have reached exit hexes while both sides still have units
- **WHEN** the game-over check runs
- **THEN** the attacker SHALL win and the destruction fallback SHALL NOT be consulted

### Requirement: Objective Marker Rendering

`HexMapDisplay` SHALL render an `ObjectiveMarkersLayer` showing every objective marker, positioned above the terrain overlay and below unit tokens. Each marker SHALL be styled according to its `controlSide` — neutral, friendly, enemy, or contested — and Capture markers SHALL display `holdProgress` toward `holdTurnsRequired`. The layer SHALL be read-only and SHALL NOT mutate game state.

#### Scenario: Marker reflects control state

- **GIVEN** a tactical map with one objective marker controlled by the player's side
- **WHEN** the map renders
- **THEN** the marker SHALL be drawn with the friendly control style

#### Scenario: Contested marker is visually distinct

- **GIVEN** an objective marker on a hex occupied by units of both sides
- **WHEN** the map renders
- **THEN** the marker SHALL be drawn with the contested style, distinct from neutral, friendly, and enemy

### Requirement: Objective Lifecycle Events

Control detection SHALL process markers in key order. Emit `ObjectiveLost` for a previous controller on contest or a change of side, then `ObjectiveCaptured` for the new side on capture, then `ObjectiveProgress` if the count changed. An empty hex alone causes no loss. Replay SHALL reproduce control and progress.

#### Scenario: Capture emits an ObjectiveCaptured event

- **GIVEN** a neutral objective hex an attacker moves onto alone
- **WHEN** end-of-turn control detection runs
- **THEN** `ObjectiveCaptured` SHALL record the marker `id`, the capturing side and the turn

#### Scenario: Event log replays objective state

- **WHEN** a completed match is rebuilt by replaying its log from the start
- **THEN** every marker's `controlSide` and `holdProgress` SHALL match the original
