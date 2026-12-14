## ADDED Requirements

### Requirement: Solo condition across deployments

Solo settlement SHALL match each deployed player unit to its recorded roster instance, design, pilot and opening condition. It SHALL persist remaining armor by arc, structure by construction location, ammunition by bin and end heat, keeping pilot wounds on the roster. The desk and launch preview SHALL use the same per-unit deployment reasons.

#### Scenario: Torso damage and remaining ammunition

- **WHEN** the combat log mirrors torso structure under a rear armor arc absent from the construction's structure map
- **THEN** the campaign keeps only the construction's structure locations and preserves the separate rear armor
- **AND** redeployment uses the remaining points and ammunition without changing the first replay or the assigned design

#### Scenario: Damaged, destroyed and unsupported states

- **WHEN** a damaged unit with representable condition and an available pilot has only queued work
- **THEN** the owner sees the risks and may deploy the unit
- **AND** a destroyed unit, unavailable pilot, missing required condition or unsupported destroyed location or component blocks deployment

## MODIFIED Requirements

### Requirement: Deploy gate predicate is centralized

`isUnitCombatReady(state)` SHALL be the shared physical gate for combat state, requiring `combatReady` and CT structure > 0, treating an absent CT (vehicles, aerospace, infantry) as intact. The readiness selector SHALL combine that result with campaign authority, pilot status, refits and repairs. A solo opening additionally requires a condition the engine can represent.

#### Scenario: Combat-ready flag false

- **THEN** `combatReady` false → not ready

#### Scenario: CT destroyed

- **THEN** CT structure 0 → not ready, whatever `combatReady` says

#### Scenario: Non-mech unit with absent CT entry

- **THEN** no CT entry and `combatReady` true → ready

#### Scenario: Repair completion flips combatReady

- **THEN** completing a "rebuild destroyed unit" job sets `combatReady` back to true
