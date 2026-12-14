## ADDED Requirements

### Requirement: Derive the same ranged modifiers for an equal declaration

Player, AI and simulation attack resolution SHALL derive the same range, applicable cover, posture and pilot wound modifiers from the same battlefield inputs. A projection SHALL explain the modifiers actually charged.

#### Scenario: Hull-down BattleMech in partial cover

- **WHEN** a pilot with gunnery 4 and two wounds fires at a hull-down BattleMech at short range in partial cover with no other modifiers
- **THEN** the default attack number is 8, with 2 for wounds and 2 for hull-down
- **AND** the ordinary partial cover modifier is absent
- **AND** removing cover makes the attack number 6

These are the [MekStation defaults](../../../../planning/CAMPAIGN-HOUSE-RULES.md#first-two-settings). MegaMek `48fcb2f64` treats these differently in ComputeAttackerToHitMods.java:423–451, LosEffects.java:1142–1157 and ComputeTerrainMods.java:155,284–291.
