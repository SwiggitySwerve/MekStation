## MODIFIED Requirements

### Requirement: Range Brackets

Weapons SHALL define range brackets for to-hit modifiers.

#### Scenario: Per-weapon range definition

- **WHEN** weapon has ranged attack
- **THEN** weapon SHALL define minimum range from `IWeaponData` (optional, 0 if absent)
- **AND** weapon SHALL define short, medium, long ranges from `IWeaponData`
- **AND** each mount SHALL use the [range and minimum-range modifiers](../to-hit-resolution/spec.md#requirement-range-bracket-modifiers) for its own profile

### Requirement: Weapon Range from IWeaponData

Combat resolution SHALL use actual per-weapon range brackets from `IWeaponData` instead of hardcoded values.

#### Scenario: Weapon-specific range brackets

- **WHEN** determining range modifiers for a weapon attack
- **THEN** the weapon's `IWeaponData.shortRange`, `IWeaponData.mediumRange`, and `IWeaponData.longRange` SHALL be used
- **AND** the hardcoded range brackets `(3, 6, 9)` SHALL NOT be used

#### Scenario: Minimum range penalty

- **WHEN** a weapon has a minimum range defined in IWeaponData
- **THEN** standard ground-to-ground attacks SHALL apply the [inclusive minimum-range penalty](../to-hit-resolution/spec.md#requirement-minimum-range-penalty) to that mount
