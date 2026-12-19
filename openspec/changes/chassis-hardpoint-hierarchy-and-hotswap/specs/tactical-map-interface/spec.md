## ADDED Requirements

### Requirement: Disclosed Section Loss On Battle Miniatures

A battle miniature SHALL omit every section, hardpoint and fitted part that a disclosed destroyed location removes under the chassis section hierarchy, in both Tabletop and Orbit. Destroyed locations SHALL reach the board only through the miniature roster. They SHALL be read from the same session snapshot the tokens were projected from, and a board that cannot guarantee that SHALL supply none. A unit's destroyed locations SHALL be used only for a biped unit that already passes every existing miniature disclosure gate, and only where that unit's weapon rows may be disclosed. With fog of war on, an enemy SHALL contribute nothing. In a solo operation only the player's units SHALL contribute.

A unit with at least one omitted section SHALL draw the section-aware procedural miniature with its disclosed fittings instead of a gallery print or prepared mount. An intact unit SHALL keep its current print, mount and fallbacks unchanged. The omitted set SHALL NOT be part of the model load key. The filtered parts list SHALL keep the same reference until the omitted set or the loaded parts change. Actuator critical hits SHALL NOT remove sections. Section loss SHALL NOT change combat data, the session, saves, replays, the multiplayer protocol or any digest.

#### Scenario: Arm blown off

- **GIVEN** a visible own biped whose left arm is destroyed
- **WHEN** both battle views draw it
- **THEN** its left upper arm, forearm, hand and every left arm weapon SHALL be absent
- **AND** its left shoulder and left torso SHALL remain

#### Scenario: Side torso destroyed

- **GIVEN** a visible biped whose right torso is destroyed
- **WHEN** it is drawn
- **THEN** the right torso, the right shoulder, the right arm sections and every Right Torso and Right Arm fitting SHALL be absent

#### Scenario: Print or mount with a loss

- **GIVEN** a disclosed stock unit that would draw a gallery print or an approved mount
- **WHEN** one of its legs is destroyed
- **THEN** the board SHALL request no print or mount file for it and SHALL draw the procedural miniature without that leg

#### Scenario: Hidden damage never leaks

- **GIVEN** fog of war is on and an enemy unit has destroyed locations
- **WHEN** the board builds its miniature requests
- **THEN** no request SHALL carry a section loss for that unit and no omitted sections SHALL be computed for it

#### Scenario: Solo opponent

- **GIVEN** a solo operation without fog of war and an opponent with a destroyed arm
- **WHEN** the board builds its miniature requests
- **THEN** the opponent's request SHALL carry no section loss

#### Scenario: Stable parts

- **GIVEN** a unit with a destroyed arm
- **WHEN** the board re-renders without any change to the unit's damage or loaded parts
- **THEN** the parts list in the miniature context SHALL be the same reference as before

#### Scenario: Actuator hits only

- **WHEN** a unit's hand and lower arm actuators are destroyed but no location is
- **THEN** its miniature SHALL draw every section

#### Scenario: Session unchanged

- **WHEN** a location is destroyed during a battle
- **THEN** the serialized session, the saved game and the replay SHALL be byte-identical to the same battle with miniatures disabled
