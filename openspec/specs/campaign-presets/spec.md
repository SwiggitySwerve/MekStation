# campaign-presets Specification

## Purpose

Defines campaign option presets, option metadata, preset application and sharing, option validation and campaign-type defaults.

## Requirements
### Requirement: Preset Definitions

The system SHALL define 4 built-in presets (CASUAL, STANDARD, FULL, CUSTOM) as `IPresetDefinition` with id, name, description, icon and `Partial<ICampaignOptions>` overrides. Every built-in preset except CUSTOM SHALL set a positive `startingFunds`.

#### Scenario: Casual preset configuration

- **THEN** `useTurnover`, `useTaxes`, `trackFactionStanding` and `useRandomEvents` are false; `healingRateMultiplier` is 2.0
- **AND** `startingFunds` > 0

#### Scenario: Standard preset configuration

- **THEN** `useTurnover`, `useRoleBasedSalaries`, `trackFactionStanding` and `useRandomEvents` are true; `useTaxes` is false
- **AND** `startingFunds` > 0

#### Scenario: Full preset configuration

- **THEN** `useTurnover`, `useRoleBasedSalaries`, `useTaxes`, `trackFactionStanding` and `useRandomEvents` are true
- **AND** `startingFunds` > 0

#### Scenario: Custom preset has no overrides

- **THEN** overrides are empty (`createDefaultCampaignOptions` defaults apply)

#### Scenario: Preset-created campaign is not born insolvent

- **GIVEN** a campaign created with STANDARD
- **THEN** its starting balance SHALL equal the preset's `startingFunds`
- **AND** the operations queue SHALL NOT raise a critical zero-runway finance alert from the starting state alone

### Requirement: Option Metadata Registry

The system SHALL keep an `OPTION_META` entry for every `ICampaignOptions` key: group (`OptionGroupId`), label, description, type (boolean/number/string/enum), optional min/max/step, optional `enumValues` and `defaultValue`.

#### Scenario: Every option has metadata

- **THEN** `OPTION_META` has exactly one entry per `ICampaignOptions` key

#### Scenario: Metadata includes valid group assignment

- **THEN** `healingRateMultiplier` is PERSONNEL, type number, min 0, with label and description

### Requirement: Preset Application Service

The system SHALL provide `applyPreset`, which layers defaults, then campaign-type adjustments, then preset overrides into a complete `ICampaignOptions`.

#### Scenario: Apply preset layers correctly

- **THEN** MERCENARY + CASUAL yields defaults, then MERCENARY adjustments, then CASUAL overrides

#### Scenario: Apply preset for CLAN type

- **THEN** CLAN + STANDARD gives `allowClanEquipment` true (type) and `useTurnover` true (preset)

### Requirement: Preset Export and Import

The system SHALL provide `exportPreset` (options → JSON string) and `importPreset` (JSON → `Partial<ICampaignOptions>`) for sharing.

#### Scenario: Export roundtrip

- **THEN** importing an export reproduces the original options exactly

#### Scenario: Import invalid JSON

- **THEN** `importPreset("not valid json")` throws

### Requirement: Option Validation

The system SHALL validate options for numeric ranges, types and logical consistency, returning errors for invalid values and warnings for weak combinations.

#### Scenario: Negative salary multiplier

- **THEN** `salaryMultiplier` −1 is an error (below minimum)

#### Scenario: Tax rate out of range

- **THEN** `taxRate` 150 is an error (maximum 100)

#### Scenario: Logical dependency warning

- **THEN** `useTaxes` without `useRoleBasedSalaries` warns that taxes need salary tracking to matter

### Requirement: Campaign Type Defaults

The system SHALL provide `getCampaignTypeDefaults` returning per-type overrides. CLAN enables `allowClanEquipment` and `useFactionRules`. HOUSE_COMMAND sets `salaryMultiplier` 0 because the house pays salaries. PIRATE adjusts salvage rates. MERCENARY has no overrides.

#### Scenario: Clan type defaults

- **THEN** `allowClanEquipment` and `useFactionRules` are true

#### Scenario: House Command type defaults

- **THEN** `salaryMultiplier` is 0

#### Scenario: Mercenary type has no special defaults

- **THEN** overrides are empty

### Requirement: Versioned battle choices

The solo development path SHALL accept only a pinned MekStation v1 selection with sparse overrides. The typed definitions SHALL supply the labels, explanations, allowed choices, defaults and calculation owners. Validation at edit, import and launch SHALL identify invalid fields without changing the draft or saved selection. Battle choices SHALL leave campaign presets and independent scenario flags intact.

#### Scenario: A zero survives normalization

- **WHEN** a draft sets the ranged penalty to zero and cover to its inherited replacement behavior
- **THEN** only the explicit zero remains and resetting that choice restores the pinned default
- **AND** unknown fields, numeric strings, fractions and unsupported versions fail without fallback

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
