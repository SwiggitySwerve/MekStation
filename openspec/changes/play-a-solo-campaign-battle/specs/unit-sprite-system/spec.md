## ADDED Requirements

### Requirement: Armor indicators stay with their token

The BattleMech armor overlay SHALL use the sprite scale and place each visible pip, including its stroke, inside the unit's hex. The positions SHALL remain independent of facing and clear the side marker and short designation. The overlay SHALL leave pointer input to the map.

#### Scenario: Adjacent units

- **WHEN** biped or quad units occupy neighboring hexes with damage indicators visible
- **THEN** neighboring pips remain separated at the shared edge
- **AND** changing facing or selecting a unit does not move its indicators into another hex
