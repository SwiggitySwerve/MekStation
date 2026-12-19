## MODIFIED Requirements

### Requirement: Tabletop Miniature Models

The unit sprite system SHALL support reviewed local 3D miniatures and fitted exteriors inside the existing SVG token group. A visible unit with an authorized, exact body match SHALL use the selected appearance when available. A missing, ambiguous, unavailable or conflicting identity SHALL retain the procedural kit. All paths SHALL preserve the shared sprite profile, side, scale, posture, movement and heading cues. The renderer SHALL NOT load executable content or meshes from external URLs.

#### Scenario: Resolve the same silhouette family

- **WHEN** the flat view and tabletop display a visible unit
- **THEN** both retain the shared profile for the known weight, archetype and family
- **AND** unresolved sibling scouts retain their distinct fallback kits, including fins for Wasp and pods for Stinger

#### Scenario: Turn or move a fitted unit

- **WHEN** a unit with facing f is viewed at camera step n
- **THEN** its legs rotate by f + n and an articulated standing torso can twist independently
- **AND** while moving it retains the interpolated facing and lifted position
- **AND** the shared ground projection keeps the silhouette inside the bounds reserved for the model

#### Scenario: Twist a converted miniature

- **WHEN** a standing unit with a converted model twists its torso
- **THEN** an articulated model turns the upper group about its bearing while its feet follow the base
- **AND** a quadruped with a single rigid frame keeps the entire body aligned with its base in both battle views
- **AND** the model's articulation never changes the unit's combat facing or firing arcs

#### Scenario: Show a prone or destroyed unit

- **WHEN** a visible unit falls or is destroyed
- **THEN** the model uses its grounded prone pose or subdued wreck pose respectively
- **AND** a wreck loses its facing wedge

## ADDED Requirements

### Requirement: Dimensional fitted exteriors

The renderer SHALL distinguish illuminated and shadowed faces, contact and overhang shadows, armor, recessed mechanisms and cockpit glass while retaining team identity. It SHALL support CPU rendering without WebGL on Tabletop. The earlier workshop-only milestone is extended to live boards by this change.

#### Scenario: Inspect from several angles

- **WHEN** a player turns a model in the workshop or changes the battle heading
- **THEN** silhouette, visible hardware, shading and occlusion follow the projected geometry, including the roof and back
- **AND** the model remains readable at play size and falls back to vector art when raster presentation is unavailable

#### Scenario: Remove or change a fitting

- **WHEN** the player moves, reorients, replaces or removes a mount in the editor
- **THEN** only the current design supplies its mounted and highlighted parts
- **AND** the 1×, 2× and 4× study exteriors retain their mounting points, joined solids, clear glass and nonintersecting fits

### Requirement: Stock miniature selection and provenance

The workshop and stock pickers SHALL share one catalog of converted appearances, mapped by exact stock design and body. Every appearance SHALL identify its original files, author, source and terms. The workshop SHALL offer the board and studio GLBs for download and explain that the sculpture has fixed equipment.

#### Scenario: Browse a converted design

- **WHEN** the player filters for 3D models and pages through the results
- **THEN** all eligible designs remain reachable even when the first page is full
- **AND** selecting one loads its original combat record and exposes only appearances of that body

#### Scenario: Change appearance

- **WHEN** this viewer changes the appearance for one design
- **THEN** the workshop and eligible battle views honor the choice locally
- **AND** the change does not modify any design, combat record, wire message, event or replay
- **AND** while the device's fitted weapon mount switch is off, the automatic option prefers an exact maker model code and otherwise uses the assigned body default

#### Scenario: Inspect equipment

- **WHEN** the player chooses fitted equipment, examines a mount or shows internals
- **THEN** the viewer uses the actual fitted parts and does not overlay equipment on a fixed print

#### Scenario: Compare a prepared weapon mount with the original

- **WHEN** the player opens Weapon mounts in the Workshop
- **THEN** the catalog lists every installed prepared mount without changing any preference
- **AND** choosing a card previews that mount only, and a separate Use in Battle control applies its preassembled appearance to the exact stock design on this device
- **AND** Compare original shows the source sculpt and the mount at the same studio angle with the original author's terms
- **AND** Automatic removes the stored choice for that design and no mount is treated as an artist's model code
