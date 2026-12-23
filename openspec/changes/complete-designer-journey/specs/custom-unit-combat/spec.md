## ADDED Requirements

### Requirement: Saved design eligibility report

`GET /api/units/custom/:id/eligibility` SHALL report, for one plain saved design id, a combat verdict and a Solo campaign verdict for the design's current saved version. The combat verdict SHALL be eligible exactly when the server custom combat reader, the reader the combat catalog lists from, accepts the saved construction. The Solo verdict SHALL be eligible exactly when Solo enrollment's own design check, run without a transaction or write, accepts the design at that version. Each refusal SHALL carry a reason code, a message and a next step. The report SHALL carry no construction data, SHALL NOT be cached and SHALL return 404 for an id that is not a plain saved design in the library. The route SHALL be covered by the existing same-host guard and SHALL add no other authentication, authorization or permission. The report SHALL NOT add a combat, construction or enrollment rule.

#### Scenario: Supported saved BattleMech

- **GIVEN** a saved biped BattleMech the combat reader accepts
- **WHEN** its eligibility is requested
- **THEN** both verdicts SHALL be eligible and the Solo message SHALL name the saved version that would be pinned

#### Scenario: Unsupported configuration or unit type

- **GIVEN** a saved quad BattleMech
- **WHEN** its eligibility is requested
- **THEN** combat SHALL refuse with `unsupported-configuration`, naming the configurations combat accepts for that unit type
- **AND** a saved unit type that has no combat snapshot SHALL refuse with `unsupported-unit-type`, saying that no change to the design will make it deployable
- **AND** a supported type whose construction fails the combat check SHALL refuse with `invalid-construction` and send the player back to the customizer
- **AND** Solo SHALL refuse with `not-combat-eligible` and repeat the combat next step

#### Scenario: Saved vehicle fights but cannot join Solo

- **GIVEN** a stock Manticore edited in the vehicle editor and saved to the library
- **WHEN** the server restarts and lists, adapts and runs the saved revision
- **THEN** the combat catalog SHALL list it and one full engine turn SHALL accept the player's movement and weapon attack, with replay rebuilding the same vehicle state
- **AND** its eligibility SHALL report combat eligible and Solo refused with `family-not-enrollable`
- **AND** the stock Manticore SHALL still enroll in the same Solo company slot

#### Scenario: Reopen a saved fighter for a ground-map battle

- **GIVEN** a player saves a Stuka with six armor points moved from aft to nose and restarts the server
- **WHEN** the player commands a ground-map turn with the saved fighter
- **THEN** movement and weapon orders SHALL be accepted and replay SHALL rebuild the same fighter state
- **AND** the saved fighter SHALL remain ineligible for Solo enrollment

### Requirement: Saved design page shows eligibility

The saved design detail page SHALL show both verdicts with their messages and, for a refusal, the next step. A capital ship SHALL show combat as not eligible. When the page shows an older saved version than the checked one, the page SHALL say which version the results describe and offer Reload. When the editor holds unsaved changes the page SHALL say they are not checked. A failed check SHALL offer Retry. A malformed answer, or an answer for a different design, SHALL be shown as an error. A late answer for an earlier design or version SHALL NOT be shown. A new saved version SHALL trigger a new check.

#### Scenario: Stale page

- **GIVEN** the page shows version 2 and the library holds version 3
- **WHEN** eligibility loads
- **THEN** the page SHALL state that the results are for version 3 and offer Reload
