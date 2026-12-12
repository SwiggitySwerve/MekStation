## MODIFIED Requirements

### Requirement: Pilot Wound Modifier

MekStation SHALL add one to the ranged attack number for each pilot wound. Pain Resistance SHALL leave this number unchanged, as defined in the [pilot ability rules](../../../../specs/combat-resolution/spec.md#requirement-source-backed-consciousness-toughness-boundary).

This is the existing MekStation difference documented under [pilot skill use](../../../../specs/combat-resolution/spec.md#requirement-source-backed-pilot-skill-use-rows). MegaMek 48fcb2f64, ComputeAttackerToHitMods.java:424–447, leaves the BattleMech gunnery number unchanged by wounds.

#### Scenario: 1 wound penalty

- **WHEN** a BattleMech pilot with gunnery 4 and one wound fires at short range without other modifiers
- **THEN** the attack number is 5

#### Scenario: 3 wounds penalty

- **WHEN** the same pilot has three wounds
- **THEN** the attack number is 7

#### Scenario: Pain Resistance and two wounds

- **WHEN** the same pilot has two wounds and Pain Resistance
- **THEN** the attack number is 6, the same as for two wounds without the ability
