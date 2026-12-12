## ADDED Requirements

### Requirement: Preserve location and movement inputs for BattleMech BV

The BattleMech editor and design reader SHALL supply the same armor types and movement modes to the BV calculator for the same design. A change to armor points SHALL use the type of the affected location, including a torso's rear armor.

#### Scenario: Equal points on different armor types

- **WHEN** a design moves one armor point from a standard leg to a hardened torso
- **THEN** total armor points stay equal and armor BV rises by 2.5
- **AND** an unchanged save and reopen retain the edited allocation and the original per-location types

#### Scenario: Underwater and jump movement

- **WHEN** running MP is 4 and the unit has 6 underwater MP and no jump MP
- **THEN** the defensive movement factor is 1.2 before signature effects
- **AND** replacing those underwater MP with 6 jump MP gives 1.3

MegaMek 48fcb2f64, BVCalculator.java:359–420,461–462,651–687,1489–1498 and Compute.java:3124–3145.
