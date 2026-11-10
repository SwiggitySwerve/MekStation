## ADDED Requirements

### Requirement: Fixed spreadable marker recovery
The unit loader SHALL recover each exact native structure or armor marker identity as one fixed, nonremovable spreadable mount owning all source cells.

#### Scenario: Puma A fixed marker mounts
- **WHEN** Puma A is loaded
- **THEN** Clan Endo Steel and Clan Ferro-Fibrous each have one fixed mount owning their seven pinned Java cells

#### Scenario: Save and reopen grouped markers
- **WHEN** a grouped design is saved and reopened
- **THEN** equipment contains one record per marker identity and criticalSlots preserves every occupied cell without rewriting identities

#### Scenario: Material edit
- **WHEN** structure or armor material changes
- **THEN** the prior material mount and all its cells are replaced together and preview and BV projection use every spread location
