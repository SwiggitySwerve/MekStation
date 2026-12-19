## ADDED Requirements

### Requirement: Viewer-authorized battle miniatures

Tabletop and Orbit SHALL allow converted stock miniatures and the project's fitted chassis geometry in addition to generic kits. An exact match to a visible unit SHALL identify only its body. Equipment SHALL require affirmative access to its construction. The renderer SHALL NOT infer a hidden loadout, read an editor draft for a battle or write a model into the command, token or replay data.

#### Scenario: Match a disclosed design

- **WHEN** an eligible unit's exact design and exterior equipment are available to this player
- **THEN** the two views use the same authorized model with the unit's pose and side
- **AND** separately controlled copies keep their own position, heading, interaction and selection

#### Scenario: Prevent disclosure

- **WHEN** a unit is hidden or only its last position is known
- **THEN** neither view requests, measures or displays its detailed body or fittings
- **AND** only an observed position may carry a neutral contact
- **AND** loss of visibility or permission takes effect before a pending result can display

#### Scenario: Limit equipment to the disclosed roster

- **WHEN** a visible unit has no authorized equipment source
- **THEN** the view retains a bare body or fallback kit and never fetches its loadout by guessing from a name or a stock match

#### Scenario: Draw supported exterior hardware on a local fitted unit

- **WHEN** a player can see a nonempty stock weapon roster and every weapon in the session's critical slots agrees with that roster by unique ID and location in both directions
- **THEN** a fitted miniature can also show recorded melee tools, shields, sensor equipment and supported jump jets
- **AND** the extra request data contains only the equipment name, location and slot index
- **AND** a matching stock mount can supply placement or rear facing for an already disclosed item but cannot authorize another item
- **AND** the same equipment is never layered onto a fixed print

#### Scenario: Lose confidence in a stock fitting

- **WHEN** the manifest is absent, contains ambiguous bindings or invalid slots, or no longer agrees with the visible weapon rows
- **THEN** both views withdraw the additional fittings immediately and retain only independently authorized geometry
- **AND** failure to load the optional fitting code keeps the disclosed weapons available
- **AND** an eligible custom unit continues to use its recorded snapshot without a stock equipment lookup

#### Scenario: Preserve interactivity

- **WHEN** geometry loads, fails, or a player changes views
- **THEN** the existing board keeps its hit targets, terrain placement, team and status indicators, heading controls and on-demand rendering
- **AND** Tabletop remains playable without a WebGL context

### Requirement: Same-origin miniature files on authorized boards

Both board views SHALL consume the same board geometry using the visible token's pose. A downloaded miniature SHALL match its pinned digest, level and identity before use. The system SHALL NOT infer combat equipment or damage from the visible geometry.

#### Scenario: Empty combat profiles

- **WHEN** the viewer has an explicitly empty weapons list for a stock design
- **THEN** a fixed miniature is eligible only if the canonical combat adapter also produces an empty list for that design
- **AND** a missing list, invalid locations, a custom snapshot or a hidden contact never authorizes a fixed print

#### Scenario: Use a prepared weapon assembly

- **WHEN** the viewer selected a prepared weapon mount for this stock design, or the device's fitted weapon mount switch selects one
- **THEN** the board may load it only when every disclosed weapon matches the reviewed roster by unique mount ID, name, location and facing, independent of list order
- **AND** a disclosed row without a facing takes its facing from that design's stock record, and a mixed or unknown facing loads no mount
- **AND** a partial or conflicting roster cannot request or reuse the assembled model and the board draws what Automatic draws for the same request

#### Scenario: Fail and recover

- **WHEN** the mesh is unavailable or fails integrity checks
- **THEN** the board remains playable using the disclosed fittings or base kit
- **AND** reconnecting retries only failed requests that remain authorized
- **AND** the failed request ends at once, so a build without model files leaves no request in flight
- **AND** a load that ends with nothing to draw does not redraw the board

#### Scenario: Select around the silhouette

- **WHEN** an opaque miniature has holes, separate limbs or transparent corners
- **THEN** its filled hit path follows the opaque boundary at the displayed density
- **AND** the renderer preserves interaction with raised terrain, labels, selection and facing indicators
