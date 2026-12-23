## ADDED Requirements

### Requirement: Standalone guided battle

The application SHALL offer a clearly identified scripted example at `/gameplay/demo` from Gameplay and Games. The example SHALL use the tactical hex grid, start with one unit on each side and support two or four on each side. It SHALL keep its actions and state separate from active games, saved matches, replays and campaigns.

#### Scenario: Watch without setup

- **WHEN** a visitor opens Guided Battle
- **THEN** a small scripted engagement can be watched without creating a game or supplying a force
- **AND** the current turn, phase, explanation and resulting unit condition are available
- **AND** the hands-on demo remains available through its existing route

#### Scenario: Choose a larger engagement

- **WHEN** the visitor changes the number of units per side
- **THEN** a fresh sequence opens with the chosen complement on both sides
- **AND** a selection or pending animation from the previous sequence cannot affect it

### Requirement: Inspectable action playback

The example SHALL allow play, pause, restart, speed adjustment, previous and next actions, replay and looping of one action, an optional pause at each action's end, timeline selection, seeking within an action and unit inspection. Play SHALL continue through the actions in order and stop on the final result. Previous, next, replay and timeline selection SHALL play only the chosen action and stop on its completed result. Looping SHALL repeat the current action until turned off and SHALL take precedence over pausing at an action's end. Hiding the page SHALL pause playback. It SHALL provide keyboard operation, a narrow layout and a reduced-motion presentation.

#### Scenario: Step through actions manually

- **WHEN** the visitor chooses the next action, replays an action or selects one from the timeline
- **THEN** only that action plays and playback stops on its result
- **AND** pressing Play from that completed result continues with the following action

#### Scenario: Study one action repeatedly

- **WHEN** the visitor turns on looping
- **THEN** the current action restarts from its beginning each time it finishes, even if pausing at an action's end is also on
- **AND** turning looping off lets the action finish under the other playback settings

#### Scenario: Hold each result

- **WHEN** pausing at an action's end is on and the sequence is playing
- **THEN** playback stops on each finished action's result instead of continuing
- **AND** after the final action Play starts the sequence again

#### Scenario: Examine contact

- **WHEN** the visitor freezes and seeks a shot backwards and forwards across impact
- **THEN** playback pauses at the requested point
- **AND** the flight, impact, result and condition correspond to that point
- **AND** replaying the action does not accumulate damage or stale effects

#### Scenario: Follow without continuous motion

- **WHEN** reduced motion is requested
- **THEN** the example opens paused
- **AND** choosing an action shows its completed result without animating it
- **AND** the visitor can inspect the sequence, actions and results without continuous animated effects

### Requirement: Projected demonstration effects

The example SHALL show movement along a hex path, differing flight styles for laser, energy, ballistic and missile effects, a miss, armor contact, internal damage and center torso destruction. The projected board SHALL keep these effects anchored to its terrain and units as the camera changes. Text SHALL convey the result independently of the artwork.

#### Scenario: Raised or rotated board

- **WHEN** an observer inspects a shot across elevations and rotates the tabletop
- **THEN** the effect follows the displayed attacker and the intended contact point
- **AND** a missed attack travels clear without a damage burst on the target
- **AND** when only some missiles in a salvo hit, the hits reach the target and the rest pass beside it

#### Scenario: Inspect escalating damage

- **WHEN** a hit reaches armor, internal structure or the last point of center torso structure
- **THEN** the corresponding distinct visual and textual result is available at impact
- **AND** the blast illustrates a destroyed unit without claiming an engine explosion roll
- **AND** an earlier step can be inspected again in its original condition

### Requirement: Teach the alternating turn

All formations SHALL demonstrate initiative each turn, a winner choosing to lead or defer, alternating movement and shooting declarations, and a separate volley lock followed by shot review. The example SHALL explain early attacks and ordinary melee using the same eligibility and ordering rules as live play.

