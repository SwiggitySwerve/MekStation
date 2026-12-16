## ADDED Requirements

### Requirement: Solo battle presentation and order preview

Solo Operations SHALL use disclosed session facts for the live board, unit list, orders, recent combat and replay. Displaying a design or quoting an order SHALL leave the recorded session, stored result and server decisions unchanged.

#### Scenario: Identify a stock unit on both sides

- **GIVEN** a session unit with an exact public stock design reference, no custom construction and no conflicting known mass
- **WHEN** the player reads its name or views its miniature
- **THEN** the presentation SHALL use the design name and preserve a distinct recorded name as a cue to tell copies apart
- **AND** a name equal to the unit ID or design reference SHALL add no suffix
- **AND** the miniature SHALL use recorded mass first, then the player's own adapted mass if available, then stock mass
- **AND** an unknown design, a custom construction or a mass conflict SHALL preserve the recorded identity without guessing a design from its ID
- **AND** this lookup SHALL neither reveal an opponent's private profile nor change the order of targets at equal distance

#### Scenario: Quote the whole move before sending it

- **GIVEN** a destination with a six-point path, a final turn worth three points and eight walking points available
- **WHEN** the player chooses the final facing
- **THEN** the panel SHALL quote nine of eight, explain the shortfall and disable Move Unit
- **AND** selecting a legal one-point turn instead SHALL quote seven and allow the order
- **AND** the preview SHALL use the committed movement validator with the player's available state and rules
- **AND** any other refusal SHALL withhold private details and the server SHALL still validate the order

#### Scenario: A limit is reached at the start of a turn

- **GIVEN** a solo battle configured to end when turn three begins
- **WHEN** the owner reviews deployment
- **THEN** the review SHALL explain that cutoff
- **AND** the running review SHALL label the current turn
- **AND** after completion the review and mission history SHALL identify the recorded ending turn without claiming three full turns of play
