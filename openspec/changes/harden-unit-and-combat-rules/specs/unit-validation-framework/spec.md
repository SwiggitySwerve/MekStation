## ADDED Requirements

### Requirement: Select the overweight allowance by verifier

The validation service and the unit handler SHALL apply the same inclusive overweight allowance to the same complete construction result. A missing or unrecognized family SHALL grant no extra weight.

#### Scenario: Distinguish a conventional fighter from fixed-wing support

- **WHEN** a conventional fighter and a fixed-wing support vehicle each exceed their design weights by 0.25 tons
- **THEN** the fighter passes the overweight check and the support vehicle fails it
- **AND** the fighter fails if the excess rises above 0.25 tons

MegaMek `48fcb2f64`, TestEntity.java:137–163,1063–1094, TestXMLOption.java:54–55,148–150 and FixedWingSupport.java:131–133. See also mm-data `50f7efef0`, UnitVerifierOptions.xml:34–36,84–86,135–137.
