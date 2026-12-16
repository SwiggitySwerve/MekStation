# tactical-attack-intent Specification

## Purpose
Specify the intent-first weapon-attack flow on the tactical HUD: the player composes the volley as weapon-to-target assignments (plus the torso-twist intent) on a single authoritative surface, sees rules-derived to-hit, heat, and threshold consequences live, and commits the whole volley atomically with an explicit Fire (or declines with an explicit Hold Fire). Attack rules (`to-hit-resolution`, `secondary-target-tracking`, `weapon-resolution-system`, `heat-management-system`) are consumed verbatim - this capability owns the composition UX, not the math.
## Requirements
### Requirement: Attack Intent Composition

During the weapon-attack phase the active player SHALL compose a volley as attack intent items — weapon→target assignments with per-weapon fire modes, plus the torso-twist intent (per the Torso Twist Intent requirement) — on a single planning surface before anything commits. Composition SHALL have a zero-commit guarantee: no declaration enters the resolution pipeline until the explicit Fire commit. Selecting the attacker, focusing or refocusing a target, toggling a weapon, choosing a fire mode, composing a twist and reading a preview SHALL call no state-changing method of the interactive session; only Fire and Hold Fire SHALL reach it.

**Priority**: Critical

#### Scenario: Composing assigns without declaring

- **GIVEN** the active unit has three operable weapons and an enemy in arc
- **WHEN** the player assigns two weapons to the enemy in the composer
- **THEN** no attack declaration SHALL exist in the resolution pipeline
- **AND** the composed assignments SHALL be visible as intent items

#### Scenario: A two-target composition never reaches the session

- **GIVEN** the weapon-attack phase with two valid enemies A and B
- **WHEN** the player clicks the attacker, clicks A, assigns two weapons, clicks B and assigns a third weapon
- **THEN** no state-changing method of the interactive session SHALL have been called
- **AND** no attack declaration SHALL exist in the resolution pipeline

### Requirement: Target Assignment with Primary/Secondary Surfacing

Target assignment SHALL be target-first (`attack-phase-intent-composer` design D6): clicking an enemy focuses it as the working target, and weapon toggles assign against the focused target. The working target, the primary target and the secondary targets SHALL be distinct roles. The working target SHALL only decide where the next weapon toggle assigns, and focusing SHALL never change an assignment or the primary designation. The first target assigned in the composed volley SHALL be the primary target, and every other target carrying at least one assignment SHALL be a secondary target. While weapons are being selected, clicking another valid enemy SHALL switch the working target directly, with no clear or reselection step, and every earlier assignment SHALL keep its target; clicking back to an earlier target SHALL refocus it the same way. Toggling a weapon assigned to a different target SHALL move it to the working target, and toggling a weapon already assigned to the working target SHALL unassign it. Assigning any weapon to a target other than the primary SHALL immediately display that weapon's secondary-target penalty inline (penalty values per `secondary-target-tracking`, consumed as-is). Reassigning all weapons off a target SHALL remove it from the volley. The composer SHALL name the working target beside the weapon palette, and SHALL show that no target is focused when none is. The map's target tag and lock markers keep the same distinction between the working target and the volley's primary and secondary targets; their styling is specified by `tactical-map-interface` (Target Lock Visualization, Tabletop Identity Tags and Attack Intent Map Interaction).

#### Scenario: Target-first focus drives weapon toggles

- **GIVEN** the composer is active with no assignments
- **WHEN** the player clicks enemy A and toggles two weapons, then clicks enemy B and toggles a third
- **THEN** the two weapons SHALL be assigned against A (primary) and the third against B (secondary)
- **AND** B SHALL be the working target without any clear or reselection step between the two clicks
- **AND** no weapon assignment SHALL change targets without B being the focused target at toggle time

#### Scenario: Switching back keeps every assignment

- **GIVEN** two weapons assigned to enemy A and a third assigned to enemy B, with B the working target
- **WHEN** the player clicks enemy A
- **THEN** A SHALL become the working target
- **AND** every assignment SHALL keep its target and A SHALL remain the primary target

#### Scenario: The working target is not a volley role

- **GIVEN** weapons assigned to enemy A (primary)
- **WHEN** the player focuses enemy B without assigning a weapon to it
- **THEN** the composer SHALL name B as the working target
- **AND** A SHALL remain the primary target and B SHALL NOT be a secondary target until a weapon is assigned to it

#### Scenario: Second target shows secondary penalty at assignment

- **GIVEN** weapons assigned to enemy A (primary)
- **WHEN** the player assigns a weapon to enemy B
- **THEN** that weapon's row SHALL display the secondary-target penalty before any commit
- **AND** the ledger's volley probability SHALL reflect the penalized to-hit

