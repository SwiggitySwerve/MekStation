# Reusable weapon connections for battle miniatures

**State on 19 December 2026: 42 prepared mounts installed.** The three-body pilot of 17 December was shelved that day and resumed on 18 December. Every approved Panther and Wasp design is now installed: Panther 19, Wasp 21 and the 2 Catapult pilot designs. Mounts stay opt-in. A device switch, **Show Fitted Weapon Mounts**, is off by default, and an explicit choice for one design always wins. Other Catapult designs, every other body and one Wasp design detail (the WSP-3S TAG, which the mount does not draw) are not done. The [19 December audit](../../docs/audits/2026-12-19-miniatures-ship.md) has the state per body and design. The rules for the rollout are in the OpenSpec change [`roll-out-prepared-weapon-mounts`](../changes/roll-out-prepared-weapon-mounts/design.md). The sections below record how the pilot was made and the draft contract the builder now follows; the builder lives in [`scripts/miniatures/mounts/`](../../scripts/miniatures/mounts/build.ts).

[Roadmap](ACTIVE-CHANGES-ROADMAP.md#configurable-weapon-mounts-for-battle-miniatures) · [In-game comparisons](../../docs/audits/2026-12-17-arm-mount-pilot.md) · [Measured joints and bindings](../../docs/audits/2026-12-17-arm-mount-pilot/connection-records.json) · [Inventory and offline trials](../../docs/audits/2026-12-17-miniature-weapon-quality.md)

@spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md

@spec openspec/changes/render-battle-miniatures/specs/tactical-map-interface/spec.md

@spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md

@spec openspec/changes/roll-out-prepared-weapon-mounts/specs/tactical-map-interface/spec.md

## Orientation rules the owner set

These rules come from the owner's words, recorded with dates in the rollout records and quoted in the [19 December audit](../../docs/audits/2026-12-19-miniatures-ship.md#the-owners-decisions).

- **Flush.** Every weapon sits as flush against the body as it can. A long weapon is turned so that it juts out as little as possible.
- **Small leg weapons stay flush and at their set size,** even where that makes them hard to see at play size.
- **Panther forearm gun on the side of the forearm,** clamped flush, not on top.

## What to reuse

**Standardize the joint. Measure each body.** A stock location such as “Right Arm” says which weapons belong there. Only the sculpt tells us where an assembly can connect, which parts move together and whether a hand remains. Reuse a compatible gallery model first. When a change is worthwhile, replace the smallest separable piece on a copy.

| Working example | What stays | What changes | What one joint can carry |
| --- | --- | --- | --- |
| Panther, right forearm | Arm, wrist and fist | External cradle behind the wrist | PPC, large laser or ER PPC |
| Wasp, right elbow | Upper arm | Replacement forearm with a pivot | One gun, an SRM 4 or a yoke with two independently placed ER medium lasers |
| Catapult C1, left and right pods | Hinges, canopy and housing | Front plate of each pod | One LRM 15 or two separately identified SRM 6 racks per side |

These were the pilot's four measured points on three bodies. The rollout added chest and leg seats on the Wasp and a center and left torso seat on the Panther. The game loads each result as a complete board or studio GLB. It has no live sockets. The existing [procedural Fitted model](../../src/components/gameplay/miniatureWorkshop/loadout/equippedModel.ts) is a separate fallback and inspection tool. Its approximate anchors do not register an artist mesh.

Restrict this work to weapons and their visible supports or covers. Leave CASE, heat sinks, ammunition and internal systems out. Default to a mount on the arm. Preserve an existing hand unless the reference replaces the limb. Use a grip only when the reference actually holds a weapon.

## How the pilot was made

1. Identify one source appearance and a compatible stock body. Pin the source bytes, assembly order, pose, converter and credits. Compare the entire visible layout with the target variant. A matching chassis name alone gives no approval.
2. On a copy, find the original part or connected shell. Confirm its supporting surface and everything that must stay. Remove only the old weapon, forearm or plate. Keep the original body pivot, height and ground reference for every replacement. If a cut would take armor or fingers with it, keep the fixed appearance until an artist prepares a clean joint.
3. Place the new hardware in the parent's neutral pose. Use a cradle, yoke or face plate to bridge the actual joint. Integrate the weapon into the housing, with a recessed optic or bore, a distinct silhouette and a restrained highlight. Avoid a second box around a port that already has a shroud.
4. Fit both detail levels from the same measurements. Check contact with the intended source support and the simplified body. Merge by moving group and material, then [encode](../../scripts/miniatures/encode.ts) and [decode](../../src/components/gameplay/miniatureAssets/decode.ts) the complete models. Keep source identity, assembled surface digests and final file hashes distinct.
5. Review each combination from the front, side and map camera. Import only approved pairs through the [pack tooling](../../scripts/miniatures/README.md#check-the-arm-mount-pilot). The [installed manifest](../../public/miniature-mounts/manifest.json) identifies the exact appearance, source, stock design and adapted roster.

## Draft connection contract

The offline mount builder implements this contract, `connectionVersion = 1`, in [its contract file](../../scripts/miniatures/mounts/contract.ts). The text below is the original draft. Limit it to prepared Mech bodies and one root connection per assembly of parts. A body may have several independent connections. The [historical measurements](../../docs/audits/2026-12-17-arm-mount-pilot/connection-records.json) document the experiment. They do not implement this draft. Keep one authoring definition beside the [conversion recipes](../../scripts/miniatures/recipes.ts). Generate approved assets and the manifest from it. Keep source parsing and fit decisions out of the browser.

| Record | Required information | Rule |
| --- | --- | --- |
| Prepared body | Family, body reference, configuration, tonnage, source appearance and part hashes, assembly transforms, rights, preparation revision, fixed root and pivot, removal selectors, retained supports and prepared output hashes | Scope every seat to this exact preparation. The available groups are `lower` and, on articulated bodies, `upper`. |
| Seat | Stable ID within the body, one parent, semantic location, side and facing, rest frame, mating profile and revision, intended contact patch, permitted overlap and clearance volumes, allowed occupants and empty treatment | The profile describes a physical interface. A matching weapon name or location never establishes fit. Record left and right separately. |
| Module | Revision, mating profile and revision, plug frame, native units, geometry and bounds at both levels, visible cues, source and rights | Both levels share a plug. A module can be a finished weapon or a carrier, such as a cradle, with its own hardware and named child seats. |
| Assembly | Exact body and module revisions, seat paths, child placements, stock mount IDs per weapon or group, retained weapons and explicit covers | One occupant per seat. Resolve all children together. Reject cycles, partial fits, duplicate ID use and undeclared empty ports. A cover consumes its seat and no weapon ID. |
| Approval | Exact family and stock ID, reviewed assembly revision, full adapted roster signature, source and derivative credits, board and studio digests, preview and review evidence | Each body's recipe under [`scripts/miniatures/mounts/`](../../scripts/miniatures/mounts/contract.ts) owns its approval list and pinned source and roster hashes. The pilot's importer, `importMountTrials.ts`, is gone. A changed source, preparation, parent, fit, roster, module, rights record or unknown version requires review before reuse. |

**Matching a plug to a seat.** A mating profile defines the shape, units, contact surfaces and fit tolerances of a joint. Reference the same profile ID and revision from both sides. Check the seat's allowed occupants, then test contact and clearance on this body. Reject an unknown profile or revision. Do not resize a mismatched part to make it fit.

The seat origin locates the module's plug. Its contact patch can be elsewhere. On the Panther the origin lies on the weapon axis, outboard of the arm. The cradle extends inward to meet the forearm. Author that geometry in seat coordinates. The seat owns the fit scale, shared by every allowed occupant. Keep each module in its native proportions.

**Connection math.** Use the game's right-handed rest frame, +X to the model's right, +Y forward and +Z up. Store a finite `origin` in parent units, perpendicular unit `forward` and `up` vectors, and a finite positive `scale` in parent units per local unit. The plug points in the direction the fitted weapon projects. Use column vectors and apply transforms from right to left.

```text
R = [forward × up, forward, up]                  columns, determinant +1
point_in_parent = origin + scale × R × point_in_plug
module_to_parent = seat × inverse(plug)
child_to_body = parent_to_body × module_to_parent × child_to_module
```

Here `plug` maps plug coordinates into module coordinates. Its inverse is the identity for an origin-centered +Y, +Z module. The pilot's groups share the body's rest coordinates, so `parent_to_body` is initially the identity. Compose each edge once. Rotate unit normals without translation. Reject invalid axes, reflections and nonuniform stretching. Bake in the neutral pose. The [viewer](../../src/components/gameplay/tabletop/mechMeshGround.ts) applies the upper group's twist once about the vertical axis through the model origin. The encoder alone converts `(x, y, z)` to glTF `(x, z, −y)`. Decode both outputs to check normal lengths and the supported coordinate range of ±100 before board scaling.

**Occupancy examples**

- **One to one.** The Panther cradle uses a single weapon ID. Its contact surface is on the forearm. The hand is a clearance region.
- **One seat to several weapons.** On WSP-3S the elbow carries a yoke. Its two children use local offsets `[0, 0.65, -1.08]` and `[0, 0.65, 1.08]` and scale `0.74` relative to the elbow. Rotate and scale each offset by the elbow frame, then add its origin. Apply the child factor to the weapon, never to its offset. The lower seat resolves to approximately `[13.6326, 3.4533, 27.5200]` at scale `1.2056`.
- **Several weapons in one face.** Butterbee has two SRM 6 IDs in each divided 4 × 3 plate. The C1 has one LRM 15 ID in each 5 × 3 plate. Count logical racks separately from openings. Never infer mount identity from row order, critical slots or a repeated label.

**Identity limits.** Account for each replaced mount ID exactly once, separately from retained weapons. If equipment, location and arc are identical, approve the group as an unordered set of distinct IDs. The Wasp study sorted IDs to place the two lasers reproducibly. The Butterbee plate assigns no ID to a particular half. Neither establishes which barrel fired or took damage. Different weapons require an explicit ID-to-seat mapping or the combination stays unsupported.

Both asymmetric pilot joints are right arms. The Catapult faces are symmetric. A left cradle needs separately authored geometry with correct triangle winding and its own clearance review. No left forearm fit is proven.

## Beyond version 1

The common part is the geometric fit. The [current battle requests](../../src/components/gameplay/battleMiniatures/requests.ts) select Mechs and the roster uses Mech locations. All four pilot seats follow `upper`. Treat the following as later experiments, outside the first recipe.

| Body or region | Physical choice | Evidence and limit |
| --- | --- | --- |
| Recessed torso or rear port | Insert or blank in an existing sleeve, oriented with the port | Catapult K2 forward inserts and covers worked offline. A rear port needs its own frame, verified firing arc and clearance tests. |
| Whole weapon limb | Replace the limb at the shoulder and preserve the bearing | Blackjack Omni supported 16 left/right pairings offline. They prove physical fit on one kit only. |
| Armless or four-legged body | Keep a fixed hull or use a documented shoulder bearing | Proposed. Verify leg sweep, stance and footprint. Never invent an arm location. |
| Vehicle turret or aircraft wing | Use a turret-local frame for a rotating gun, a wing-local frame for a fixed pylon | Proposed. Verify traverse or wing clearance. Unsupported motion or identity keeps the existing representation until that family's loader and renderer support it. |
| One part across several seats | Use a primary frame and reserve the remaining contact points | Proposed. Check all contacts on the same moving parent. Reject independent parents that can move apart. |

Before adding a family, identify the authority for its stock identity, locations, facing and viewer disclosure. Document the supported motion parents and their rest transforms, then prove the renderer can reproduce their motion. A shared geometric profile cannot supply any of those facts.

## Selection and failure behavior

Preserve the [Workshop rules](../../src/components/gameplay/miniatureWorkshop/RULES.md). A local preference may select a reviewed appearance for its exact stock design. Automatic stays on the original gallery unless this device turns on **Show Fitted Weapon Mounts**; then Automatic uses an approved mount where one exists. An explicit choice always wins. The preference never changes combat, inventory, damage, saves or replay.

In battle, first authorize the viewer's request. Only then resolve the body, preference and [disclosed weapon signature](../../src/components/gameplay/battleMiniatures/mountTrialRoster.ts). Match the entire adapted roster, including unchanged weapons. Keep unique mount IDs, names, normalized locations, arcs and multiplicity. Row order is irrelevant. A row without an arc takes it from the design's stock record; a mixed or unknown facing loads no mount. Never infer a rear mount from geometry.

Physical fit grants no access to a loadout. The offline C1 rules listed C1b as a candidate, yet it has no approved appearance. For a selected mount with an incomplete or conflicting roster, the [battle loader](../../src/components/gameplay/battleMiniatures/loadBattleParts.ts) skips even a cached mount and draws what Automatic draws for the same request. The pilot drew a procedural body here instead; the rollout changed that. [Tests](../../src/components/gameplay/battleMiniatures/__tests__/mountTrials.test.ts) cover it.

An asset that fails to load also falls back. A request that loses visibility must drop the richer representation. Hidden contacts, last-known positions and custom designs gain no additional information.

## What comes next

Steps 1 and 2 of the original plan are done: the builder builds the installed pack from in-repo recipes and source prints pinned by hash (the prints stay outside the repository), and the method now covers arm, torso and leg seats on two bodies. The open work is listed in the [19 December audit](../../docs/audits/2026-12-19-miniatures-ship.md#what-is-not-done) and in the tasks of [`roll-out-prepared-weapon-mounts`](../changes/roll-out-prepared-weapon-mounts/tasks.md). Each new body still follows steps 3 to 5.

1. **Recover the inputs.** Done for the three pilot bodies. The original route is the [pilot handoff](../../docs/audits/2026-12-17-arm-mount-pilot.md#reproducing-the-joints).
2. **Try one bounded change.** Done. The [single-region candidates](../../docs/audits/2026-12-17-miniature-weapon-quality.md) remain a source for later bodies.
3. **Check fit and disclosure.** At both detail levels verify real support contact, no overlap outside declared joints, no buried or duplicate barrels, distinct children and intact retained geometry. Exercise headings, both twists, prone, wrecked and any new parent motion. Reject incorrect sources, lost mount IDs, wrong arcs and stale cached trials. Record a failing case before a fix and prove an intentionally broken fit or disclosure check fails.
4. **Judge in game.** Compare against Automatic at normal and close zoom in Workshop, Tabletop and Orbit, on both teams. Check facing, base fit, readability, session stability and restoring Automatic. Measure load and camera responsiveness on target devices. The prone rest now lays every model on its body rather than on a weapon tip. No installed mount has yet been viewed in the running game. Keep the unit record authoritative where similar variants read alike.
5. **Decide whether to continue.** If prepared appearances cover the useful differences, stop there. Only consider live assembly after demonstrating a player benefit that warrants editing, validation, caching and revocation. Schedule a separate OpenSpec change for runtime behavior.
