## MODIFIED Requirements

### Requirement: PSR Trigger — Shutdown and Startup

A reactor shutdown piloting roll SHALL add three to the pilot's skill and other applicable modifiers. Failure SHALL cause a fall. A shutdown caused by an unconscious pilot at heat 14 through 29 SHALL skip this roll.

MegaMek `48fcb2f64`, HeatResolver.java:700–712,746, TWGameManager.java:18399–18401 and TargetRoll.java:85,276–294.

#### Scenario: Shutdown triggers PSR

- **WHEN** a pilot with piloting five and no other modifiers makes a reactor shutdown roll
- **THEN** seven fails and eight succeeds