### Requirement: Fog-Safe Target Focus

An enemy click during composition SHALL never disclose what fog of war hides. With fog of war on, a click on an enemy hidden from the viewer SHALL leave the composition, the legacy attack plan, the UI target, the interaction step, the valid-target list and the hit-chance reading unchanged, for the first focus and for a refocus alike. The first focus SHALL admit a visible enemy that is not a valid target, so the weapon palette can label each weapon that cannot engage it with its rules-backed reason (per the Weapon Palette Legality at Source requirement); that enemy SHALL NOT become the legacy attack-plan target and the interaction SHALL stay at target selection. A refocus while weapons are being selected SHALL admit only a valid target, and a click on a visible invalid enemy SHALL leave the working target and every assignment unchanged.

#### Scenario: A hidden enemy click is ignored at first focus

- **GIVEN** fog of war is on and an enemy within weapon range is hidden from the viewer
- **WHEN** the player selects an attacker and clicks that enemy
- **THEN** no target SHALL be focused and the interaction SHALL stay at target selection
- **AND** the composition, legacy attack plan, UI target, valid-target list and hit-chance reading SHALL be unchanged

#### Scenario: A hidden or invalid enemy click is ignored at refocus

- **GIVEN** two weapons assigned to enemy A
- **WHEN** the player clicks an enemy fog hides from the viewer, or a visible enemy that is not a valid target
- **THEN** the working target, the assignments, the legacy attack plan and the interaction step SHALL be unchanged

#### Scenario: A visible invalid first focus explains itself

- **GIVEN** fog of war is off and a visible enemy is beyond every weapon's range
- **WHEN** the player selects an attacker and clicks that enemy
- **THEN** that enemy SHALL become the working target and the palette SHALL show each weapon's blocked reason against it
- **AND** the legacy attack plan SHALL NOT target it and the interaction SHALL stay at target selection

#### Scenario: Fog does not block a visible enemy

- **GIVEN** fog of war is on and an enemy is visible to the viewer
- **WHEN** the player selects an attacker and clicks that enemy
- **THEN** that enemy SHALL become the working target

### Requirement: Pre-Assignment Weapon Preview

While a working target is focused, each unassigned weapon that can legally engage it SHALL show a preview of the to-hit target number and hit chance it would have if assigned to that target, labeled as a conditional reading that names the target. The preview SHALL come from the same forecast derivation as an assigned weapon's row, including any secondary-target penalty, so assigning the weapon SHALL show the same reading. Reading a preview SHALL compose nothing. A weapon SHALL show no preview when no target is focused, when it is destroyed, or when it is blocked against the working target; a blocked weapon SHALL show its blocked reason instead. Once a weapon is assigned, its preview SHALL give way to its assigned forecast.

#### Scenario: Preview before assignment

- **GIVEN** the composer is active with no assignments
- **WHEN** the player focuses an enemy that an operable weapon can engage
- **THEN** that weapon's row SHALL show the target number and hit chance it would have if assigned, naming the enemy
- **AND** no assignment SHALL exist

#### Scenario: Preview matches the assigned reading for a second target

- **GIVEN** one weapon assigned to enemy A (primary) and enemy B focused
- **WHEN** the player assigns a previewed weapon to B
- **THEN** its assigned forecast SHALL equal the preview reading it showed, secondary-target penalty included

#### Scenario: No preview without a target or for blocked weapons

- **GIVEN** an operable weapon, a destroyed weapon and a weapon whose range cannot reach the enemy
- **WHEN** no target is focused, and then the enemy is focused
- **THEN** no weapon SHALL show a preview before the focus
- **AND** after the focus only the operable weapon SHALL show a preview, and the out-of-range weapon SHALL show its blocked reason

#### Scenario: Read listed values separately from the shot forecast

- **WHEN** a weapon appears in the desktop palette
- **THEN** the card SHALL distinguish listed heat, damage and short, medium and long ranges in hexes from the target-specific forecast
- **AND** it SHALL omit unavailable values and a range set without a positive long range

#### Scenario: A blocked reassignment leaves the original shot intact

- **GIVEN** a weapon assigned to a valid shot on A and a focused target B outside its range
- **WHEN** the palette shows the reason the weapon cannot move
- **THEN** the assignment and forecast SHALL still name and describe the shot on A
- **AND** a separate message SHALL identify B and the reason the reassignment is blocked

### Requirement: Weapon Palette Legality at Source

The weapon palette SHALL block illegal assignments at the source with the rules-backed reason: destroyed weapons, empty ammo, out-of-arc, out-of-range, and no-LOS states SHALL be unassignable, each labeled with its reason. Fire-mode selection (e.g. cluster/slug, ultra rates) SHALL occur in-palette and re-derive that weapon's forecast row.

