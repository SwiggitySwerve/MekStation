## ADDED Requirements

### Requirement: Live BattleMech miniature inspector

The editor SHALL offer an optional live model of the current BattleMech using the same builder as the workshop. A preview SHALL never write to a design or require saving.

#### Scenario: Change an allocation

- **WHEN** the player moves, reverses, assigns or removes equipment in the open editor
- **THEN** the miniature follows the unsaved design and selected item
- **AND** unlocated equipment is identified separately and omitted from the body

#### Scenario: Use a custom frame

- **WHEN** there is no matching chassis, tonnage and configuration
- **THEN** the inspector identifies the fallback frame
- **AND** editing remains usable when preview data cannot be loaded
