## MODIFIED Requirements

### Requirement: Disclosed Section Loss On Battle Miniatures

A battle miniature SHALL omit every section, hardpoint, and fitted weapon that a disclosed destroyed location removes under the chassis section hierarchy, in both Tabletop and Orbit, directly on the unit's real artist model rather than falling back to a blocky procedural BattleMech sculpture (owner ruling, 19 December 2026). Destroyed locations SHALL reach the board only through the miniature roster, read from the same session snapshot the tokens were projected from; a board that cannot guarantee that SHALL supply none. A unit's destroyed locations SHALL be used only for a biped unit that already passes every existing miniature disclosure gate, and only where that unit's weapon rows may be disclosed. With fog of war on, an enemy SHALL contribute nothing. In a solo operation only the player's units SHALL contribute.

When a disclosed unit with an artist model has at least one omitted section, the board SHALL segment and cap the real artist model's surfaces via `segmentBodySurfaces` (using the calibrated `sectionCuts` of a prepared table when it has them; otherwise the loss cuts fitted to that print, when there are usable ones for its current board mesh; otherwise deterministic biped bounding-box cuts) and omit all affected hardpoints and mounted weapons. When a prepared bare body is available under manifest v2, custom loadouts and damaged units SHALL assemble directly on the bare body via `assembleCustomMount`. An intact unit SHALL keep its exact approved mount or gallery print unchanged. The omitted set SHALL NOT trigger a network refetch on each subsequent location loss, and the filtered/segmented parts list SHALL keep the same reference until the omitted set or the loaded artist surfaces change. When no artist model is available or loads, both battle views SHALL render clean non-miniature tactical tokens instead of blocky procedural robots. Actuator critical hits SHALL NOT remove sections. Section loss SHALL NOT change combat data, the session, saves, replays, the multiplayer protocol, or any digest.

#### Scenario: Damaged artist model clips real artist mesh instead of procedural fallback

- **GIVEN** a visible own biped with an installed artist print or approved mount whose left arm is destroyed
- **WHEN** both battle views draw it
- **THEN** the real artist mesh SHALL be segmented to remove the left arm and capped with `MechPartMaterial.Frame`
- **AND** no blocky procedural `buildSculpture` or `buildMechModel` fallback SHALL be drawn

#### Scenario: Side torso destroyed on real artist model

- **GIVEN** a visible biped with an artist model whose right torso is destroyed
- **WHEN** it is drawn
- **THEN** the right torso, right shoulder, right arm chain, and all Right Torso and Right Arm weapons SHALL be removed from the real artist mesh while the center torso, head, left side, and legs remain intact

#### Scenario: Released print with fitted loss cuts

- **GIVEN** a visible biped whose print has no calibrated `sectionCuts` and has fitted loss cuts for its current board mesh
- **WHEN** a location with a fitted box is destroyed
- **THEN** each lost section with a box SHALL be cut by that box and every other lost section by its default cut

#### Scenario: Prepared table with and without cuts

- **GIVEN** a print with a prepared table and fitted loss cuts
- **WHEN** a location is destroyed
- **THEN** the table's `sectionCuts` SHALL be used when the table has them
- **AND** the fitted cuts SHALL be used when the table has none, as for Catapult CPLT-C3 and CPLT-K3

#### Scenario: Fitted cuts that no longer apply

- **GIVEN** fitted loss cuts recorded for another board mesh of the print, or an unusable entry
- **WHEN** a location is destroyed
- **THEN** the print SHALL be cut with the default cuts

#### Scenario: Hidden damage never leaks

- **GIVEN** fog of war is on and an enemy unit has destroyed locations
- **WHEN** the board builds its miniature requests and renders the unit
- **THEN** no request SHALL carry a section loss, no omitted sections SHALL be computed, and the unit SHALL render as a neutral tactical contact

#### Scenario: Solo opponent withholds damage

- **GIVEN** a solo operation without fog of war and an opponent with a destroyed arm
- **WHEN** the board builds its miniature requests
- **THEN** the opponent's request SHALL carry no section loss and SHALL NOT expose hidden damage

#### Scenario: Stable parts across re-renders and no refetch on second limb loss

- **GIVEN** a unit with a loaded artist model and one destroyed arm
- **WHEN** the board re-renders unchanged, or when a second limb is later destroyed
- **THEN** an unchanged re-render SHALL keep the exact same parts array reference
- **AND** losing a second limb SHALL re-segment the cached raw artist surfaces without issuing a new network fetch

#### Scenario: Actuator hits only

- **WHEN** a unit's hand and lower arm actuators are destroyed but no location is
- **THEN** its artist miniature SHALL remain completely intact

#### Scenario: Session unchanged

- **WHEN** a location is destroyed during a battle
- **THEN** the serialized session, the saved game, and the replay SHALL be byte-identical to the same battle with miniatures disabled
