## ADDED Requirements

### Requirement: Real Artist Mesh Section Segmentation

The miniature system SHALL segment real artist mesh surfaces (`IMiniatureSurface[]`) by `SectionId` without altering intact geometry. When the omitted section list is empty, segmentation SHALL return the input surfaces by exact reference with zero allocations, preserving every approved mount digest.

Each section cut SHALL declare its `SectionId`, its `MechPartGroup` (`Lower` or `Upper`), its cut plane (finite point and non-zero normal pointing toward removed geometry), optional finite world bounds, and its cut mode:

- `REMOVE_SHELLS`: welds vertices by exact float32 position within the cut's pose group, partitions into connected triangle shells, and removes shells whose centroid lies on the removal side of the plane (and inside optional bounds), preventing torso gouging when limb shells overlap torso bounds.
- `CLIP_AND_CAP`: clips triangles within the cut's pose group (and optional bounds) against the plane, linearly interpolating positions and smooth normals across crossing edges, tracing closed boundary contours via the shared pure planar-clip kernel, and emitting flat `MechPartMaterial.Frame` cross-section cap triangles facing the cut normal. Open boundary contours on decimated meshes SHALL be skipped without throwing.

For biped artist meshes without calibrated cuts, a deterministic bounding-box fallback SHALL derive cuts from the `Lower` and `Upper` surface extents. Calibrated per-chassis cuts SHALL take precedence whenever present. The planar-clip kernel (`planeFrame`, `loopArea`, `liveEdges`, `traceLoops`, `capLoops2D`) SHALL be pure, browser-safe, and have one owner in `src/`; offline trim tooling SHALL reuse its plane-frame and edge helpers.

#### Scenario: Intact mesh returns unchanged reference

- **GIVEN** an artist bare body or assembled mount surface list
- **WHEN** `segmentBodySurfaces` runs with an empty omitted list
- **THEN** it SHALL return the exact same surface array reference with zero removed or cap triangles

#### Scenario: Shell removal drops overlapping arm without gouging torso

- **GIVEN** the Panther bare body whose arm shells overlap the torso bounding box along X
- **WHEN** `LEFT_UPPER_ARM` is omitted using a `REMOVE_SHELLS` cut
- **THEN** the left arm shell SHALL be removed and every torso triangle SHALL remain intact

#### Scenario: Planar clip caps fused mesh with Frame material

- **GIVEN** a fused artist torso mesh cut by a `CLIP_AND_CAP` cut for `LEFT_TORSO`
- **WHEN** `segmentBodySurfaces` runs
- **THEN** triangles on the removal side SHALL be removed or clipped to the plane
- **AND** flat `MechPartMaterial.Frame` cap triangles facing the cut normal SHALL close the cross-section

#### Scenario: Hanging arms unaffected by leg cuts

- **GIVEN** an artist body whose hanging arm in `Upper` extends below the waist height
- **WHEN** a `Lower`-scoped leg cut runs for `LEFT_THIGH`
- **THEN** zero `Upper` triangles SHALL be removed or modified

### Requirement: Runtime Custom Weapon Hot-Swap On Artist Bodies

The 122 reviewed weapon module sculptors (`MODULE_STYLES`) and their surface-building helpers SHALL have one browser-safe owner under `src/components/gameplay/miniatureAssets/`, re-exported by `scripts/miniatures/mounts/` with zero floating-point changes so all 84 approved mount digests remain bitwise identical.

A deterministic total mapper SHALL classify any BattleTech equipment mount through the shared `mountStyle` owner and map every exterior weapon to one of the 122 `MODULE_STYLES` (returning `undefined` for internal or non-weapon gear). A pure runtime custom assembler (`assembleCustomMount`) SHALL accept a chassis's real artist bare body surfaces, its hardpoint table, a disclosed loadout, and optional omitted sections:

