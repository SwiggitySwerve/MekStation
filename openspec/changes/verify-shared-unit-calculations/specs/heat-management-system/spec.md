## MODIFIED Requirements

### Requirement: Water Cooling Bonus

A BattleMech at depth two or greater, or prone in water, SHALL gain extra cooling equal to its working heat sink capacity, capped at six. Each working double sink contributes two. Destroyed sinks contribute zero. A standing BattleMech at depth one SHALL gain the working capacity of leg-mounted sinks, capped at six and at total working capacity. When leg placement is unavailable it SHALL retain the local +2 estimate.

MegaMek `48fcb2f64`, Mek.java:2408–2447. MegaMek counts submerged sinks in the legs for a standing BattleMech in shallow water.

#### Scenario: Standing in water depth 1

- **WHEN** a unit with ten working single sinks and unknown leg placement stands in depth-one water
- **THEN** its total dissipation is 12

#### Scenario: Known leg placement

- **WHEN** a standing BattleMech with ten working single sinks has one of them in a leg in depth-one water
- **THEN** total dissipation is 11
- **AND** moving that sink into the torso reduces total dissipation to ten

#### Scenario: Standing in water depth 2+

- **WHEN** the same unit stands in depth-two water
- **THEN** its total dissipation is 16

#### Scenario: Damaged double sinks

- **WHEN** the submerged unit has three double sinks and one is destroyed
- **THEN** its working capacity is four and its bonus is four

#### Scenario: No water

- **WHEN** the unit is on dry ground
- **THEN** it gains no water cooling

### Requirement: Water Cooling Bonus Applied

Both the interactive resolver and the simulation runner SHALL apply the water cooling bonus once per heat phase and report it separately from working sink capacity.

#### Scenario: Water depth 1

- **WHEN** a prone BattleMech with ten working single sinks dissipates in depth-one water
- **THEN** each resolver reports ten base and six extra

#### Scenario: Water depth 2+

- **WHEN** a standing BattleMech with ten working single sinks begins dissipation at 20 heat in deep water
- **THEN** both resolvers finish at four heat
