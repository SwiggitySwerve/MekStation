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

MekStation SHALL measure finished mass to the nearest 0.01 ton by default. Battle Armor, ProtoMechs and support vehicles with a design mass below 5 tons, including fixed-wing support, SHALL use whole kilograms for their native mass limits. Decimal ties round away from zero. Remaining capacity SHALL be the difference of the measured operands. Component calculations SHALL preserve raw contributions until a construction rule specifies an increment. A final half-ton ceiling used for reference comparison SHALL NOT consume local capacity.

#### Scenario: The load crosses the support size boundary

- **WHEN** a 4,999 kg support vehicle carries a total of 5,000 kg
- **THEN** the editor, validator and save check report a 1 kg excess
- **AND** a support design of exactly 5 tons uses the default 0.01 ton precision
- **AND** a light combat vehicle uses the default precision regardless of size

#### Scenario: The individual limit is strict

- **WHEN** one 750 kg suit carries 751 kg and the squad is within its allowance
- **THEN** the suit exceeds its limit by 1 kg
- **AND** a ProtoMech arm with a zero-kilogram limit also rejects a 1 kg load

MegaMek `48fcb2f64`, RoundWeight.java:90–96, EntityWeightClass.java:76,333–391, TestBattleArmor.java:1033–1062 and TestProtoMek.java:170–172.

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


### Requirement: Preserve construction facts through supported editor sessions

Reopening a design SHALL apply authored values before deriving aircraft engine rating and suit mass. The library and vault export actions SHALL resolve the editor by tab identity and family. Read-only capital designs SHALL expose their BV scope and construction diagnostics without creating an editable store.

#### Scenario: Older derived values and unavailable mass

- **WHEN** a saved editor contains a stale rating or the suit class limit in place of measured mass
- **THEN** the editor derives the result from the represented design
- **AND** an unresolvable suit mass stays unavailable through save and reopen

#### Scenario: Older infantry with a retained source

- **WHEN** a legacy infantry editor lacks installation rows and still contains the old default kit selection
- **THEN** the upgrade retains the source kit, flags, movement and field equipment unless an edit or clear is established
- **AND** carrying weight and BV use the same effective facts

#### Scenario: Closing a read-only design

- **WHEN** a capital design opens alongside an editable design
- **THEN** an editor save or active-editor export for the capital tab is unavailable
- **AND** closing that tab releases its frozen view without changing other tabs

#### Scenario: Paid Small Craft armor changes

- **WHEN** a Small Craft has an explicit armor budget different from the installed allocation
- **THEN** native and portable conversion preserve that budget, including explicit zero
- **AND** changing the armor invalidates a stale imported budget unless the user supplies a new value

#### Scenario: Two array values change by opposite amounts

- **WHEN** one mount gains the same Battle Value another loses on save and reopen
- **THEN** the comparison SHALL report both changes even when the unit total is unchanged
- **AND** an identifier change alone at the same mount number and location SHALL be reported separately from a value change
- **AND** a lost, added or ambiguous mount SHALL remain visible in the comparison

The [term comparison](../../../../../scripts/runtime-roundtrip/term-drift.mjs) is diagnostic. Matching values alone do not prove equipment identity. See MegaMek `48fcb2f64a1b`, `MekFileParser.java:895–948` and `BVCalculator.java:807–816`.

MegaMek `48fcb2f64a1b`, BLKSmallCraftFile.java:200–204, BLKFile.java:1371–1373, SmallCraft.java:783–796, BLKInfantryFile.java:183–260, TestInfantry.java:538–674, TestBattleArmor.java:1293–1314 and BLKAeroSpaceFighterFile.java:124–145.