1. When omitted sections are non-empty, it SHALL segment and cap the bare body surfaces first.
2. It SHALL mount only non-omitted exterior weapons onto non-omitted `PRIMARY` seat hardpoints matching location and facing (falling back to front seats in the same location when no rear seat exists), skipping `ALTERNATE` and `CLEAR_ONLY` seats so co-located seats never double-stack.
3. A seat SHALL hold one weapon, except a reviewed pair which holds both at full size. Every weapon SHALL have the one size of its kind and the weight class of the mech, with a physical connection to the correct pose group, either directly or through a mounting plate or saddle. Recessed seats SHALL keep their muzzles outside the retained housing. A weapon without a point SHALL be left off and named. The rules for sizes, extra and moved points and left-off weapons are in the [gallery hardpoint change](../../../automate-gallery-hardpoints/specs/unit-sprite-system/spec.md).
4. Any unoccupied seat carrying an `emptyCover` specification SHALL receive a flush cover plate so stripped artist bodies leave no open holes when weapons are removed.
5. A retained launcher housing SHALL use its own reviewed opening, forward depth and rest frame. Missile swaps SHALL replace the face with the correct number of bores at the table tube size. A gun or an empty port SHALL use a backing plate that reaches the housing. All hardware SHALL disappear with its seat.

#### Scenario: The same launcher fits different artist housings

- **GIVEN** the Catapult C1 arm pods and the Panther center torso housing
- **WHEN** a custom loadout puts an LRM on either model at board or studio detail
- **THEN** the face SHALL remain flush with the housing, with the rack's full number of bores at the table tube size for the mech's weight class
- **AND** a rack too large for the opening SHALL spread past it instead of shrinking

#### Scenario: A second weapon has no point of its own

- **GIVEN** a body location with one seat, no extra point and no reviewed pair
- **WHEN** the loadout puts two lasers on that location
- **THEN** one laser SHALL be drawn at full size, clear of any printed collar, and the other SHALL be left off and named

#### Scenario: Custom non-stock loadout mounts on real artist bare body

- **GIVEN** a prepared bare body and a custom non-stock loadout with mixed weapon families
- **WHEN** `assembleCustomMount` runs
- **THEN** every exterior weapon with a point SHALL be sculpted and seated at an eligible `PRIMARY` hardpoint, every other one SHALL be named as left off, and there SHALL be zero blocky procedural chassis parts

#### Scenario: Co-located alternate seats never double-stack

- **GIVEN** a chassis hardpoint table with `PRIMARY` and `ALTERNATE` seats sharing one coordinate (such as Panther `right-forearm` and `right-forearm-turned`)
- **WHEN** `assembleCustomMount` mounts two Right Arm weapons
- **THEN** the `ALTERNATE` seat SHALL NOT be selected as a second slot, and the second weapon SHALL take an extra point or a reviewed pair of that location, or be left off and named

#### Scenario: Removing weapons caps stripped required seats

- **GIVEN** a stripped artist body with an `emptyCover` seat (such as Catapult `left-pod` or Wasp `right-elbow`) and an empty loadout
- **WHEN** `assembleCustomMount` runs
- **THEN** zero weapon pieces SHALL be placed and a flush cover plate SHALL close each unoccupied `emptyCover` seat

#### Scenario: Weapon sculptor move preserves 84/84 parity

- **WHEN** `mountParts.test.ts` runs with `MEKSTATION_REQUIRE_MODELS=1` after moving `weapons/*` into `src/`
- **THEN** all 84 approved mount levels SHALL match their pinned `surfaceHashes` and re-encoded GLB digests bitwise

### Requirement: Calibrated Chassis Section Cuts And Custom Seats

Per-body calibrated section cuts, seat roles (`PRIMARY | ALTERNATE | CLEAR_ONLY`), empty-seat covers, and reviewed custom-only seats for locations absent from stock recipes SHALL be authored in `scripts/miniatures/mounts/bodyCuts.json` without modifying `scripts/miniatures/mounts/bodies/*.json` or any recorded approval. The offline generator (`scripts/miniatures/mounts/hardpoints.ts --check`) SHALL validate offline that every approved prepared body (`approvals.length > 0`) declares valid `sectionCuts` and matches `preparedHardpoints.json`. A model-gated Jest test SHALL verify on the real installed bare bodies that every calibrated cut removes at least one triangle, leaves surviving body geometry, and produces cap triangles for `CLIP_AND_CAP` cuts.

