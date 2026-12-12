## ADDED Requirements

### Requirement: Report each native construction quantity independently

A family calculator SHALL distinguish additive component masses, exact mass, final rounded mass, design mass, original armor points and the sum of per-location critical slot capacities. A missing input SHALL leave affected quantities unavailable with a reason. Other quantities SHALL remain independently measurable.

#### Scenario: Final rounding uses the complete design

- **WHEN** the installed equipment and chassis of a combat tank sum to 49.75 tons
- **THEN** the exact mass is 49.75 tons and the rounded mass is 50 tons
- **AND** a sum of 50.0004 tons also rounds to 50 tons

MegaMek `48fcb2f64`, TestEntity.java:339–341,355–357,993–1003,2069–2078.

#### Scenario: Number of locations exceeds the backing array

- **WHEN** a WarShip has nine locations with critical slots defined for only seven
- **THEN** the verifier capacity is 700
- **AND** this count contributes no mass

MegaMek `48fcb2f64`, TestEntity.java:2080–2086, Entity.java:6425–6431, Aero.java:144,1651–1653 and Warship.java:115–117.

#### Scenario: Unknown infantry field equipment

- **WHEN** a platoon includes a field equipment token that cannot be resolved
- **THEN** the total mass is unavailable and the token is reported
- **AND** the platoon's location capacity is still measurable