#### Scenario: Watch the first turn

- **WHEN** the winning side defers
- **THEN** movement arrows remain until movement locks
- **AND** eligible early attacks resolve before shooting
- **AND** early attackers cannot attack again in ordinary melee while an early passer remains eligible

#### Scenario: Review the final volley

- **WHEN** a unit declares fire and is then destroyed in the volley
- **THEN** its return fire still resolves
- **AND** the learner can scrub through the individual results as history without changing the settled outcome

### Requirement: Compact battle review

The phone view SHALL keep the current turn, stage, action, battle position and playback controls alongside the map. It SHALL offer the full stage list, log, roster, explanation and playback options on demand. Opening a tool SHALL pause play and closing it SHALL restore focus. Desktop log rows SHALL use distinct icons with accessible names. All views SHALL preserve the outcome in text when a map label has no safe position.

#### Scenario: Scan a log with different callsign lengths

- **WHEN** the player scans a mix of movement, attacks, holds and phase changes
- **THEN** all action icons SHALL align in a single fixed column between the acting unit and its target or action
- **AND** the melee icon SHALL show two crossed silver blades in the log, caption and details
- **AND** desktop rows SHALL fit a single line at the standard text size and retain the full action in each accessible name
- **AND** touch targets SHALL remain at least 44 CSS pixels high

#### Scenario: Read a multi-weapon declaration

- **WHEN** a unit declares more than one weapon against a target
- **THEN** each weapon SHALL have its own line with the shooter, targeting icon, target and one abbreviated weapon name at the right
- **AND** each resulting shot SHALL use the same short weapon name in that column
- **AND** the log control SHALL expose the full weapon names to assistive technology
- **AND** selecting either line SHALL play the same declaration once without advancing or splitting the volley

#### Scenario: Check a jump attack on a phone

- **WHEN** the player watches a melee attack
- **THEN** the caption SHALL place the attacker and target on one line with crossed swords between them and the attack name below
- **AND** each loss SHALL appear beside the affected unit only from contact onward, including when seeking backward
- **AND** the log and caption SHALL identify the action and participants without relying on color or the icon alone

#### Scenario: Inspect an attack on either screen size

- **WHEN** the player reviews a shot or declaration on a phone or desktop
- **THEN** the caption SHALL use the same actor, icon and target layout and place the weapon below the pair
- **AND** explanatory notes about early melee, declaration order and simultaneous return fire SHALL be available in action details
- **AND** a shot's caption and tooltip SHALL withhold the roll and outcome before impact and again after seeking back
- **AND** previous and next controls SHALL name a shot by its shooter, weapon and target without revealing its outcome
- **AND** when details replace the caption, updates to the action and its results SHALL remain available to assistive technology

#### Scenario: Inspect a landing

- **WHEN** the player opens the explanation for a completed landing attack
- **THEN** each participant SHALL have one table row identifying impact or landing, the armor lost at each abbreviated location and the total
- **AND** the table SHALL combine repeated hits at one location and keep the map and playback controls clear
- **AND** the map SHALL keep its nameplates visible even if a loss label must be omitted
- **AND** no loss SHALL be shown for a frame before contact

#### Scenario: Rotate or enlarge the text

- **WHEN** the player rotates a phone or doubles the text size
- **THEN** the current action SHALL remain selected and all controls SHALL be reachable without horizontal scrolling
- **AND** the active log entry SHALL be visible below its turn heading when the player opens the log

#### Scenario: Inspect a settled volley

- **WHEN** a player steps back through a shot after locking the volley
- **THEN** the player SHALL see the historical frame for that shot
- **AND** the volley SHALL stay settled without applying damage twice
- **AND** the volley summary SHALL group actual losses by damaged unit and location
- **AND** the shot table SHALL identify shooter, target and weapon and separate the armor and internal points actually lost, excluding excess damage after destruction
- **AND** misses and frames before impact SHALL show no damage table
