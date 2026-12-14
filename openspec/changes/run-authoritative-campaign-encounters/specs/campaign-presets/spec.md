## ADDED Requirements

### Requirement: Versioned battle choices

The solo development path SHALL accept only a pinned MekStation v1 selection with sparse overrides. The typed definitions SHALL supply the labels, explanations, allowed choices, defaults and calculation owners. Validation at edit, import and launch SHALL identify invalid fields without changing the draft or saved selection. Battle choices SHALL leave campaign presets and independent scenario flags intact.

#### Scenario: A zero survives normalization

- **WHEN** a draft sets the ranged penalty to zero and cover to its inherited replacement behavior
- **THEN** only the explicit zero remains and resetting that choice restores the pinned default
- **AND** unknown fields, numeric strings, fractions and unsupported versions fail without fallback
