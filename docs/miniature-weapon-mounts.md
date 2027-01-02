# Reusable weapon connections for battle miniatures

**State on 19 December 2026: 42 prepared mounts installed.** The three-body pilot of 17 December was shelved that day and resumed on 18 December. Every approved Panther and Wasp design is now installed: Panther 19, Wasp 21 and the 2 Catapult pilot designs. Mounts stay opt-in. A device switch, **Show Fitted Weapon Mounts**, is off by default, and an explicit choice for one design always wins. Other Catapult designs, every other body and one Wasp design detail (the WSP-3S TAG, which the mount does not draw) are not done. The [19 December audit](audits/2026-12-19-miniatures-ship.md) has the state per body and design. The reasoning behind the rollout can be read with `git show c5a774968:openspec/changes/roll-out-prepared-weapon-mounts/design.md`. The sections below record how the pilot was made and the draft contract the builder now follows; the builder lives in [`scripts/miniatures/mounts/`](../scripts/miniatures/mounts/build.ts).

[Open work](OPEN-WORK.md#miniatures) · [In-game comparisons](audits/2026-12-17-arm-mount-pilot.md) · [Measured joints and bindings](audits/2026-12-17-arm-mount-pilot/connection-records.json) · [Inventory and offline trials](audits/2026-12-17-miniature-weapon-quality.md)

## Orientation rules the owner set

These rules come from the owner's words, recorded with dates in the rollout records and quoted in the [19 December audit](audits/2026-12-19-miniatures-ship.md#the-owners-decisions).

- **Flush.** Every weapon sits as flush against the body as it can. A long weapon is turned so that it juts out as little as possible.
- **Small leg weapons stay flush and at their set size,** even where that makes them hard to see at play size.
- **Panther forearm gun on the side of the forearm,** clamped flush, not on top.

## Underside Seats

An explicit `bottom` seat can reuse a weapon's flat bottom pad below the arm. The housing turns 180 degrees around its firing axis. The scale and pivot stay fixed. A flat support keeps the original aim. On a slope the barrel follows the projection of its aim onto the support plane. Choose a housing that works in this orientation and verify the fit on the individual body. For rear-facing side seats, left and right name the body sides. The weapon turns to face backward, exchanging its local left and right.

## Reserve points and mortar pitch

The fitter first tries the usual points. A complete fit keeps its positions, housings and choices. If a weapon is missing, the fitter tries free points marked `reserve: true` before refitting guns in the same location and facing. A retry must show more weapons and keep every weapon already visible. On the Bounty Hunter’s 3044 Marauder, the stock head laser stays on `head-x1`. An SRM 4 replacement can use only the Shearwing housing on `head-x2`.

Mortars need a front or top point. The point generator checks the tube’s pitch after fitting the housing to the armor. The muzzle must aim level or upward. Both Whitworth arm points tip the mortar tubes downward, so neither accepts the box or plate housing. The right torso accepts both.

## What to reuse

**Standardize the joint. Measure each body.** A stock location such as “Right Arm” says which weapons belong there. Only the sculpt tells us where an assembly can connect, which parts move together and whether a hand remains. Reuse a compatible gallery model first. When a change is worthwhile, replace the smallest separable piece on a copy.

| Working example                  | What stays                 | What changes                     | What one joint can carry                                                   |
| -------------------------------- | -------------------------- | -------------------------------- | -------------------------------------------------------------------------- |
| Panther, right forearm           | Arm, wrist and fist        | External cradle behind the wrist | PPC, large laser or ER PPC                                                 |
| Wasp, right elbow                | Upper arm                  | Replacement forearm with a pivot | One gun, an SRM 4 or a yoke with two independently placed ER medium lasers |
| Catapult C1, left and right pods | Hinges, canopy and housing | Front plate of each pod          | One LRM 15 or two separately identified SRM 6 racks per side               |

These were the pilot's four measured points on three bodies. The rollout added chest and leg seats on the Wasp and a center and left torso seat on the Panther. The game loads each result as a complete board or studio GLB. It has no live sockets. The existing [procedural Fitted model](../src/components/gameplay/miniatureWorkshop/loadout/equippedModel.ts) is a separate fallback and inspection tool. Its approximate anchors do not register an artist mesh.

Restrict this work to weapons and their visible supports or covers. Leave CASE, heat sinks, ammunition and internal systems out. Default to a mount on the arm. Preserve an existing hand unless the reference replaces the limb. Use a grip only when the reference actually holds a weapon.

## How the pilot was made

1. Identify one source appearance and a compatible stock body. Pin the source bytes, assembly order, pose, converter and credits. Compare the entire visible layout with the target variant. A matching chassis name alone gives no approval.
2. On a copy, find the original part or connected shell. Confirm its supporting surface and everything that must stay. Remove only the old weapon, forearm or plate. Keep the original body pivot, height and ground reference for every replacement. If a cut would take armor or fingers with it, keep the fixed appearance until an artist prepares a clean joint.
3. Place the new hardware in the parent's neutral pose. Use a cradle, yoke or face plate to bridge the actual joint. Integrate the weapon into the housing, with a recessed optic or bore, a distinct silhouette and a restrained highlight. Avoid a second box around a port that already has a shroud.
4. Fit both detail levels from the same measurements. Check contact with the intended source support and the simplified body. Merge by moving group and material, then [encode](../scripts/miniatures/encode.ts) and [decode](../src/components/gameplay/miniatureAssets/decode.ts) the complete models. Keep source identity, assembled surface digests and final file hashes distinct.
5. Review each combination from the front, side and map camera. Import only approved pairs through the [pack tooling](../scripts/miniatures/README.md#check-the-arm-mount-pilot). The [installed manifest](../public/miniature-mounts/manifest.json) identifies the exact appearance, source, stock design and adapted roster.

## Draft connection contract

The offline mount builder implements this contract, `connectionVersion = 1`, in [its contract file](../scripts/miniatures/mounts/contract.ts). The text below is the original draft. Limit it to prepared Mech bodies and one root connection per assembly of parts. A body may have several independent connections. The [historical measurements](audits/2026-12-17-arm-mount-pilot/connection-records.json) document the experiment. They do not implement this draft. Keep one authoring definition beside the [conversion recipes](../scripts/miniatures/recipes.ts). Generate approved assets and the manifest from it. Keep source parsing and fit decisions out of the browser.

| Record        | Required information                                                                                                                                                                                                        | Rule                                                                                                                                                                                                                                                                                                                                            |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prepared body | Family, body reference, configuration, tonnage, source appearance and part hashes, assembly transforms, rights, preparation revision, fixed root and pivot, removal selectors, retained supports and prepared output hashes | Scope every seat to this exact preparation. The available groups are `lower` and, on articulated bodies, `upper`.                                                                                                                                                                                                                               |
| Seat          | Stable ID within the body, one parent, semantic location, side and facing, rest frame, mating profile and revision, intended contact patch, permitted overlap and clearance volumes, allowed occupants and empty treatment  | The profile describes a physical interface. A matching weapon name or location never establishes fit. Record left and right separately.                                                                                                                                                                                                         |
| Module        | Revision, mating profile and revision, plug frame, native units, geometry and bounds at both levels, visible cues, source and rights                                                                                        | Both levels share a plug. A module can be a finished weapon or a carrier, such as a cradle, with its own hardware and named child seats.                                                                                                                                                                                                        |
| Assembly      | Exact body and module revisions, seat paths, child placements, stock mount IDs per weapon or group, retained weapons and explicit covers                                                                                    | One occupant per seat. Resolve all children together. Reject cycles, partial fits, duplicate ID use and undeclared empty ports. A cover consumes its seat and no weapon ID.                                                                                                                                                                     |
| Approval      | Exact family and stock ID, reviewed assembly revision, full adapted roster signature, source and derivative credits, board and studio digests, preview and review evidence                                                  | Each body's recipe under [`scripts/miniatures/mounts/`](../scripts/miniatures/mounts/contract.ts) owns its approval list and pinned source and roster hashes. The pilot's importer, `importMountTrials.ts`, is gone. A changed source, preparation, parent, fit, roster, module, rights record or unknown version requires review before reuse. |

**Matching a plug to a seat.** A mating profile defines the shape, units, contact surfaces and fit tolerances of a joint. Reference the same profile ID and revision from both sides. Check the seat's allowed occupants, then test contact and clearance on this body. Reject an unknown profile or revision. Do not resize a mismatched part to make it fit.

The seat origin locates the module's plug. Its contact patch can be elsewhere. On the Panther the origin lies on the weapon axis, outboard of the arm. The cradle extends inward to meet the forearm. Author that geometry in seat coordinates. The seat owns the fit scale, shared by every allowed occupant. Keep each module in its native proportions.

**Connection math.** Use the game's right-handed rest frame, +X to the model's right, +Y forward and +Z up. Store a finite `origin` in parent units, perpendicular unit `forward` and `up` vectors, and a finite positive `scale` in parent units per local unit. The plug points in the direction the fitted weapon projects. Use column vectors and apply transforms from right to left.

```text
R = [forward × up, forward, up]                  columns, determinant +1
point_in_parent = origin + scale × R × point_in_plug
module_to_parent = seat × inverse(plug)
child_to_body = parent_to_body × module_to_parent × child_to_module
```

Here `plug` maps plug coordinates into module coordinates. Its inverse is the identity for an origin-centered +Y, +Z module. The pilot's groups share the body's rest coordinates, so `parent_to_body` is initially the identity. Compose each edge once. Rotate unit normals without translation. Reject invalid axes, reflections and nonuniform stretching. Bake in the neutral pose. The [viewer](../src/components/gameplay/tabletop/mechMeshGround.ts) applies the upper group's twist once about the vertical axis through the model origin. The encoder alone converts `(x, y, z)` to glTF `(x, z, −y)`. Decode both outputs to check normal lengths and the supported coordinate range of ±100 before board scaling.

**Occupancy examples**

- **One to one.** The Panther cradle uses a single weapon ID. Its contact surface is on the forearm. The hand is a clearance region.
- **One seat to several weapons.** On WSP-3S the elbow carries a yoke. Its two children use local offsets `[0, 0.65, -1.08]` and `[0, 0.65, 1.08]` and scale `0.74` relative to the elbow. Rotate and scale each offset by the elbow frame, then add its origin. Apply the child factor to the weapon, never to its offset. The lower seat resolves to approximately `[13.6326, 3.4533, 27.5200]` at scale `1.2056`.
- **Several weapons in one face.** Butterbee has two SRM 6 IDs in each divided 4 × 3 plate. The C1 has one LRM 15 ID in each 5 × 3 plate. Count logical racks separately from openings. Never infer mount identity from row order, critical slots or a repeated label.

**Identity limits.** Account for each replaced mount ID exactly once, separately from retained weapons. If equipment, location and arc are identical, approve the group as an unordered set of distinct IDs. The Wasp study sorted IDs to place the two lasers reproducibly. The Butterbee plate assigns no ID to a particular half. Neither establishes which barrel fired or took damage. Different weapons require an explicit ID-to-seat mapping or the combination stays unsupported.

Both asymmetric pilot joints are right arms. The Catapult faces are symmetric. A left cradle needs separately authored geometry with correct triangle winding and its own clearance review. No left forearm fit is proven.

## Beyond version 1

The common part is the geometric fit. The [current battle requests](../src/components/gameplay/battleMiniatures/requests.ts) select Mechs and the roster uses Mech locations. All four pilot seats follow `upper`. Treat the following as later experiments, outside the first recipe.

| Body or region                  | Physical choice                                                                   | Evidence and limit                                                                                                                                                |
| ------------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Recessed torso or rear port     | Insert or blank in an existing sleeve, oriented with the port                     | Catapult K2 forward inserts and covers worked offline. A rear port needs its own frame, verified firing arc and clearance tests.                                  |
| Whole weapon limb               | Replace the limb at the shoulder and preserve the bearing                         | Blackjack Omni supported 16 left/right pairings offline. They prove physical fit on one kit only.                                                                 |
| Armless or four-legged body     | Keep a fixed hull or use a documented shoulder bearing                            | Proposed. Verify leg sweep, stance and footprint. Never invent an arm location.                                                                                   |
| Vehicle turret or aircraft wing | Use a turret-local frame for a rotating gun, a wing-local frame for a fixed pylon | Proposed. Verify traverse or wing clearance. Unsupported motion or identity keeps the existing representation until that family's loader and renderer support it. |
| One part across several seats   | Use a primary frame and reserve the remaining contact points                      | Proposed. Check all contacts on the same moving parent. Reject independent parents that can move apart.                                                           |

Before adding a family, identify the authority for its stock identity, locations, facing and viewer disclosure. Document the supported motion parents and their rest transforms, then prove the renderer can reproduce their motion. A shared geometric profile cannot supply any of those facts.

## Selection and failure behavior

Preserve the [Workshop rules](../src/components/gameplay/miniatureWorkshop/RULES.md). A local preference may select a reviewed appearance for its exact stock design. Automatic stays on the original gallery unless this device turns on **Show Fitted Weapon Mounts**; then Automatic uses an approved mount where one exists. An explicit choice always wins. The preference never changes combat, inventory, damage, saves or replay.

In battle, first authorize the viewer's request. Only then resolve the body, preference and [disclosed weapon signature](../src/components/gameplay/battleMiniatures/mountTrialRoster.ts). Match the entire adapted roster, including unchanged weapons. Keep unique mount IDs, names, normalized locations, arcs and multiplicity. Row order is irrelevant. A row without an arc takes it from the design's stock record; a mixed or unknown facing loads no mount. Never infer a rear mount from geometry.

Physical fit grants no access to a loadout. The offline C1 rules listed C1b as a candidate, yet it has no approved appearance. For a selected mount with an incomplete or conflicting roster, the [battle loader](../src/components/gameplay/battleMiniatures/loadBattleParts.ts) skips even a cached mount and draws what Automatic draws for the same request. The pilot drew a procedural body here instead; the rollout changed that. [Tests](../src/components/gameplay/battleMiniatures/__tests__/mountTrials.test.ts) cover it.

An asset that fails to load also falls back. A request that loses visibility must drop the richer representation. Hidden contacts, last-known positions and custom designs gain no additional information.

## What comes next

Steps 1 and 2 of the original plan are done: the builder builds the installed pack from in-repo recipes and source prints pinned by hash (the prints stay outside the repository), and the method now covers arm, torso and leg seats on two bodies. The open work is listed in the [19 December audit](audits/2026-12-19-miniatures-ship.md#what-is-not-done) and under [Open tasks](#open-tasks). Each new body still follows steps 3 to 5.

1. **Recover the inputs.** Done for the three pilot bodies. The original route is the [pilot handoff](audits/2026-12-17-arm-mount-pilot.md#reproducing-the-joints).
2. **Try one bounded change.** Done. The [single-region candidates](audits/2026-12-17-miniature-weapon-quality.md) remain a source for later bodies.
3. **Check fit and disclosure.** At both detail levels verify real support contact, no overlap outside declared joints, no buried or duplicate barrels, distinct children and intact retained geometry. Exercise headings, both twists, prone, wrecked and any new parent motion. Reject incorrect sources, lost mount IDs, wrong arcs and stale cached trials. Record a failing case before a fix and prove an intentionally broken fit or disclosure check fails.
4. **Judge in game.** Compare against Automatic at normal and close zoom in Workshop, Tabletop and Orbit, on both teams. Check facing, base fit, readability, session stability and restoring Automatic. Measure load and camera responsiveness on target devices. The prone rest now lays every model on its body rather than on a weapon tip. No installed mount has yet been viewed in the running game. Keep the unit record authoritative where similar variants read alike.
5. **Decide whether to continue.** If prepared appearances cover the useful differences, stop there. Only consider live assembly after demonstrating a player benefit that warrants editing, validation, caching and revocation. Plan runtime behavior as separate work.

## Open tasks

Taken over on 23 December 2026 with their old numbers. Steps that only merged or archived the plans are left out.

### Fitted weapons on every body

- **1.2** Require every depicted non-weapon item in the request's fittings. Evidence: red then green tests for WSP-3S with TAG present, absent and with fittings undefined, plus a combat adapter assertion that WSP-3S still yields two ER medium laser rows. Done in part: the gate (`depictedFittingsShown` in `mountTrialRoster.ts`), `mountTrials.test.ts` "loads a mount that depicts TAG only when the viewer was shown the TAG", and the builder check in `scripts/miniatures/__tests__/mountDepicted.test.ts`. Missing: the combat adapter assertion. The installed WSP-3S mount does not draw its TAG yet (needs a TAG part).
- **1.6** Show that the solo board and Quick Game compute the same signature for the same design. Evidence: a test that builds rows through both boards' weapon builders for a rear-armed design and compares the signatures. Not done: no such test in the branch.
- **2.1** Decode a group by its node name so an upper-only additions file decodes. Evidence: red then green decoder tests, and the pack verifier still reading every installed GLB.
- **2.2** Add a pure join that rejects cockpit glass, unknown motion groups and a stale body revision, and gives every part the mount's identity. Evidence: a new `miniatureAssets/__tests__/compose.test.ts`, red before and green after.
- **2.3** Load and verify the body and additions separately, cache the joined result and fetch a shared body once. Evidence: loader tests counting requests for two designs on one body and showing that an abort or digest failure draws nothing from the additions file.
- **3.1** Read manifest version 2 and drop invalid entries with a logged reason instead of throwing. Evidence: a new `miniatureAssets/__tests__/catalog.test.ts` covering a missing base, a source mismatch, a non-biped body, an unknown version, missing credits and a duplicate design, and asserting the installed pack drops nothing. Done in part: `catalog.test.ts` drops a missing base, a source mismatch, an unknown manifest version, a duplicate design and malformed entries with a warning, and asserts the installed pack drops nothing. Missing: manifest version 2 (the installed manifest is version 1), and a non-biped body and missing credits as catalog drop reasons. A non-biped request is refused at the board instead (task 1.4).
- **4.1** Add the switch to the Workshop and to Quick Game model browsing, and name the mount in the Automatic option. Evidence: green `selection.test.tsx` cases and a screenshot of each control. Done in part: the switch is in the Workshop (`miniatureAssets/MountSwitch.tsx`, used by `src/pages-modules/gameplay/MiniatureWorkshopPage.tsx`) and the Automatic option names the mount (`selection.test.tsx`, "the Automatic appearance with weapon mounts"). Missing: the switch in Quick Game model browsing, and the screenshots.
- **5.1** Extend the pack verifier to N mounts: digests, joining, the version 2 signature from the stock record, depicted fittings present, one mount per design, body configuration, cockpit glass only in the body, the overhang limit and the ten board poses on the joined parts, and an aggregate digest. Evidence: a verifier log that prints body, mount, file and pose counts, and a deliberately broken entry that makes it fail. Done in part: `checkMounts` in `scripts/miniatures/verify.ts` checks every installed mount (digests, signature through `mounts/checks.ts`, depicted items, one mount per design, visor, overhang, board poses) and prints mount, body, file and pose counts. Missing: a test with a deliberately broken entry, and the joining and aggregate-digest checks that belong to split delivery.
- **5.2** Add `public/miniature-mounts/**` to the Playwright flow map, with duration weights for any new spec. Evidence: the flow map diff and a passing flow map check. Partly done: the `battle-miniatures` flow in `config/playwright/shared-flows.json` now lists `public/miniature-mounts/**`, `config/miniature-packs.json` and the two spec helpers, and `node --test scripts/playwright/*.test.mjs` passes. Still open: the three specs are Nightly tier and their 13 tests have no measured duration weights; they run unweighted, the convention `config/playwright/README.md` gives for a new, unmeasured test, until a Nightly run records them.
- **7.1** Make the offline builder reproduce the pilot pack byte for byte from in-repo recipes and the pinned source prints. Evidence: a check-mode log matching all 18 pilot GLBs and the manifest, and a log of a changed source hash refused until review. Done in part: the builder is `scripts/miniatures/mounts/build.ts` with five body recipes; `scripts/miniatures/__tests__/mountRecipes.test.ts` "approves exactly the installed models, in manifest order, with the same digests" and "rejects a changed source hash". Missing from the branch: the check-mode log, which needs the source prints that stay outside the repository.
- **7.2** Wave 1, the shake-down batch: the remaining Panther, Wasp and Catapult C1 designs, then Shrike, Ares, Beowulf and Defiance. Evidence per body: builder check log, automated fit checks, review sheets, recorded critiques and fixes, in-game captures and the dated approval. Done in part: every approved Panther (19) and Wasp (21) design is installed (`public/miniature-mounts/manifest.json`; approvals in the Panther and Wasp recipes). Missing: Catapult designs beyond its two pilots, Shrike, Ares, Beowulf and Defiance, and in-game captures for any body.
- **7.3** Wave 2, the six largest bodies whose baked weapons still need identifying: Marauder, Thunderbolt, Warhammer, Atlas, Archer and Locust. Evidence per body: the same as 7.2, plus the visual identification of each baked weapon.
- **7.4** Later waves in backlog order, arm-only bodies first, then arms with torso seats, then bodies needing identification, then bodies needing a remodel. Evidence per body: the same as 7.2.
- **7.5** Build modules for weapon styles outside the revised set, most-placed first. Evidence: a module review record for each style and the mounts that use it.
- **7.6** Record rights and credits for every adapted model. Evidence: verifier output showing credits present for every installed mount and none missing. Not done: the verifier does not yet report credits for each mount. Each mount takes its credits from its base appearance in the gallery manifest.
- **8.1** Prove split equals complete on the nine pilot designs at both levels within the stated tolerances. Evidence: a proof log for all 18 comparisons with input digests.
- **8.2** Prove that the three negative controls fail. Evidence: three failing proof logs, each naming the design, level and check.
- **8.3** Convert a body to split delivery only after its own proof passes. Evidence: a passing proof log per converted body, and complete pairs kept for any body that fails.
- **9.1** Extend the browser coverage in `e2e/miniature-assets.spec.ts` and `e2e/miniature-workshop.spec.ts`: switch on in battle on both views, a rejected roster, two designs sharing one body, and browsing without applying. Rerun `e2e/battle-view-3d.spec.ts`. Evidence: passing Playwright reports run under the testing checklist. Not done: both specs were edited for the 42-mount pack but have not been run.
- **9.2** Capture each wave's mounts in Tabletop and Orbit at normal and close zoom, on both sides, with Automatic for comparison, plus prone and wrecked. Evidence: captures stored with the wave's evidence and listed in the audit. Not done: no installed mount has been viewed in the running game.
- **10.1** Measure time from request to drawable parts for a mount on a cold and a warm cache, and requests per battle. Evidence: a measurement log. The numbers are trends only and gate nothing.
- **10.2** Measure Tabletop and Orbit frame rate during the same scripted camera drag with Automatic and with the switch on, on the owner's target devices. Evidence: a measurement log naming the device. The numbers are trends only and gate nothing.
- **11.1** Rest every prone miniature on its body with nothing below the ground, identically for every heading and twist, leaving standing and wrecked poses unchanged. Evidence: red then green `mechMeshGround` prone tests and a sweep over every installed model showing no standing or wreck differences. Done in part: `tabletop/proneRest.ts`; `tabletop/__tests__/proneRest.test.ts` and `tabletop/__tests__/mechMeshGround.prone.test.ts` (a long-barrelled figure rests on its legs, the same for every heading and twist, repeatable, and the installed PNT-9R mount rests on its legs). Missing from the branch: the sweep showing standing and wrecked poses unchanged for every model, and the owner's look at the new lying poses.
- **12.1** Generate and check the per-design state table: every stock design with a gallery body matched, mounted or fixed with a reason. Evidence: the coverage check log with counts per state and zero failures. Not done: no coverage check in the branch.
- **13.6** Download the model files from inside an installed app. Not in the first pull request. Until it exists, a build made without running the fetch first has no model files and draws the built-in pieces.

### Swapping weapons while playing

- **5.2** Browser check under `e2e/TESTING_CHECKLIST.md`: an own unit with a destroyed arm and an intact mounted unit, in Tabletop and Orbit, on a production build with the pack fetched; the existing nightly mount specs green. Evidence: captures and the Playwright report.
- **5.3** Record advisory timings for a cold and a warm assembly. Evidence: a measurement log. The numbers gate nothing.
- **6.3** Pack-3 and the pin move happen only with the owner's word, in a separate step. Evidence: the owner's dated approval.

### Connection points on the gallery bodies

- **4.8** Measure connection points for the stock guns of the five bodies with a prepared table that have none, and take each out of `scripts/miniatures/mounts/missingStockGuns.json`, which has 24 `missing`, 2 `shared` and 1 `withheld` entry for them. The hatchet of `panther-pnt-9rh` needs a module.
- **4.9** Commit the measured points files under `scripts/miniatures/mounts/points/`. Done for the three released bodies (Panther, Wasp, Catapult C1); each gallery body gets its file with its own unit.
- **4.11** Before a mount pack with bare bodies is installed, decide what a stock unit shows after a section loss and re-make its mounts at table sizes.
- **4.12** Give each gallery body on the list its spots with its own unit, until its entries are gone. A mech with an entry other than `shared` cannot enter a mount pack with bare bodies, and a mech whose only entries are `shared` may: `scripts/miniatures/__tests__/mountBuildParts.test.ts`.

## Rules already built and tested

The code follows these; their reasons stand only here. "SHALL" means the tests hold the code to it. Both parts are unchanged copies, except that the second now links to the first.

## Gallery bodies: connection points, gun size and length, extra points, loss cuts

### Requirement: Reproducible gallery body preparation

The batch preparation command SHALL enumerate the installed gallery by Workshop body, preserve all groups with reviewed mounts, and account for each selected unprepared stock ID exactly once. It SHALL validate the selected artist print's identity, byte count and SHA-256 for each detail level before measuring it. It SHALL use only installed converted models and local canonical metadata. It SHALL report invalid and missing inputs without approving or publishing any output.

#### Scenario: Painted plates on a sculpted body

- **WHEN** two parts have different paint finishes
- **THEN** their visible faces SHALL NOT share the same plane over an area that would cause flicker
- **AND** the [shared body checks](../scripts/miniatures/__tests__/bodyFiles.test-support.ts) SHALL use the pinned sculpt and the [surface measurement](../scripts/miniatures/__tests__/bodySurface.test-support.ts) to verify this, excluding hidden soles unless the sculpt also checks its underside

#### Scenario: A group has multiple appearances and variants

- **WHEN** the command prepares a group with several artist appearances
- **THEN** it SHALL identify the exact selected model and its board and studio files and process every selected stock variant against that body
- **AND** any print distinct from the source of the measurements SHALL require its own preparation

#### Scenario: A review covers an explicit stock roster

- **WHEN** the user selects stock IDs instead of entire Workshop groups
- **THEN** the batch command SHALL reconcile the complete input manifests and approvals before restricting loadouts and eligible donor designs to the selection in gallery order
- **AND** it SHALL reject empty, duplicate, missing or already prepared requests, a selection missing the required source design, or mixed group and stock selectors

#### Scenario: A separate artist print belongs to an already reviewed group

- **WHEN** a reviewer names an unapproved design that has an exact print and a dedicated measurement recipe
- **THEN** the single-print command SHALL verify the design, recipe, source identity, both mesh digests and each detachable weapon's assignment
- **AND** it SHALL check the stock reconstruction, replacement hardware, section ownership and agreement between the two detail levels
- **AND** it SHALL reject a different default, an unsupported recipe or an approved design without changing live selection or approval

#### Scenario: An input is missing or changed

- **WHEN** either level fails its identity check or a requested group is unknown
- **THEN** the command SHALL report a failure naming that input and return an unsuccessful status
- **AND** it SHALL leave the source, installed pack, pin and existing approvals unchanged

### Requirement: Measured candidate anatomy and weapon replacement

The preparation tool SHALL fit removable sections and weapon attachment frames to the measured artist mesh. It SHALL preserve the represented configuration and physical motion groups. It SHALL use equipment location and geometry together to find potential printed weapons, record attempted removals and disclose uncertain results. Paint alone SHALL NOT authorize a removal.

#### Scenario: Different limb configurations

- **WHEN** a biped, quad, QuadVee, tripod or walking LAM is prepared
- **THEN** the candidate SHALL use its actual limb locations, retain the appropriate arm and leg chains and avoid phantom arms on quads
- **AND** a walking LAM SHALL retain its LAM configuration and use its two leg chains and actual arm actuators. This covers the walking miniature only.
- **AND** rigid sources SHALL keep their motion group and rear positions SHALL face the rear

#### Scenario: A stock weapon appears fused into the hull

- **WHEN** no reliable automatic removal is available
- **THEN** the report SHALL retain a review reason rather than declaring the printed weapon removed
- **AND** the candidate SHALL NOT enter the released model registry

### Requirement: Candidate fit and damage evidence

The command SHALL exercise the real custom assembler with canonical stock loadouts and a non-stock probe at both detail levels. It SHALL check placement, contact, obstruction, interference and section loss on the resulting geometry and retain issues per model or variant. Review output SHALL distinguish geometric results, unverified visual work and approved mounts. It SHALL NOT change construction weight, critical slots, rules level, tech base, temporal availability or the game viewer's access to equipment and damage.

#### Scenario: Mixed weapons and location loss

- **WHEN** a measured candidate receives replacement equipment and loses an occupied location
- **THEN** the tool SHALL check that the lost location's hardware disappears and surviving geometry remains
- **AND** the reviewer SHALL be able to compare the original, stripped, equipped and damaged models

#### Scenario: Repeated runs and coverage

- **WHEN** the same files and catalog are processed twice
- **THEN** the measured plans and reported outcomes SHALL be deterministic
- **AND** a failed fit, missing variant or ambiguous removal SHALL remain distinguishable from a successful measurement and from release approval

#### Scenario: Two mounts on the same arm

- **WHEN** a weapon sits on the forearm and another on the upper arm and only the forearm is lost
- **THEN** the custom assembler SHALL keep the surviving weapon on its original attachment and omit every weapon and cover assigned to the lost section
- **AND** it SHALL preserve each weapon's assignment even if removing a socket would otherwise change the order or facing of the remaining options

#### Scenario: Angled launcher or gun

- **WHEN** the print provides a measurable launcher face or gun bore on both detail levels
- **THEN** the replacement SHALL use the measured local orientation and contact at the one size of its weapon and the mech's weight class, keeping the artist's muzzle plane only as the artist's length requirement says, and the report SHALL expose yaw, pitch, roll and the fitted dimensions
- **AND** estimated axes, unmatched sockets and changes to a depicted weapon's housing or reach SHALL be flagged for visual review

#### Scenario: Fast comparison of a stock fit

- **WHEN** the command includes views
- **THEN** a reviewer SHALL be able to switch between the artist and fitted stage or compare them side by side at the same scale and angle
- **AND** the report SHALL distinguish placement across all variants from complete paired measurements of the depicted stock variant

#### Scenario: Reviewed child poses and adjacent sockets

- **WHEN** a custom loadout has more guns than points and a seat has one unambiguous reviewed bracket layout for two of them which holds both at full size
- **THEN** the assembler SHALL preserve its child positions and local directions relative to the primary socket
- **AND** replacements on adjacent plugs SHALL keep their one size and the plugs SHALL NOT move; a contact between them SHALL be reported, not removed by narrowing a gun
- **AND** the generator SHALL preserve prior hardpoint data and stock approvals

#### Scenario: Launcher plate and drilled direction differ

- **WHEN** the available meshes establish that a sloping plate has forward-facing bores
- **THEN** the fit SHALL preserve the housing orientation and use the measured firing direction through the recess
- **AND** a replacement SHALL preserve its opening count and any prescribed grid for the location at the one tube size, spreading past a printed bay that is too small for it

#### Scenario: Detachable wrist tools and alternate supports

- **WHEN** a verified artist model supplies a blade, claw or lance attached to the forearm
- **THEN** the fit SHALL retain it through hand loss and remove it with its forearm, upper arm or side torso
- **AND** removing one of a pair SHALL keep the opposite tool at its original pose
- **AND** a variant that requires a different artist bracket SHALL identify its donor, record its transform and validate both meshes before reporting the fit
- **AND** a missing donor, uncertain grip or obstructed turn SHALL NOT give credit for a successful swap

#### Scenario: Concurrent measurement and close comparison

- **WHEN** a reviewer uses one or several workers on the same inputs
- **THEN** the command SHALL retain the same job identities, report order, calculations and image bytes
- **AND** each weapon with a measured projection SHALL be inspectable at the same crop across the artist, removal, stock, custom and damaged views
- **AND** an invalid worker result SHALL fail verification before its candidate is recorded

### Requirement: Corrected damage cuts on reviewed bodies

Corrected section cuts on a reviewed body SHALL change only damaged states. A prepared table SHALL cap the side walls of a cut only for a bounded upper clip-and-cap head or side-torso cut.

#### Scenario: Leg loss on a body split at the waist

- **WHEN** a Wasp or Catapult C1 loses a thigh
- **THEN** the upper caps sharing that thigh's rim SHALL be removed and all other upper geometry SHALL remain

#### Scenario: Head loss on the Catapult C1

- **WHEN** the Catapult C1 loses its head
- **THEN** the opening SHALL be capped and both center torso lasers SHALL keep their housings

#### Scenario: Side-torso loss on the Catapult C1

- **WHEN** a released model on the Catapult C1 body loses a side torso
- **THEN** the hull SHALL be closed at the cut, with no shelf of hull left above the hip
- **AND** that torso's laser housings SHALL leave with it, and the left torso SHALL take the whole tall antenna
- **AND** every hip piece of a surviving leg SHALL remain

### Requirement: One weapon size per weight class from one table

A weapon SHALL have one size per weight class of the mech, taken from one table (`miniatureAssets/weaponSizes.json`, read only through `miniatureAssets/weaponSize.ts`). The classes are light, medium, heavy and assault; an ultralight mech SHALL use light and a mech above assault SHALL be one step larger again. Tonnage SHALL count as the next 5 t step up, and a mech without a tonnage SHALL get no size. Each class is one table step (1.15) larger than the class below, measured on the battle map, so the board scale of the mech is divided out. The printed barrel, the room, the pod plate, the seat's own scale and the number of guns SHALL NOT change a size, and nothing SHALL be shrunk to fit. Shapes MAY differ, including the artist's own cut-out gun. Small and medium lasers follow the same rule as every other gun. The machine gun array is its own, smaller, item. Both detail levels SHALL use the same factors. Hand-fitted stock hardware follows the table too.

#### Scenario: Two tonnages of one class

- **WHEN** the same weapon is drawn on a 20 t and a 35 t mech
- **THEN** both SHALL have the same width, height and length on the battle map

#### Scenario: A narrow barrel, collar or plain plug

- **WHEN** the same gun is drawn on a plain plug, in a printed barrel and behind a printed collar of one mech
- **THEN** it SHALL have the same width and height on all three at both detail levels

#### Scenario: A weapon that borrows a module

- **WHEN** a Light Blazer or a RISC Hyper Laser is classified, under any of its ids or by name
- **THEN** it SHALL be drawn with the module the table names for it

### Requirement: Artist's length on a printed barrel

A gun alone on an ordinary seat with a printed barrel (a `barrelFit`, measured or estimated), or whose muzzle is recorded on the seat (`muzzle`), SHALL end at the artist's muzzle plane, longer or shorter than the table, with its width and height still from the table. The artist's own cut-out gun SHALL end there too, and SHALL take one factor across the bore, so that its bores stay round and its width times its height is the table's. A closed pod SHALL grow in depth by that same factor. A launcher takes no length from a barrel, and a face of several ports gives none. The artist's own cut-out gun on a face of several ports SHALL keep its own depth, except a launcher sized by its tubes, which takes one factor on all three axes. An estimated length which leaves the muzzle covered gives none (see Covered lengths). Every gun on an extra point or in a shared bracket SHALL have the table's length, and so SHALL every other gun, unless it follows a twin.

#### Scenario: A printed barrel

- **WHEN** one gun is drawn on a seat with a measured or an estimated barrel
- **THEN** its muzzle SHALL lie in the artist's muzzle plane at both detail levels

#### Scenario: An estimate inside a hand

- **WHEN** a gun at the estimated length ends with its muzzle behind the hand of the mech and at the table's length it does not
- **THEN** the gun SHALL have the table's length at both detail levels

#### Scenario: A print without a cut-out barrel

- **WHEN** the Panther's right forearm, which has no `barrelFit`, takes one gun
- **THEN** the gun SHALL reach the muzzle recorded on that seat as data, with no special case in code

#### Scenario: An extra point

- **WHEN** a gun sits on an extra point
- **THEN** it SHALL have the table's length, with which the point was measured

### Requirement: One length for one weapon on one mech

Guns of the same drawn weapon alone on ordinary seats of one mech SHALL have one length, except where the prints have barrels of different lengths: two measured or two estimated barrels each keep their own. A gun on a seat without a barrel, or on a face of ports, SHALL be as long as its twin on a measured barrel is from its seat to its muzzle, else as its twin on an estimated one, else as its twin on a flush lens, under the conditions below. The artist's own cut-out gun on a face of ports and a closed pod SHALL take no length from a twin. The length counts from where the gun stands, so that a gun on the plate of a rack or in a collar is not shortened by the plate's or the collar's depth. A gun on an estimated barrel SHALL take the length of a twin on a measured one. A measured barrel, a flush lens and a recorded muzzle SHALL keep their own length. A recorded muzzle SHALL NOT give its length to a twin. A lens, which stands out less than half the smaller of its width and height, SHALL give its length only where no twin has a measured or an estimated barrel, and only to a gun which at that length stands out of the armor by at least a quarter of the smaller of its table width and height and keeps its back in the armor behind a collar. It SHALL do so only on a seat, and for a drawn weapon, that offline preparation measured with that lens: the seat names them (`lensLengths`), and on any other seat, or with any other weapon, the gun keeps its next length. Both detail levels SHALL decide by the larger of their two table sizes. Of several twins one at the same location gives the length, else one at the mirrored location, else one on the same side, else any, by seat id; no measured distance decides, so that both detail levels choose the same twin. The rule SHALL read the guns of the intact mech, so that losing a part never changes a gun which remains.

#### Scenario: A twin without a measured barrel

- **WHEN** a mech carries the same weapon on a measured barrel in one arm and on an estimated barrel or a plain seat in the other
- **THEN** both guns SHALL have the measured length

#### Scenario: Two measured barrels

- **WHEN** the artist printed two barrels of the same weapon with different lengths
- **THEN** each gun SHALL keep the length of its own barrel

#### Scenario: A twin on a rack

- **WHEN** a gun without a barrel stands on the plate of a rack or in a collar
- **THEN** its length from there SHALL be its twin's

#### Scenario: A lost arm

- **WHEN** the arm with the measured barrel is destroyed
- **THEN** the other gun SHALL keep the length it had

### Requirement: Covered lengths

Offline preparation SHALL place the seats with the lengths which belong to a place alone: a measured barrel, a flush lens and the table. The length of an estimated barrel or of a twin SHALL then be tried at that place and SHALL NOT move the gun. Where it leaves the muzzle covered, and the table's length does not, the gun SHALL take the length of its next twin, and at last the table's, provided the change adds no other fault. A length taken from a lens SHALL be passed over in the same way for any new fault of that gun, and where the gun, after any heel, does not rest on the armor at either detail level (see the longer heel below). Barrels whose lengths differ by no more than the size check's tolerance count as one length. The studio seat SHALL name the seats whose length it does not take (`coveredLengths`), and the board SHALL take that list over, so that both levels take the length of the same barrel. It SHALL likewise name each lens whose length a gun takes there in a stock or trial loadout, with those weapons (`lensLengths`), and no others; the board SHALL take that over too. A moved seat keeps neither list from its old place. Each level measures that barrel on its own mesh.

#### Scenario: A chest gun behind a ridge

- **WHEN** a gun on the centre line takes the length of a short stub on one arm, a ridge covers its muzzle there, and the other arm has a longer barrel of the same weapon
- **THEN** the gun SHALL stay on the centre line and take the longer length

#### Scenario: No length shows the muzzle

- **WHEN** the table's length leaves the muzzle covered too
- **THEN** the gun SHALL keep the length of its barrel or twin, and the fault SHALL be listed

### Requirement: One gun per connection point

A connection point SHALL hold one gun unless it has a reviewed pair or bank. A reviewed pair uses a layout for exactly those weapons or a paired launcher bay. Both weapons must fit at full table size at both detail levels without overlap. Two equal launchers on one plain printed bay SHALL each take half of its face, side by side, else one above the other, where the table's tubes fit inside the rims of both halves. Guns SHALL NOT be narrowed, lined up or otherwise made to share a point. A gun with no point SHALL be left off.

A weapon layout marked `bank: true` gives two or more guns distinct slots in one opening. The first complete bank in file order wins if its guns fit at both detail levels and no other gun of that location and facing is larger than every bank member. Compare the volumes of the guns' table-size bounding boxes, treating standard and ER versions of the same weapon as equals. If no bank qualifies, the largest gun takes the opening alone. The other guns keep their usual fitting order. A bank uses its own support in place of the saddle. Each slot counts separately in the weapon size check.

A primary seat may name the owner of a split weapon with `splitWith`. The weapon must have slots at the seat's location and match its facing. Draw it in that housing and remove it with that section. Keep its original identity and location in the loadout. When identical guns compete for a slot in a complete bank, give it to the gun with no alternative seat. Keep loadout order between equal choices. A centered saddle with `mouth: [radius, depth]` forms a round collar around the bore. Its width and height give the outside diameter.

An explicit firing arc does not describe split slots. When a live body has a split housing for a disclosed location, the battle loader may recover that placement from the same stock design. Match only disclosed weapons by name, owner and facing. Never add a weapon or supply a missing location. If the stock record is unavailable, use the disclosed rows alone.

#### Scenario: More guns than points

- **WHEN** a location and facing has more weapons than points and no reviewed pair or bank fits them
- **THEN** the extra weapons SHALL be left off and named, and the weapons drawn SHALL keep their table size

#### Scenario: A reviewed pair that fits

- **WHEN** a seat has a reviewed layout or paired bay for two weapons and both fit it at table size without overlap
- **THEN** both SHALL be drawn on that point at table size and go with its section

### Requirement: Extra connection points fill only what the ordinary seats cannot

An extra point SHALL be a plain seat of scale 1 with `extraPoint` width, height and length: the largest gun measured clear there, in body units. Ordinary seats SHALL fill first. A gun left over SHALL take an extra point of its location and facing, nearest first (in the order of their ids), one gun each, but only where no reviewed pair or paired bay takes it. A gun SHALL NOT take a point when its table size passes `extraPoint` in any dimension by more than 2%, which is about how much the two detail models differ. A rear gun whose location has no ordinary rear seat SHALL take a rear extra point first and otherwise fall back to a front seat. When a gun would still be left off, the points of its location SHALL be chosen again by fit, so that as many guns as possible are held whatever the order of the loadout (the first choice stands for a location with more than 12 points). Extra points SHALL NOT change a build whose guns each have an ordinary seat, apart from that rear gun and a launcher with a point on the side or the top of its limb or side torso. The tied-bore and spaced-rack choices SHALL NOT see them.

An extra point MAY name the `side` of the gun (`left`, `right` or `bottom`) which lies on the armor. Such a point stands beside or on top of a limb or a side torso. The gun's side SHALL touch the point whatever the gun's size, its middle SHALL be level with the point, its muzzle SHALL end `length` in front of the point, and a bracket behind it SHALL reach into the armor. The back of such a gun is not held against the armor. A launcher SHALL take a point of this kind before a spare printed gun barrel or a plain plate, where it would jut out by its whole length, but not before a printed bay; guns SHALL fill the ordinary seats first. Of two launchers there the taller SHALL take the later point. Where only one such point is there, the taller SHALL take it, so that the launcher in front of the plate does not cover its tubes.

The Orion (`orion-on1-k`) has two such points for launchers on each forearm: `la-side` and `ra-side` on the outer face, at the height of the bore, and `la-top` and `ra-top` on the ridge. The muzzles of these two end with the forearm. They hold every weapon of the size table, and every pair of launchers which has room in the slots of one arm. The arm's five other extra points are for small guns, three of them set back around the wrist.

A body SHOULD have a place for every open slot of a section, so that a build with a medium laser in each of them leaves none off: head 1, center torso 2, leg 2, arm 8 and side torso 12 on a standard mech. The places which fill first SHALL be far enough apart for the largest guns, which take three or four slots each; the later ones fill the gaps for guns of one slot and are measured for no more. The points of one location, ordinary seats included, SHOULD be no more than 12, or a gun which finds no place is not fitted again. The Orion holds all 47: two columns on the right torso's front panel and a pair behind them on its roof; on the left torso, whose front is the printed bay, three on the roof, three down the outer edge and four around the lower bay; one below the center gun, one on each thigh plate, and seven around each forearm.

On the jumping Ostscout (`ostscout-mid-jump`), the center gun sits 0.225 body units deeper along the printed bore so the heel reaches the chest without moving the muzzle. The left arm laser rests on the wrist plate beside the fist. The chin mount clears the visor, and the knee guards and shins carry the leg guns above the exhaust.

The [Ostscout gun tests](../scripts/miniatures/__tests__/galleryOstscoutGuns.test.ts) check all nine stock designs and all 47 forward places on both meshes. The first four places on each arm and side torso take launcher boxes up to the LRM 15. The smaller points fill the gaps around the wrists, chest and shoulder grilles. The shoulder brackets stay on the torso when the arms come off. The existing rear points remain available separately.

On the Catapult C1 (`catapult-cplt-c1`), each arm keeps its printed launcher face. The outside brackets carry Jenny Butterbee's second SRM 6, the C6's second plasma rifle and the H2's extra rockets and PPC. The H2's torso rockets sit on the shoulders, clear of the cockpit. The Arrow IV has a separate shoulder position on the C3 and C5. The lower guns of the K2, K3 and K6 rest on the outer chest plates. The [Catapult gun tests](../scripts/miniatures/__tests__/galleryCatapultGuns.test.ts) check the 19 stock loadouts, all 47 forward slots and the chest supports with both arms removed. They also check the C3 and K3 draft bodies on their own prints at both detail levels.

The Scorpion (`scorpion-scp-1n`) keeps the right receiver and inclined six-tube bay. A bracket on the receiver (`rt-03-deck`) carries the SCP-1TB's second Light PPC or the SCP-2N's second MML 3. The stepped left deck backs the guns of the Scorpion C, SCP-10M, SCP-12C, SCP-12K and SCP-1B. The second Wendall design's laser sits below the visor. Each of the four legs carries two guns on its own armor. The [Scorpion gun tests](../scripts/miniatures/__tests__/galleryScorpionGuns.test.ts) check all fourteen stock designs, mixed launcher banks and 35 forward lasers on both meshes. The three rear seats remain separate.

The prepared Panther (`panther-alley-cat-1`) keeps the printed center bay and the right forearm cradle. The PNT-10K2, PNT-12A and PNT-16K use the upper chest plate (`ct-upper`) for the second center gun. The PNT-14S carries its second Rocket Launcher 15 vertically below the first on the left chest. The chin gun clears the visor. The left forearm gun angles out past the fist, and the arm launchers lie along the sleeves and shoulders. The [Panther tests](../scripts/miniatures/__tests__/galleryPantherGuns.test.ts) check 40 ranged weapons across 19 designs on both levels, 47 separate Medium Lasers, torso support after both arms come off, and two LRM 15s plus a third launcher on either arm.

The Assassin family (`assassin-asn-21`) uses the ASN-22 print. Alice's second right arm laser lies along the outside of the forearm, parallel to the printed bore. The first launchers lie on their sides on the shoulder ridges, while torso guns use the matching chest plates. The chin gun clears the visor. The ASN-101 and Servitor carry their small lasers on the knee guards, with a spare point on each thigh. The [Assassin gun tests](../scripts/miniatures/__tests__/galleryAssassinGuns.test.ts) check all 33 ranged weapons across ten designs, mixed racks and 47 separate forward lasers on both meshes. All 24 side torso lasers keep their support without the arms or head. The three rear seats remain separate.

The JagerMech (`jagermech-rangefinder`, reference JM6-S) keeps the yaw and reach of both bores in each arm. A centered plate backs the wider breech on the small upper sleeve. The JM6-A and JM6-B carry an LRM 15 on the outside of each pod and fire the other gun through the large sleeve. The JM6-DDa, JM6-DG and JM6-DGr carry paired lasers below the chin. The JM6-H carries three rocket launchers on each side torso, one on the roof and two on the front strap. The [JagerMech gun tests](../scripts/miniatures/__tests__/galleryJagermechGuns.test.ts) check 48 stock guns across eight designs, mixed launcher banks and 47 separate forward lasers on both meshes. The rear seats remain separate.

On the Wasp (`wasp-wsp-1l`), the chin gun sits below the visor, the second leg guns sit on the knee guards and the shoulder brackets stay with the torso when an arm comes off. The WSP-3S carries its second ER Medium Laser on the outside of the right forearm. The WSP-3X carries its second Thunderbolt 5 above the left shin. The prepared body's `splitPairs` entries give the first gun of a former twin bracket an offset in the seat's frame. The other gun takes a separate point in the same location and facing. The generator preserves the single-gun poses from the recipe. The [Wasp gun tests](../scripts/miniatures/__tests__/galleryWaspGuns.test.ts) check all 54 ranged guns across 21 designs, mixed launcher banks and 47 separate Medium Lasers on both meshes.

The UrbanMech (`urbanmech-metro-1`, reference UM-R60) keeps the right cannon bore and the upper left lens. The lower lens plate leaves room for the R96's Small X-Pulse Laser even in a review of fewer variants. The R27 carries one SRM 6 outside each arm and another on top of the right arm. The R60B's second Heavy Machine Gun sits outside the left arm. The R60R has two Machine Guns on each arm, one outside and one on top. The R68's MRM 30 rests on the right arm ridge. The R60G's SRM 4s stand on their sides on the shoulder ridges, clear of the dome. Saddles back the outer corners of the chest guns, including the UM-AIV's Arrow IV. The [UrbanMech tests](../scripts/miniatures/__tests__/galleryUrbanmechGuns.test.ts) check 49 stock guns across 16 designs, mixed launcher banks and all 47 forward slots on both meshes. The three rear seats remain separate.

The Jenner (`jenner-jr7-d`) uses the JR7-F print. The JR10-X has two lasers below the visor. Brackets on the sloping outer arm walls carry Webster’s third laser on each arm, Samuli’s right LRM 15 and the C2 and C4 arm MML 5s. Each bracket leaves with its arm. The C, D, K and N keep their dorsal SRM 4. A second custom center torso gun fits on the grille above the cockpit. The [Jenner gun tests](../scripts/miniatures/__tests__/galleryJennerGuns.test.ts) check 62 stock guns across 15 designs, the 47 forward slots and the support of all 24 side torso lasers after both arms come off. The original rear points remain separate.

The Whitworth (`whitworth-wth-1`) keeps its printed chest bays. The WTH-2A and WTH-3 each put one launcher on a framed plate in each bay and a second on the roof above it. The WTH-1H carries eight Rocket Launcher 10s on the right torso, one in the bay, two on the roof, two down the chest and three along the flank. The other seven variants keep their original fittings. The forearm brackets follow the roll and aim of each wrist. A second point on the center chest and on each shin brings the total to 47 forward places. The three rear points remain separate.

The [Whitworth gun tests](../scripts/miniatures/__tests__/galleryWhitworthGuns.test.ts) check all ten stock variants, the full battery of Medium Lasers and mixed launcher banks on both meshes. They also check that the guns clear the visor and that the torso brackets still meet armor after both arms come off.

The Archer (`archer-primitive`, reference ARC-2R) keeps its sloping launcher bays. A saddle backs the lower outside corner of each plate. A launcher with up to six tubes sits in a smaller frame on the bay face. The ARC-5CS carries its second LRM 15 outside each bay. Ismail has five SRM 4s on the left and three on the right. The ARC-6W carries four Rocket Launcher 20s per side, two rear Rocket Launcher 10s and two lasers on each forearm. Forward center guns sit below the cockpit, and rear center guns stack on the back. The ARC-6S and ARC-7S fire their rear head lasers from the aft face of the spine between the bays.

The [Archer gun tests](../scripts/miniatures/__tests__/galleryArcherGuns.test.ts) check 190 ranged weapons across 30 designs at both detail levels, the mixed launcher banks, and 47 forward Medium Lasers. The wrist saddles turn the guns forward across the capped lugs, clear of the fists. All forward guns aim within five degrees of center in plan view. The limbs support their own guns and the torso mounts stay on the body with both arms off. The five rear seats are separate. The ARC-2KH Hatchet still has no model.

The Warhammer (`warhammer-primitive`, reference WHM-6R) keeps the long arm barrels at their measured centers, lengths and downward pitch. The barrels and forearm brackets point 4.9° outward. The WHD-10CT and WHM-X7 carry ER Medium Lasers on the outer brackets, the WHM-4L carries Medium Pulse Lasers there and the WHM-11T carries Light PPCs. The WHM-7A and WHM-9S put their second center laser below the first. The chest collars have deeper supports for the pulse lasers and light Gauss rifle. The upper center and shoulder guns keep their full length even when a matching laser sits in a shallow chest collar. The right launcher plate sits inside the beveled edges of the bay. The WHM-11T, WHM-7CS, WHM-7K and WHM-7S use the same launcher fittings in the gallery and game. The high inner shoulder seat stays in place even when a review covers only a few variants. The [Warhammer gun tests](../scripts/miniatures/__tests__/galleryWarhammerGuns.test.ts) check all 33 variants, mixed launcher banks, limb contact and 47 separate forward places on both meshes. The three original rear seats remain separate.

The Locust (`locust-lct-1v`) uses the `locust-primitive` print. The chin gun sits farther back on the sloping armor. The 3V and 5V carry their second laser above it, below the window. The 6M carries its head laser on the brow. The arm pods keep their front sockets and carry extra guns on brackets along the outer wall, underside, roof and inner wall. The 1V2 has two rocket launchers per pod. The 3M adds an anti-missile system under the left pod, and the 5T fits three light machine guns and their array on each arm. The [Locust gun tests](../scripts/miniatures/__tests__/galleryLocustGuns.test.ts) check all 101 stock weapons across 28 variants, mixed launcher banks and 47 forward lasers on both meshes. The shoulder, flank and wing mounts stay attached when both arms come off. The three rear points remain separate.

The Atlas (`atlas-r3`, reference AS7-D) carries the head gun on the crown above the eyes. A tapered frame seats the left launcher on the sloping plate beside the skull. The second rack sits on the shoulder. The right chest gun sits below the sensor dish. The AS7-D's rear lasers flank the spine, and the AS7-S has a second rear launcher below the first on the left. Danielle's three lasers on each arm sit on the forearm, wrist and upper arm.

The [Atlas gun tests](../scripts/miniatures/__tests__/galleryAtlasGuns.test.ts) check 195 ranged weapons across 31 designs, mixed launcher banks and 47 forward places on both meshes. They check the backs of the racks, the support of the shoulder guns after both arms come off and the armor under each arm and leg gun. Five rear places remain separate. The AS7-H's hatchet still lacks a model.

The Thunderbolt (`thunderbolt-primitive`, reference TDR-5S) keeps the shoulder launcher, the angled right arm bore and the offset cockpit. The left chest has two guns below a third. Two separate plates carry the left wrist guns beside the fist. The chest and wrist guns sit at the centers of their backing plates. When the bore moves beyond the original collar, its plate must still cover the center of that collar at the original contact depth. The 10S carries its ER PPC on the same lower wrist mount as the first machine gun of the 5S. The outer right arm bracket stays with the forearm when the hand comes off. The inner bracket stays on the upper arm when the forearm comes off. The Salazar fires its rear laser from the back of the canopy.

The [Thunderbolt tests](../scripts/miniatures/__tests__/galleryThunderboltGuns.test.ts) check 246 ranged guns across 36 variants, mixed launcher banks, all 47 forward slots, and the contact of the torso brackets after both arms come off. Every forward point aims within five degrees of straight ahead in plan view. The 5SH hatchet has no model.

The Victor (`victor-vtr-9b`) uses the VTR-9D print. Two saddles on the lower edge of the cuff separate the left arm lasers under the fist. Shoji's third laser lies along the outside of the forearm. The right arm keeps the long Gauss receiver, with a saddle on its lower bevel for the wider breeches. Li's ten Medium Lasers use its tip and nine brackets around the receiver. The 9A carries its second flamer on the right shoulder. The 9A and 10S carry their machine gun or anti-missile system on the shoulder plate beside the four printed wells. The 9A1 carries its machine guns on the shins.

The [Victor gun tests](../scripts/miniatures/__tests__/galleryVictorGuns.test.ts) check all 90 ranged weapons across 19 variants and all 47 standard forward slots on both meshes. The printed bay keeps its measured angle. Every new or moved point faces within five degrees of straight ahead to either side. Each side torso holds four SRM 4s or four LRM 15s. Either arm holds two LRM 15s and a third launcher up to an LRM 10. The shoulder fittings keep their support without the arms or head.

The Clint (`clint-clnt-2-3t`) carries the second gun of its right arm on the outer wall of the forearm (`ra-side`), parallel to the printed bore and clear of the raised strip. The inner wall has a second bracket (`ra-wing`). On the hanging left arm, the front and upper plates and the outer bracket all belong to the forearm. The 5U and 6S carry their second left torso laser on the lower chest plate (`lt-lower`). The first right torso gun sits on the printed laser port. The lower point (`rt-lower`) follows the armor beneath it. The roof brackets (`lt-top`, `rt-top`) hold the launchers on their sides beside the head. The center torso and both shins have a second point below the first.

The fourth point on each forearm and side torso also takes an SRM 4. Later points hold smaller guns on the forearm walls, chest and roof. Where a row extends past the armor, a measured saddle joins the gun to the same section. The right forearm's upper saddle stands behind the raised strip. The last right chest gun turns on its side to clear the lower launcher.

[Clint gun tests](../scripts/miniatures/__tests__/galleryClintGuns.test.ts) check all ten stock variants at both detail levels, representative pairs and triples, and head clearance for the MRM 30 and 40. Each arm and side torso also takes every ordering of four guns drawn from SRM 4s and Medium Lasers, and four SRM 4s followed by Medium Lasers in all remaining slots. The front mount test fills each section one Medium Laser at a time and then all 47 slots together. It checks one point on the head, two each on the center torso and shins, eight on each forearm and twelve on each side torso. This checks geometry only. Larger weapons can exhaust the wide points, and a second rear gun in the left torso can still be left off.

The Hermes II (`hermes-ii-her-4k`) keeps both printed torso collars. On the HER-2M Mercury the second right torso laser sits above the collar and the two Machine Guns lie on the shoulder ridge. The HER-5C carries three ER Medium Lasers on the right arm at the forearm, elbow and upper arm. Its iNARC launcher rests beside the left elbow. The head gun sits below the visor. The [Hermes II tests](../scripts/miniatures/__tests__/galleryHermesIIHardware.test.ts) check all 38 stock guns across 12 designs, four racks per arm and side torso, and 47 separate Medium Lasers. The 24 side torso lasers keep their support when both arms are removed.

The Dervish (`dervish-dv-6m`) keeps the original wrist optics, two-tube bays and sloping torso doors. The DV-8D2 Lightbringer carries its second ER Medium Laser on each outer forearm wall, parallel to the wrist. The DV-9D has one MML 5 on each door and one on the roof beside it. The other ten stock designs keep their original fits. The custom head gun sits below the visor. Brackets along the doors and saddles on the torso walls carry the outer guns even after both arms come off. The [Dervish gun tests](../scripts/miniatures/__tests__/galleryDervishGuns.test.ts) check 73 stock guns across twelve designs, all 47 forward positions together, and mixed guns and launcher banks at both detail levels.

#### Scenario: A bay holds both launchers

- **WHEN** two equal launchers share an arm whose plain bay holds both and the arm has an extra point
- **THEN** both SHALL be drawn on the bay

#### Scenario: Every gun has an ordinary seat

- **WHEN** a body gains front extra points and a loadout fits its ordinary seats
- **THEN** the assembled model SHALL be the same as without the extra points

#### Scenario: A launcher alone on an arm with a point beside it

- **WHEN** the only weapon of an arm is a launcher and the arm has a gun barrel and an extra point which names a side
- **THEN** the launcher SHALL lie on that point at full size, and the barrel SHALL stay empty

#### Scenario: Guns left over

- **WHEN** more guns than ordinary seats share a location and facing
- **THEN** the left-over guns SHALL take extra points large enough for them, one each

#### Scenario: A gun too large for a point

- **WHEN** a gun passes an extra point's width, height or length by more than 2%
- **THEN** it SHALL NOT be drawn on that point

#### Scenario: Loadout order

- **WHEN** every gun of a location has some point that takes it and the loadout lists the guns in another order
- **THEN** no gun SHALL be left off

#### Scenario: A rear gun on a body with only front seats

- **WHEN** a location has front ordinary seats and a rear extra point and takes a rear-mounted gun
- **THEN** the gun SHALL sit on the rear extra point, or on a front seat when it does not fit there

### Requirement: Moved connection points

Every seat, today's ordinary seats included, is to be centred on the face that carries its gun. A measured points file (`scripts/miniatures/mounts/points/<body>.json`) MAY correct an ordinary seat: same id, location, facing and group, a new anchor, and `moved` with the old position (`from`) and the reason (`why`). A moved seat MAY name another `section`, which the body SHALL have at the seat's location; a seat that names none keeps its own. The merge SHALL replace that seat's position and axes and keep its scale. It SHALL fail, naming the body and seat, when the file was measured on other surfaces, `from` is not the seat's present origin, the id is unknown, `why` is missing, or anything but the anchor, a `launcherFace` and the fitted parts differs without a `moved` entry. What the file states for the new place wins. Without it, a printed bay (face, cover and collar), a reviewed bracket for two or more guns and the artist's length SHALL come along, and the length of an estimated stub, a measured barrel, a saddle and a pose for one gun SHALL NOT. Parts that belong to the seat SHALL move with it or be removed, never stay behind. Moving a seat SHALL NOT change which gun it takes. The artist's printed barrel is matched with the seat as it was measured, and the footprint left by the barrel with its new place. The hardpoint generator and the weapon size check SHALL list every moved seat with its old and new place and section, and the list SHALL say which measurements were dropped, kept or new.

#### Scenario: A seat is centred

- **WHEN** a points file moves a seat and the loadout is assembled
- **THEN** the seat SHALL take the gun it took before and draw it at the new place

#### Scenario: A stale file

- **WHEN** `from` does not match the seat's present origin, or the body surfaces have changed
- **THEN** the merge SHALL fail and name the body and seat

#### Scenario: A measurement is not repeated

- **WHEN** a moved seat had a measured barrel and the file does not carry one
- **THEN** the old barrel SHALL be dropped and listed as dropped, and a single gun SHALL keep the artist's length from the new place

### Requirement: Left-off guns are named and stock variants miss none

A gun without a point that takes it SHALL NOT be drawn and SHALL be named in the assembly result. Only a custom build may miss a gun this way for good. A stock variant MUST NOT: the weapon size check (`npm run miniatures:weapon-sizes`) SHALL compare the guns drawn with the loadout itself, at both detail levels, and SHALL name the variant and the gun. Until every stock gun has a point, the known gaps (a gun left off, a reviewed pair on one point, a weapon the roster cannot draw) SHALL be named one by one in `scripts/miniatures/mounts/missingStockGuns.json`. The check SHALL fail on a gap that is not in that list and on a listed gap that is gone, for the bodies of the run. A wrong size SHALL fail and can never be listed. Of a launcher in a printed bay the check measures the tubes, not the box. It does not replay hand fits or the artist's cut-out guns. The build of a pack with bare bodies SHALL refuse a body with a `missing`, `withheld`, `collision`, `blocked` or `twist` entry.

#### Scenario: A stock gun loses its point

- **WHEN** the check finds a stock gun that no point takes and that the list does not name
- **THEN** it SHALL name the variant and the gun and exit unsuccessfully

#### Scenario: A listed gap is closed

- **WHEN** a listed gun now has a point
- **THEN** the check SHALL fail until the entry is taken out of the list

#### Scenario: Stock guns without a good place

- **WHEN** the check runs on the committed prepared tables and points files
- **THEN** the gaps it finds are exactly those in `scripts/miniatures/mounts/missingStockGuns.json`, by body, variant, gun, location and kind: `missing` (no connection point), `shared` (a point that holds a reviewed pair) or `withheld` (no module to draw it)
- **AND** a prepared gallery body is held to the same list, which there also names guns that cannot stand at full size yet: `collision` (two guns touch), `blocked` (something stands in front of the muzzle) or `twist` (the gun hits the mech when the waist turns); a variant with no listed gap but `shared` is clear
- **AND** a new gap fails, and so does a listed gap that is no longer there

### Requirement: A gap stays with its own gun

A gun of a prepared gallery body without a good place SHALL change nothing else on that body. It MUST NOT move another seat off its printed collar, take a fitting such as a sword, shield, rail or launcher pod from its variant, or decide between prints ahead of a body fault. Both detail levels SHALL hold the same seats.

#### Scenario: A fitting beside a gap

- **WHEN** a variant has a gun without a place and a sword the print can supply
- **THEN** the sword is fitted and the gap stays listed
- **AND** a fitting is refused for an issue the plain build does not have, and for any issue against a gun, tool or seat of its own

#### Scenario: A stock gun does not fit at its printed place

- **WHEN** a table-size gun collides on a seat that a printed gun was paired with
- **THEN** the seat stays on its printed collar at both detail levels and the collision is listed

#### Scenario: Two prints fit a mech

- **WHEN** one print fails its section or registration check and another passes both
- **THEN** the second is used, however many of its guns lack a place

#### Scenario: A gun runs through a printed tool or hand

- **WHEN** a gun crosses a blade, drill or hand that is part of its own print and named in `scripts/miniatures/gallery/printedParts.ts`
- **THEN** it is a collision and is listed

### Requirement: Table tubes in printed launcher bays

A printed launcher bay is body armor and keeps its size. The openings of a launcher in it SHALL come from the size table for the weapon and weight class: one tube size for LRM-type racks, one for SRM-type racks, and for a one-round launcher (Thunderbolt, Narc, grenade launcher) its module's own opening at the gun factor. The openings SHALL NOT be fitted to the bay; a bay too small for them is overflowed, and the frame of a one-tube face grows with its tube so that no bar crosses it. A rack SHALL keep its opening count and any prescribed rows or columns.

A few small tubes spread over a large bay read as rivets, and a small bay hides what stands in it. A points file MAY therefore give a bay a `launcherFace`, without moving the seat: a launcher with up to `most` tubes then has a framed face of its own in front of the bay, around `center` and upright on the mech. Its frame SHALL be as large as the front of that launcher's box on every other seat, and the bay behind it SHALL be closed with the artist's plate. A five-tube LRM on a torso keeps its one row, in a frame which fits the row. `foot` is the flat part of the bay which carries the frame: a smaller frame lies on it, a larger one stands on a bracket which starts there. Larger racks, guns and the empty bay SHALL look as they did. The Orion has one on both left torso bays: for up to 10 tubes on the upper one, whose full racks of 15 and more keep the artist's rows, and for every launcher on the lower one.

#### Scenario: A small rack on a large bay

- **WHEN** an SRM 6 or an LRM 5 takes the upper left torso bay of an Orion, on a stock or a custom build
- **THEN** its tubes SHALL stand in level rows in the middle of the plate, in one frame

#### Scenario: The same rack in two bays

- **WHEN** the same launcher sits in bays of different sizes on mechs of one weight class
- **THEN** its openings SHALL have the same clear width on the battle map

#### Scenario: A bay too small for the rack

- **WHEN** the table tubes do not fit inside the printed bay
- **THEN** the tubes SHALL keep their size and spread past the bay

### Requirement: Cover plate over a cut face

Where the drawn gun is clearly thinner than the printed barrel, the flat cut face of the body SHALL be closed with a plate in the shape of that face, not a rectangle. The face SHALL be measured once, offline, from the body's own triangles and stored with the seat: the flat face through the point where the barrel met the body, about the barrel's axis and size. Where no such face can be told apart from the armor around it, there SHALL be no plate. The plate belongs to the seat's section and SHALL disappear with it. It SHALL NOT change the size of any gun. No plate is drawn for a launcher, for a gun about as thick as the printed one, or for a seat without a measured barrel, and a moved seat keeps no plate from its old place.

#### Scenario: A thin gun in a thick printed barrel

- **WHEN** a measured seat with a stored face takes a gun clearly thinner than the printed one
- **THEN** a plate with that face's outline SHALL close it, and it SHALL go when the section is lost

#### Scenario: Nothing to cover

- **WHEN** the gun is about as thick as the printed barrel, or no cut face lies under the barrel
- **THEN** no plate SHALL be drawn

### Requirement: Longer heel behind a hanging gun back

The back of a drawn stock gun hangs where one of its corners stands more than 0.5 body units in front of the armor of its own motion group, or has no such armor behind it. Where one heel of at most 1.2 body units, of which the last 0.05 lie inside the armor, carries every stock gun of the seat into the armor and changes no other check (clearance of the probe, custom and stock loadouts, and the sections), the seat SHALL store that depth: how far to carry the back face, in its own outline, straight into the armor. The depth SHALL be measured once, offline, at each detail level, on the final seats. It SHALL NOT choose or move a seat, and one level SHALL NOT take the depth of the other. A depth from a points file is kept. What is not closed so SHALL be listed, with how far it hangs, in `scripts/miniatures/mounts/hangingGuns.json`: one line per body, seat and gun, at the worst of its variants and detail levels, the worst first. The distance goes straight back to the armor or, where there is none behind, to the nearest armor. The weapon size check SHALL fail on a hanging gun of a gallery record which is not in that list and on a listed one which hangs farther than its line says. It SHALL NOT fail on one which hangs less. A hanging back SHALL NOT keep a variant from being clear, a body out of a pack or a fitting off its variant.

A gun which takes the length of a lens is a loose plate wherever a gap shows behind it. It SHALL get its heel for any gap, in a trial build too, and where a gap stays at either detail level it SHALL pass over the lens at both. Two guns on one seat get no heel. The check does not cover the artist's cut-out guns, the guns a hand fit holds, the body another print lends with a shield, or a printed bay with a leaning plate, which has no flat back. The heel is a support, not a part of the gun: it SHALL NOT change the gun's size or place, it belongs to the seat's section and disappears with it, and a moved seat keeps no depth from its old place.

#### Scenario: A gun wider than the plate

- **WHEN** a seat stores a heel depth and holds the stock gun it was measured with
- **THEN** every corner of the back of what is drawn there SHALL lie inside the armor, and the heel SHALL NOT come out elsewhere on the body or reach past the gun's outline

#### Scenario: A heel would be too long

- **WHEN** a back corner has no armor within 1.15 body units behind it, so that its heel would be longer than 1.2
- **THEN** the seat SHALL get no heel and the gun SHALL be listed with its distance

#### Scenario: A gun hangs which the list does not allow

- **WHEN** a gallery record holds a hanging gun without a line, or farther out than its line
- **THEN** the weapon size check SHALL fail and SHALL name the body, variant, gun, seat and distance

#### Scenario: A gun as short as a lens does not rest on the armor

- **WHEN** no heel closes the gap behind a gun of a lens's length at one detail level
- **THEN** that gun SHALL take its next length at both levels

#### Scenario: A custom gun meets a lens it was not measured with

- **WHEN** a custom loadout puts a weapon on a seat which does not name that weapon for the lens of its twin
- **THEN** the gun SHALL keep the length it has without that lens

### Requirement: Size rules keep the viewer boundary and approved pack files

Sizes, connection points and left-off guns SHALL be worked out only for loadouts the viewer may see; a battle SHALL learn nothing about a hidden loadout from them. These rules apply to what the custom assembler and the gallery preparation draw. They do not re-make the approved mount files or gallery prints of the installed pack. Today's mount pack (manifest version 1) has no bare bodies, so the game assembles no mech from it: a released stock unit shows the same file intact and damaged, and a custom build draws the print. A pack with bare bodies would change a stock unit's drawing the moment it loses a section; whoever installs one has to decide that first.

#### Scenario: A hidden custom design

- **WHEN** a unit's loadout is not disclosed to the viewer
- **THEN** no model SHALL be assembled from it and no left-off gun SHALL be reported for it

#### Scenario: A released stock unit with today's pack

- **WHEN** a released stock unit is shown intact or after a section loss with the version 1 mount pack
- **THEN** the game SHALL draw both from the same installed pack file

### Requirement: A gallery body in a pack draws every build

A mount pack (manifest version 2) MAY hold a gallery body without any prepared mount. Its entry SHALL say `points: true` and name no piece libraries, and each of its two bare GLBs SHALL carry the connection points measured at that detail level. The game SHALL refuse a file whose points are missing, invalid or those of another print, and SHALL then show what it shows without the body.

With such a body installed the battle map and the Workshop SHALL draw a stock version from its disclosed loadout on the bare body, intact and damaged alike. A version with an artist print of its own SHALL keep that print while intact, and a print or mount the player chose SHALL be kept. Custom builds SHALL use the same body. The pack command SHALL leave out a body with a stock gun the game cannot draw from the points alone.

#### Scenario: A stock version without its own print

- **WHEN** the pack holds the Orion body and an ON1-M with a disclosed loadout is shown
- **THEN** its guns SHALL be drawn on the bare body at their table sizes, and none of the ON1-K print's guns SHALL be shown

#### Scenario: The version the artist printed

- **WHEN** an intact ON1-K is shown with the same pack
- **THEN** the artist's print SHALL be drawn

## Fitted Weapons On Unarmed Bodies

The bodies which MekStation models itself have no guns. Their weapons are models of their own, and the [weapon manifest](../public/miniature-weapons/manifest.json) lists the weapon shapes and the bodies with connection points. The points of each body are in a [file of their own](../src/components/gameplay/miniatureSwaps/points/index.ts). A body without points keeps showing no guns. The model pack carries the files of all shapes in one bundle, and the [models repository](https://github.com/SwiggitySwerve/MekStation-miniatures) holds their sources. A change of the points alone needs no new pack; a new or changed shape does.

- **When.** Automatic shows an unarmed body with points together with the design's weapons. A model the player chose is shown as it is, so the body chosen by hand has no guns. [One rule](../src/components/gameplay/miniatureSwaps/fittedBody.ts) serves the Workshop, the customizer and both battle views.
- **Loading.** The points grow with every body, so the game [loads only those of the bodies it draws](../src/components/gameplay/miniatureSwaps/fitter.ts), each once. The shapes and the code which uses them come with the first such body. A page which only names a miniature loads none of this. It reads the [list of bodies with points](../src/components/gameplay/miniatureSwaps/armedBodies.json), which has to name the bodies of the manifest in the same order, as the list of files does. If the points of a body do not load, that body shows no guns, as with a missing weapon file, and the others keep theirs.
- **Customizer armor.** The [preview](../src/components/gameplay/miniatureWorkshop/editorBody.ts) uses the original stock design's Automatic body when the canonical BattleMech ID is unique and the live chassis, weight and configuration still match. Renaming a design preserves that identity. Duplicate clears it. A missing or incompatible identity uses the current frame's representative body. A frame without a match shows the unavailable notice. The unsaved loadout supplies the weapons in every case.
- **Which weapons.** Only those of the loadout, each in its own location and facing. The customizer follows the unsaved loadout. In battle the loadout is the weapon list the viewer was shown. Without that list there is no model, and the stock record never adds a weapon. The Workshop names the weapons which have no place on the body.
- **All or none.** If the file of one weapon is missing or damaged, the design shows what it shows without these weapons: the bare body. A warning goes to the log, and the Workshop says so and offers **Retry Weapons**. A file which is not there is asked for once, until a retry or until the desktop app has fetched its models.
- **Fitting order.** Larger weapons get first choice of a point. The [usual frontal area](../src/components/gameplay/miniatureSwaps/weaponFaces.ts) of a style is the median of its shapes’ frontal areas, taking the higher middle area for an even count. The Small Pulse Laser uses its full-size sidecar model as the size reference when available. The fitter tries full-size lasers first and uses compact deck or cheek housings when they allow more weapons to fit. Players can still choose a compact shape on a full-size port if it clears the other weapons.
- **Crowded swaps.** The [fitter](../src/components/gameplay/miniatureSwaps/fitWeapons.ts) tries ordinary points first. If a gun is missing, it tries empty reserve points, then other housings and points in the same location and facing. Each search tries up to 64 alternatives. A retry must add a gun and keep every visible weapon.
- **Housing choices.** A reserve built for a single housing can fill a gap while costing the player a choice. In that case the fitter also tries the final search on ordinary points. It prefers a complete ordinary layout only when every such weapon gains a choice and all other weapons keep their options. It compares the default layouts before applying a player's saved choices.
- **Checking coverage.** Run the [model tools](https://github.com/SwiggitySwerve/MekStation-miniatures/tree/main/weapons/points#check-swaps-on-every-stock-variant) with `--all-variants`. Check the complete loadout count as well as the replacement count. Each trial changes one stock weapon. A complete preview says which weapons are visible. It does not establish construction legality or mesh clearance.
- **Lost sections.** The body is cut with its own cuts, and the weapons of a lost location go with it, together with all that hangs on it. The loaded surfaces are kept, so a later loss loads nothing.
- **Movement.** A weapon turns with the torso. A weapon on a leg stays with the legs.
- **Shapes.** Under **Weapon Shapes** the player can choose another shape for a weapon of a stock design. The choice belongs to this device. It is never saved in a unit, a session or a replay, and it changes no equipment. Every weapon gets its point with the usual shapes first, so a choice changes that weapon and no other. A shape which would run into a neighbor is not offered. Custom designs use the usual shapes.

## Artist bodies: section cuts and weapon swaps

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
2. It SHALL mount only non-omitted exterior weapons onto non-omitted `PRIMARY` seat hardpoints matching the drawing location and facing (using the declared housing for a split weapon and falling back to front seats in the same location when no rear seat exists), skipping `ALTERNATE` and `CLEAR_ONLY` seats so co-located seats never double-stack.
3. A seat SHALL hold one weapon unless a reviewed pair or bank holds every gun at full size. Every weapon SHALL have the one size of its kind and the weight class of the mech, with a physical connection to the correct pose group, either directly or through a mounting plate or saddle. Recessed seats SHALL keep their muzzles outside the retained housing. A weapon without a point SHALL be left off and named. The rules for sizes, extra and moved points and left-off weapons are in the [gallery part above](#gallery-bodies-connection-points-gun-size-and-length-extra-points-loss-cuts).
4. Any unoccupied seat carrying an `emptyCover` specification SHALL receive a flush cover plate so stripped artist bodies leave no open holes when weapons are removed.
5. A retained launcher housing SHALL use its own reviewed opening, forward depth and rest frame. Missile swaps SHALL replace the face with the correct number of bores at the table tube size. A gun or an empty port SHALL use a backing plate that reaches the housing. All hardware SHALL disappear with its seat.

#### Scenario: The same launcher fits different artist housings

- **GIVEN** the Catapult C1 arm pods and the Panther center torso housing
- **WHEN** a custom loadout puts an LRM on either model at board or studio detail
- **THEN** the face SHALL remain flush with the housing, with the rack's full number of bores at the table tube size for the mech's weight class
- **AND** a rack too large for the opening SHALL spread past it instead of shrinking

#### Scenario: A second weapon has no point of its own

- **GIVEN** a body location with one seat, no extra point and no reviewed pair or bank
- **WHEN** the loadout puts two lasers on that location
- **THEN** one laser SHALL be drawn at full size, clear of any printed collar, and the other SHALL be left off and named

#### Scenario: Custom non-stock loadout mounts on real artist bare body

- **GIVEN** a prepared bare body and a custom non-stock loadout with mixed weapon families
- **WHEN** `assembleCustomMount` runs
- **THEN** every exterior weapon with a point SHALL be sculpted and seated at an eligible `PRIMARY` hardpoint, every other one SHALL be named as left off, and there SHALL be zero blocky procedural chassis parts

#### Scenario: Co-located alternate seats never double-stack

- **GIVEN** a chassis hardpoint table with `PRIMARY` and `ALTERNATE` seats sharing one coordinate (such as Panther `right-forearm` and `right-forearm-turned`)
- **WHEN** `assembleCustomMount` mounts two Right Arm weapons
- **THEN** the `ALTERNATE` seat SHALL NOT be selected as a second slot, and the second weapon SHALL take an extra point, reviewed pair or bank of that location, or be left off and named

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

### Requirement: Retirement Of Blocky Procedural BattleMech Fallbacks

The application SHALL NOT fall back to blocky procedural BattleMech builders (`buildSculpture`, or Orbit 3D `BIPED`/`SHOULDER_PODS` box robots) when rendering battle units, Workshop cards, or Customizer previews. The `'fitted'` appearance choice SHALL be removed from preferences, the catalog, and appearance selectors; any legacy stored `'fitted'` choice SHALL be ignored and treated as Automatic.

When no artist model is available for a BattleMech (no gallery body, model files unavailable, or withheld under fog of war):

- Tabletop SVG SHALL render a clean non-miniature tactical base token (`TabletopMechBase`).
- Orbit 3D SHALL render a clean low-profile team-tinted tactical marker (`TACTICAL_MECH`) without box-robot limbs or torso.
- Customizer 3D preview (`EditedMiniature`) SHALL render the chassis's real artist model (with live custom hot-swap when a prepared bare body is available) or a clean unavailable notice when no artist model exists.

#### Scenario: Legacy fitted preference falls back to Automatic

- **GIVEN** browser storage contains a legacy `'fitted'` choice for a stock design
- **WHEN** miniature preferences load
- **THEN** the `'fitted'` entry SHALL be discarded and the design SHALL follow Automatic

#### Scenario: Missing artist model renders clean tactical token

- **GIVEN** a visible BattleMech whose chassis has no installed artist model
- **WHEN** Tabletop SVG and Orbit 3D render that unit
- **THEN** Tabletop SHALL render `TabletopMechBase`
- **AND** Orbit 3D SHALL render the clean `TACTICAL_MECH` marker without `BIPED` box-robot parts