#### Scenario: Offline generator check validates cuts without GLBs

- **WHEN** `node --import tsx scripts/miniatures/mounts/hardpoints.ts --check` runs without fetched GLBs
- **THEN** it SHALL verify every approved prepared body's cuts, seat roles, and custom seats against `preparedHardpoints.json` and exit with code 0

#### Scenario: Real-mesh cut verification passes on installed bare bodies

- **WHEN** the model-gated `bodySegmentation.test.ts` runs with `MEKSTATION_REQUIRE_MODELS=1`
- **THEN** every calibrated cut on Panther, Wasp, and Catapult C1 SHALL clip >0 triangles, retain >0 surviving triangles, and emit `Frame` cap triangles on `CLIP_AND_CAP` cuts

### Requirement: Fitted Loss Cuts For Released Prints

Loss cuts fitted offline to a released print SHALL be data written by `scripts/miniatures/fittedLossCuts.ts`: one closed box for each lost section, for all sections of a loss (head, either side torso, either arm, either leg) or none of them, stamped with the board mesh the boxes belong to. A box of a side torso SHALL be its own; the arm that leaves with it SHALL be cut by the arm's boxes. The writer SHALL take only losses that the fit results call new and that `scripts/miniatures/fittedLossCutsRejected.json` does not name, and SHALL refuse a box that cannot remove anything. A rejected loss SHALL keep the default cuts until its line is removed. The writer SHALL NOT give unchanged boxes of the data another mesh stamp. `--check` SHALL fail on an unusable entry, an unreleased print, a rejected loss, another mesh, or data that differs from what the fit folder yields.

#### Scenario: A rejected loss is named with its batch

- **GIVEN** a fit folder whose results call a rejected loss new
- **WHEN** the writer runs on its batch
- **THEN** the data SHALL hold no box for that loss and SHALL hold the other new losses of the print

#### Scenario: The pack is minted again

- **GIVEN** data fitted to a board mesh that the manifest no longer names
- **WHEN** the writer runs again on the same fit
- **THEN** it SHALL refuse and SHALL leave the data as it was

### Requirement: Retirement Of Blocky Procedural BattleMech Fallbacks

The application SHALL NOT fall back to blocky procedural BattleMech builders (`buildSculpture`, `buildMechModel`, or Orbit 3D `BIPED`/`SHOULDER_PODS` box robots) when rendering battle units, Workshop cards, or Customizer previews. The `'fitted'` appearance choice SHALL be removed from preferences, the catalog, and appearance selectors; any legacy stored `'fitted'` choice SHALL be ignored and treated as Automatic.

When no artist model is available for a BattleMech (no gallery body, model files unavailable, or withheld under fog of war):

- Tabletop SVG SHALL render a clean non-miniature tactical base token (`TabletopMechBase`) without invoking `buildMechModel`.
- Orbit 3D SHALL render a clean low-profile team-tinted tactical marker (`TACTICAL_MECH`) without box-robot limbs or torso.
- Customizer 3D preview (`EditedMiniature`) SHALL render the chassis's real artist model (with live custom hot-swap when a prepared bare body is available) or a clean unavailable notice when no artist model exists.

#### Scenario: Legacy fitted preference falls back to Automatic

- **GIVEN** browser storage contains a legacy `'fitted'` choice for a stock design
- **WHEN** miniature preferences load
- **THEN** the `'fitted'` entry SHALL be discarded and the design SHALL follow Automatic

#### Scenario: Missing artist model renders clean tactical token

- **GIVEN** a visible BattleMech whose chassis has no installed artist model
- **WHEN** Tabletop SVG and Orbit 3D render that unit
- **THEN** Tabletop SHALL render `TabletopMechBase` without `buildMechModel`
- **AND** Orbit 3D SHALL render the clean `TACTICAL_MECH` marker without `BIPED` box-robot parts
