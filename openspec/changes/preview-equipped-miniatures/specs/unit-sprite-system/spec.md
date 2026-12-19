## ADDED Requirements

### Requirement: Equipped workshop miniatures

The workshop SHALL render the selected stock design from its exact catalog identity, using shared game equipment families and body locations. Detail choices SHALL change model geometry at the original, half and quarter unit steps while retaining the scale of the body. Live map pieces SHALL remain unchanged.

#### Scenario: Select a different stock design

- **WHEN** the player selects another variant or searches for its model designation
- **THEN** the selected model shows that variant's actual equipment at its recorded locations
- **AND** a pending or failed load never presents a stale variant as the selection

#### Scenario: Compare and inspect

- **WHEN** the player rotates an equipped miniature or changes its detail
- **THEN** the workshop and map-size sample use the same equipped design
- **AND** an explicit rear mount faces the rear
- **AND** internally installed equipment is distinguished from exterior equipment and can be inspected
- **AND** an empty loadout produces a bare frame with no fixed stock projections

#### Scenario: Inspect hardware preserved only in the stock critical slots

- **WHEN** a loaded stock record retains standard or improved jump jets only in its source cells
- **THEN** the Workshop draws the supported jets at the recorded locations, grouping contiguous improved cells into complete pairs
- **AND** it skips ambiguous, overlapping and unsupported placements without inventing a position from movement points
- **AND** recorded PPC capacitors and laser insulators appear only during internal inspection and never add another barrel
- **AND** inspection leaves the loaded unit, editor equipment and combat data unchanged

#### Scenario: Distinguish exterior equipment in the fitted view

- **WHEN** a stock fitting is a hatchet, blade, claw, saw, drill, mace, searchlight, TAG or Light TAG
- **THEN** its shape distinguishes the subtype at each detail level
- **AND** the Arrow IV has a recessed launch bay and a torpedo rack has a distinct housing from a long-range missile rack of the same rating
- **AND** the C3 Remote Sensor Launcher uses an exterior missile fitting while C3 computers and ammunition remain internal
- **AND** a launcher can represent several tubes with a single tile at small sizes
- **AND** equipment artwork never determines the design's combat statistics

#### Scenario: Browse and equip a hand-built study

- **WHEN** a player chooses Voxel studies in the workshop
- **THEN** each registered hand-built body is available through the same picker and stock variant controls
- **AND** choosing a study loads the selected design's own equipment and facing, including rear mounts recovered from slot cells
- **AND** each stock variant at 1×, 2× and 4× has connected exterior fittings that do not intersect other solids or obscure the cockpit glass from the front
- **AND** switching detail levels preserves the mounting points
- **AND** changing the loadout removes obsolete fittings and any support specific to those fittings
