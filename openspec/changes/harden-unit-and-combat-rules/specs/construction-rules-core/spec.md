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

### Requirement: Measure local tonnage consistently

MekStation SHALL round completed allocations, design capacities and applicable limits to the nearest 0.01 ton with decimal ties away from zero. Remaining capacity SHALL be the difference of the measured operands. Component calculations SHALL preserve raw contributions until a construction rule specifies an increment. A final half-ton ceiling used for reference comparison SHALL NOT consume local capacity.

#### Scenario: Local capacity retains the unused quarter ton

- **WHEN** an aircraft with capacity 50 tons has 49.75 tons installed
- **THEN** the editor, save check and validator have 0.25 ton remaining
- **AND** the reference calculation still records 50 tons after its final ceiling

#### Scenario: Real differences survive the precision boundary

- **WHEN** a unit with a strict 50 ton limit uses 50.004 tons
- **THEN** it has zero remaining and no overweight error
- **AND** at 50.005 tons it exceeds the limit by 0.01 ton
- **AND** an unavailable mass cannot be reported as zero or as in budget

#### Scenario: Components round once at the required step

- **WHEN** a small support vehicle component weighs exactly 2,007,000 grams after applying its gram rule
- **THEN** the kilogram ceiling gives 2,007 kilograms
- **AND** one additional gram raises the charge to 2,008 kilograms

MegaMek `48fcb2f64`, RoundWeight.java:55–68,118–121 and TestSupportVehicle.java:754–764. The hundredth-ton decision is a MekStation policy.

### Requirement: Trace calculation stages without changing results

On request the comparison SHALL report each observable calculation stage with its rule, units, operands and expected and actual values. It SHALL distinguish representation differences and declared rounding from missing inputs, invalid numbers and inconsistent results. It SHALL retain the first unexplained difference when an aggregate agrees.

#### Scenario: Opposing changes cancel in a total

- **WHEN** two observed terms change by equal and opposite amounts
- **THEN** the audit identifies both changed terms and the first affected stage
- **AND** computing the audit leaves the result and the source design unchanged
