# secondary-target-tracking Specification

## Purpose

Defines primary/secondary target designation per turn, secondary-target to-hit penalties by arc, Multi-Tasker and Multi-Trac interactions, and per-turn target tracking state.

## Requirements

### Requirement: Primary/Secondary Target Designation

Each unit's first declared target in a turn SHALL be primary (no penalty); every later target SHALL be secondary and take the secondary penalty.

#### Scenario: First target is primary

- **WHEN** a unit's first attack of the turn targets A
- **THEN** A SHALL be primary with no secondary penalty

#### Scenario: Additional targets are secondary

- **WHEN** the unit then attacks B
- **THEN** B SHALL be secondary and take the penalty

### Requirement: Secondary Target Penalty — Front Arc

A secondary target in the attacker's front arc SHALL add +1 to-hit.

#### Scenario: Secondary target in front arc

- **WHEN** a unit fires at a secondary target in its front arc
- **THEN** the attack SHALL get +1

### Requirement: Secondary Target Penalty — Other Arcs

A secondary target outside the front arc SHALL add +2 to-hit.

#### Scenario: Secondary target in side or rear arc

- **WHEN** a unit fires at a secondary target in a side or rear arc
- **THEN** the attack SHALL get +2

### Requirement: Multi-Tasker SPA Interaction

Multi-Tasker SHALL reduce the secondary penalty by 1.

#### Scenario: Multi-Tasker reduces front arc secondary penalty

- **WHEN** a Multi-Tasker pilot fires at a front-arc secondary target
- **THEN** the penalty SHALL be 0

#### Scenario: Multi-Tasker reduces other arc secondary penalty

- **WHEN** a Multi-Tasker pilot fires at a secondary target outside the front arc
- **THEN** the penalty SHALL be +1

### Requirement: Multi-Trac Quirk Interaction

The Multi-Trac quirk SHALL remove the front-arc secondary penalty (treated as primary) and leave other arcs at +2.

#### Scenario: Multi-Trac eliminates front arc penalty

- **WHEN** a Multi-Trac unit fires at a front-arc secondary target
- **THEN** no secondary penalty SHALL apply

#### Scenario: Multi-Trac does not affect other arcs

- **WHEN** it fires at a secondary target outside the front arc
- **THEN** the normal +2 SHALL apply

### Requirement: Target Tracking Per Turn

Declared targets SHALL be tracked per unit per turn, cleared at each new turn, with one designation per target regardless of weapon count.

#### Scenario: Target tracking resets each turn

- **WHEN** a new turn begins
- **THEN** all declared target lists SHALL clear and the first target that turn SHALL be primary

#### Scenario: Multiple weapons at same target

- **WHEN** a unit fires several weapons at one target
- **THEN** one designation SHALL be recorded and all those weapons SHALL share its status

### Requirement: Target Tracking State

Target tracking SHALL live in the unit's per-turn `declaredTargetsThisTurn`, updated immutably via events.

#### Scenario: Target tracking in game state

- **WHEN** a unit declares an attack
- **THEN** the target id SHALL be added to `declaredTargetsThisTurn` immutably via events
