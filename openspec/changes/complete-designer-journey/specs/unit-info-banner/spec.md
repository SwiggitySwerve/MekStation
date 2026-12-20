## ADDED Requirements

### Requirement: Family Build Status guidance

The aerospace, Battle Armor, infantry and ProtoMech editors SHALL show a Build Status control and panel that list the live results of the rule owners their tabs already show. Each issue SHALL keep the owner's message, with any leading rule id removed, and its suggestion. Where a correction exists, the issue SHALL name the tab and control that corrects it, chosen from the rule's id and category rather than its wording. The control SHALL count errors and warnings and read "OK" when there are none. Choosing a correction SHALL open that tab and focus the control. When the control cannot take focus, for example because the design is read-only, the layout hides it or it is disabled, focus SHALL move to the tab's panel. Guidance SHALL NOT change the design, add a rule, change a rule's severity or rewrite its message. The BattleMech and vehicle editors keep their existing Build Status. Capital ships remain view-only and have no editor guidance.

#### Scenario: Correction focuses the control

- **GIVEN** a ProtoMech whose armor breaks a rule its Armor tab already shows
- **WHEN** the player chooses that issue's correction in Build Status
- **THEN** the Armor tab SHALL open and its armor control SHALL receive focus

#### Scenario: Correction behind a hidden tab

- **GIVEN** an infantry platoon whose field gun is incompatible with its motive while the Field Guns tab is hidden
- **WHEN** Build Status lists the field-gun motive error
- **THEN** its correction SHALL point to the motive control

#### Scenario: Advisory stays a warning

- **GIVEN** a Battle Armor squad whose size draws an advisory
- **WHEN** Build Status lists it
- **THEN** it SHALL be counted as a warning on the squad size control
- **AND** a legal suit SHALL report no issues

#### Scenario: Check a personnel design on a phone

- **WHEN** an Infantry or Battle Armor editor shows its section picker
- **THEN** a separate Build Status button of at least 44 × 44 CSS pixels SHALL share that row
- **AND** the five statistics SHALL stay together at 390 px and reflow into groups of three and two at 320 px without splitting words
- **AND** the checks panel SHALL fit the viewport and return focus to the button on Escape