#### Scenario: Out-of-arc weapon blocked with reason

- **GIVEN** a rear-mounted weapon whose arc excludes the assigned target
- **WHEN** the palette renders
- **THEN** that weapon SHALL be unassignable to the target
- **AND** its row SHALL name the arc restriction as the reason

### Requirement: Torso Twist Intent

Torso twist SHALL be a composer intent item (`attack-phase-intent-composer` design D7): setting or changing the twist within the composer SHALL recompute arc feasibility live across all weapon rows and target encodings, and clearing the twist SHALL restore the prior gating exactly. Twist legality and arc math are consumed from the existing torso-twist rules verbatim. Assignments made legal only by the composed twist SHALL be blocked at the source again if the twist is removed.

#### Scenario: Twist unlocks an arc live

- **GIVEN** a rear-arc enemy that no assigned weapon can currently bear on
- **WHEN** the player composes a torso twist toward that enemy
- **THEN** the affected weapon rows SHALL become assignable against it without any commit
- **AND** removing the twist SHALL re-block those rows at the source

### Requirement: Heat and Effect Ledger

The composer SHALL total the composed volley live: heat generated on top of banked movement heat, expected damage, and hit probabilities per weapon and for the volley, derived from the existing to-hit forecast calculators. Threshold consequences (shutdown risk, ammo-explosion exposure) SHALL be displayed when the composed heat crosses them.

#### Scenario: Ledger updates as assignments change

- **GIVEN** a composed volley generating 12 heat over 10 dissipation
- **WHEN** the player removes a 4-heat weapon from the volley
- **THEN** the ledger heat total SHALL update to 8 without a commit
- **AND** any threshold chip no longer applicable SHALL clear

### Requirement: Live Feasibility Gating Never Blocks Heat

Rules-illegal assignments SHALL be blocked at the source; legal-but-hot compositions SHALL NEVER be blocked — heat is a strategic resource and the composer SHALL display overheat consequences instead of forbidding them. The composer SHALL never auto-deselect an assigned weapon.

#### Scenario: Overheating volley stays composable

- **GIVEN** a composed volley that would push the unit past a shutdown-risk threshold
- **WHEN** the ledger renders
- **THEN** the volley SHALL remain composable and fireable
- **AND** the shutdown-risk consequence SHALL be displayed

### Requirement: Volley Resolver and Explicit Fire

The resolver SHALL present the composed volley's summary and consequences, and an explicit Fire control SHALL commit the whole volley atomically into the existing attack-declaration pipeline. The composer SHALL never auto-fire. Declining to attack SHALL be an explicit Hold Fire. Fire SHALL be disabled with a player-facing hint until at least one legal assignment exists.

#### Scenario: Fire commits the whole volley atomically

- **GIVEN** three weapons assigned across two targets
- **WHEN** the player activates Fire
- **THEN** all three declarations SHALL enter the resolution pipeline as one committed volley
- **AND** the resulting declarations SHALL be identical to the same volley built through the legacy flow

#### Scenario: Hold Fire is explicit

- **GIVEN** an empty composed volley
- **WHEN** the player ends their attack activation
- **THEN** the pass SHALL be an explicit Hold Fire action, not a silent timeout

### Requirement: Single Attack Authority

While the composer is active it SHALL be the sole weapon-attack declaration surface: dock weapon commands and enemy-token context menus SHALL route into composer state rather than mutating the attack plan directly, and no secondary surface SHALL commit declarations. The command registry that the dock and context menus share SHALL offer the declare command only as a composer focus, which focuses the working target and changes no assignment and no attack plan, and SHALL withhold the volley-fire and clear-attacks commands. It SHALL also withhold the immediate torso-twist command, because the composer drafts the twist and declares it only when Fire commits. The legacy combat planning panel SHALL render nothing during the weapon-attack phase. When the composer is not active, the registry SHALL keep the legacy weapon and torso-twist commands.

#### Scenario: Context menu routes into the composer

- **GIVEN** the composer is active with no assignments
- **WHEN** the player uses an enemy token's context-menu attack command
- **THEN** the result SHALL focus that enemy as the composer's working target
- **AND** no assignment and no attack plan SHALL change
- **AND** no declaration SHALL be committed by the menu action itself

#### Scenario: Immediate commands are withheld while composing

- **GIVEN** the composer is active
- **WHEN** the command registry is built for the combat surface
- **THEN** it SHALL contain neither the volley-fire nor the clear-attacks command nor the immediate torso-twist command
- **AND** with the composer inactive the registry SHALL contain all three

#### Scenario: The legacy planning panel stays empty

- **GIVEN** a selected unit during the weapon-attack phase
- **WHEN** the combat planning panel renders
- **THEN** it SHALL render nothing

