## ADDED Requirements

### Requirement: Encounter preparation and return

Quick Sim and Pre-Battle SHALL use the same encounter preparation and retain the campaign and mission carried by the route. A preview SHALL NOT start or save a battle. The source SHALL check campaign launch settings against its own saved selection.

#### Scenario: A linked preview returns to setup

- **WHEN** the player follows a back link or breadcrumb from preview or setup
- **THEN** the entire encounter ID occupies one path segment and the campaign and mission survive
- **AND** a standalone route acquires no campaign merely by returning

#### Scenario: A map edit is saved but cannot be refreshed

- **WHEN** the edit succeeds and loading the latest encounters fails
- **THEN** the player sees the refresh error and cannot launch or edit stale settings
- **AND** reloading reads the saved encounter without submitting the edit again

#### Scenario: Launch was accepted before a local failure

- **WHEN** setup offers a retry for an unfinished launch
- **THEN** the retry uses the original battle and settings and prevents a replacement launch
