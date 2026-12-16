## Context

A player on a desktop display should be able to read which unit is acting, where it faces, how high the next tile is, what a move costs and which target will receive the next shot. The existing map already owns clicks, gestures, movement animation and overlays. It is also used by campaign and replay views. Moving those responsibilities to a second camera would put the screen and the order under the pointer at risk of disagreeing.

## Goals / Non-Goals

Keep orders, the view and visible game state aligned. Support six camera headings, mixed elevations, groups of similar units, keyboard use, touch controls and reduced motion. Provide an inspection view where available and a usable alternative if its graphics context fails.

This work leaves the movement validator, AI choices, battle resolution, replay fold, saved data and campaign economy in their existing owners. The miniatures are original representations of broad shapes. They do not promise an exact scale model of every design.

## Decisions

### Project one three-dimensional scene into the existing play surface

A fixed orthographic camera gives every tile the same scale. We considered a voxel grid, a separate WebGL terrain layer and perspective as the play camera. Small voxel steps broke up silhouettes at the normal zoom. A second layer would need exact synchronization of camera motion, clipping and picking. Perspective makes far units smaller and requires an additional interaction path.

The play view projects lit facets and tile walls into SVG. The existing camera and pointer handlers continue to work even where WebGL is unavailable. Orbit remains an optional inspection view. Both the tile and its visible wall belong to the upper cell. Scenery beyond the playable edge accepts no orders.

The projection rotates the ground before applying the 0.76 depth factor. All elevations use the same signed step. For maximum adjacent elevation difference `d`, the step is `min(12, 22 / max(1, d))`. The 22-unit limit leaves a gap of more than four map units between a hex center and the nearest foreground top on the steepest adjacent step. Other columns sit outside that center. Buildings and decorative tiles do not affect this calculation. Camera fit, tokens, paths, keyboard focus, overlays and the minimap share the mapping. Costs and distances continue to use axial coordinates.

### Keep direction and identity readable

Miniatures use a shared profile, bevelled parts, stable lighting and a team base. A front wedge and an overhead arrow indicate the same heading. Turning the ground changes the projected vector, so the heading includes the tilt. Torso twist leaves the movement heading alone.

Measure labels using the active font and try ordered slots around the actual projected bounds. Keep movement prices clear of tags and omit a leader that crosses a chip. At overview scale, keep direction as names give way. Visible contacts alone contribute live details. A remembered contact can occupy only its known hex, and a contact without a known position contributes no location. Camera fit and decorative clearance respect the same boundary.

### Give the player one place to compose each order

The turn rail reports readiness. The dock keeps available actions close and explains locked ones. A physical attack uses its own panel. The compact map keeps decision information such as hazards and costs, with full detail available on demand.

A waypoint extends the path from its arrival facing. Routing works on the draft that would remain after the previous final turn is replaced. Only an actual click changes the draft. The jumped distance of each leg consumes route allowance. A bent route can cost more allowance than the validator charges from takeoff to landing. The ledger names both amounts when they differ and uses the accepted heat forecast. This keeps the allowance bounded without changing the committed path or replay.

The working target chooses the destination of the next assignment. The first assignment determines the primary target. Preview and assigned rows use the same forecast. Switching targets preserves assignments, including a valid shot that cannot be moved to the new target. The composer submits only on Fire or Hold Fire.

### Read the solo battle from the player's view

The board uses the public stock table for an exact design reference when known mass agrees. The recorded name identifies the pilot or distinguishes copies. A custom unit keeps its recorded identity. Replay uses the same display rule without fetching a current roster or reconstructing a private enemy profile.

The destination list gives the path price. The chosen facing can increase it. The order panel quotes the whole move by running the existing movement validator against the disclosed state. Only the server can accept the order. A hidden blocker can still cause refusal. The turn label describes the point at which the stored battle ended because interactive play can stop at Initiative.

### Keep the way back to a match

The match ID in the report identifies the durable replay. A Quick Game wrapper can have a different ID, so the results link checks its active tactical session against the match. The library save uses the battle identifier from the rules-bearing opening event. A restored result reads its recorded history and never starts a second battle. Display statistics count paired critical-hit events once. Simulation metrics retain their existing event selection.

The Units and Damage tabs share one scan for dealt damage. A recorded source wins. For older hits without one, inference ends as soon as the same-target damage sequence breaks. The matrix identifies inferred credit and keeps an unattributed row for the remainder. The scan preserves recorded amounts, including transfers. It does not rewrite the outcome, stored report, kill credit or event log.

Unit cards compare matching armor and structure locations with the opening values, including rear armor. A valid legacy setup can supply missing starting pools. The card withholds percentages when it cannot reconcile the locations. Exit and destruction take precedence over condition.

## Risks / Trade-offs

- Dense urban maps increase paint and layout work. Large-board measurements and the desktop run are recorded in the [playthrough](../../../docs/audits/2026-12-16-mekstation-playthrough.md). Frame times are advisory and vary with machine load.
- The first readable view can abbreviate names in a crowd. Full identity remains available to inspection and assistive technology for visible units.
- A just-finished match can reach its replay before the server has saved the report. The replay page offers Retry. Closing the originating tab can also remove the Quick Game handoff.
- The solo desk, the live campaign battle and the skirmish dock have different action loops. This change shares the board and preserves the server's campaign activation and disclosure rules.

## References

The study compared [orthographic projection](https://threejs.org/docs/pages/OrthographicCamera.html), [repeated geometry](https://threejs.org/docs/pages/InstancedMesh.html), [voxel meshing](https://0fps.net/2012/06/30/meshing-in-a-minecraft-game/), [WebGL constraints](https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices) and [hex coordinate systems](https://www.redblobgames.com/grids/hexagons/). The arrow, base and labels use shape as well as color, guided by [Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html) and [Non-text Contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html). The movement spec records the pinned Java references for movement costs.
