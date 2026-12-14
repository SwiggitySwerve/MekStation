## ADDED Requirements

### Requirement: Local battle rule drafts and presets

The development wizard and solo operations screen SHALL let the owner review and edit battle rules independently of campaign presets. A named local template SHALL carry a format version, a pinned base and validated overrides. Applying it after a comparison SHALL replace only the draft. Saving the campaign SHALL publish the selection for future launches.

#### Scenario: Applying and deleting a template

- **WHEN** the owner applies a template, saves the campaign and later deletes the template
- **THEN** the saved campaign retains the reviewed values and its campaign options
- **AND** unreadable local presets cannot supply an unvalidated rule or overwrite a valid draft

#### Scenario: Reset and cancel

- **WHEN** the owner resets one rule or confirms a reset of all rules, then cancels the edit
- **THEN** the saved selection stays unchanged
- **AND** labelled keyboard controls, announced errors and restored focus keep the draft usable

### Requirement: Battle rules at review and in play

Read-only summaries SHALL identify the pinned version and differences from its defaults, with access to every effective value. Readiness and deployment SHALL show the proposed launch rules. A started battle and its replay SHALL use the recorded values.

#### Scenario: Reset while a match is active

- **WHEN** the owner saves a reset and reopens the active battle
- **THEN** the battle and its replay still show the original choice
- **AND** the next review and launch show the restored default
