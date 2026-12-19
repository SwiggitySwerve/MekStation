## Why

After inspecting the six-case visual proof screenshots on 19 December 2026, the owner ruled:

- "Kill all the old fallbacks, they will never be used."
- "Prove cases on the actual models."

Under `chassis-hardpoint-hierarchy-and-hotswap` Decision 5, a damaged artist model or a custom non-stock BattleMech fell back to the blocky procedural sculpture (`buildSculpture` / `buildMechModel`). When a unit lost its first limb in battle, its appearance abruptly snapped from a detailed artist sculpture to a boxy generic robot, and any unit without an artist print drew a blocky kit robot in Tabletop SVG and Orbit 3D.

Every piece needed to perform both custom weapon hot-swap and anatomical section destruction directly on the real artist meshes already exists in the repository:

1. All 12 weapon sculptors in `scripts/miniatures/mounts/weapons/` are 100% browser-safe and use the client `Sculpt` class.
2. The three approved prepared bare bodies (`panther-alley-cat-1`, `wasp-wsp-1l`, `catapult-cplt-c1`) have clean welded limb shells and known body-space extents identical across `board` and `studio` levels.
3. Both Tabletop (`TabletopMechBase`) and Orbit (`CONTACT`-family plinth markers) already have clean non-miniature tactical token representations.

## What Changes

- **Real artist body section segmentation & cross-section capping (`miniatureHierarchy/planarClip.ts`, `bodySegmentation.ts`).** Segment real artist meshes (`IMiniatureSurface[]`) by `SectionId` via two modes: welded-shell removal (`REMOVE_SHELLS`) for separate limb/pod/foot/head shells without gouging overlapping torso bounds, and planar half-space clipping with smooth-normal interpolation and flat `MechPartMaterial.Frame` caps (`CLIP_AND_CAP`) for fused meshes. Intact meshes (`omitted.length === 0`) return the exact input reference with zero work, keeping all 84/84 approved mount digests untouched. Gallery biped prints without calibrated cuts use deterministic bounding-box-derived cuts.
- **Calibrated per-chassis section cuts and custom seats (`bodyCuts.json` -> `preparedHardpoints.json`).** Author calibrated anatomical cuts, seat roles (`PRIMARY | ALTERNATE | CLEAR_ONLY`), empty-seat covers, and custom-only seat frames for Panther, Wasp, and Catapult C1 in `scripts/miniatures/mounts/bodyCuts.json`, ingested by `hardpoints.ts --check` into `preparedHardpoints.json` without touching `bodies/*.json` or existing approvals.
- **Single-owner client weapon sculptors & runtime custom loadout hot-swap (`miniatureAssets/weapons/*`, `weaponGeometry.ts`, `weaponStyle.ts`, `assembleCustomMount.ts`).** Move all 12 weapon sculptors into `src/components/gameplay/miniatureAssets/weapons/` (re-exported by `scripts/miniatures/mounts/weapons/`), move `sculpt`/`surfaces`/`transform` into `weaponGeometry.ts` with `transformByFrame`, map any exterior BattleTech weapon deterministically to one of the 122 `MODULE_STYLES`, and assemble arbitrary custom loadouts onto real artist bare bodies with empty-seat covers and deterministic multi-weapon fan-out.
- **Retire all blocky procedural BattleMech fallbacks.** Remove `'fitted'` appearance mode from preferences, catalog, and selectors; remove `buildSculpture` fallback from `loadBattleParts.ts` (routing damaged artist models and custom loadouts through real artist segmentation / hot-swap); remove `buildMechModel` fallback from `TabletopMech.tsx`, `TabletopLabels.modelBounds.tsx`, `Sculpt.tsx`, and `MiniatureWorkshopPage.tsx`; replace `BIPED`/`SHOULDER_PODS` box robots in `BattleView3D.parts.ts` with a clean team-tinted tactical marker (`TACTICAL_MECH`); wire `EditedMiniature.tsx` (Customizer preview) to real artist models / live hot-swap with a clean unavailable state when no artist model exists.
- **Real-artist 6-case visual proof.** Prove all 6 cases (stock prepared hot-swap, custom non-stock hot-swap, multi-family swap & removal, side-torso cascade, distal limb/hand/foot loss, and disclosure privacy/fallback) on the real artist models with zero blocky robots.

## Non-goals

- Publishing `pack-3`, editing `config/miniature-packs.json`, or modifying committed `public/miniatures/manifest.json` or `public/miniature-mounts/manifest.json`. Pack-3 remains held for the owner's explicit release approval.
- Deleting `miniatureWorkshop/sculpture/{sculpt,surface,mesh}.ts` or `miniatureWorkshop/loadout/{mountStyle,types}.ts` — those pure math/style modules are shared by the moved weapon sculptors (`Sculpt`) and `weaponStyle.ts` (`mountStyle`).
- OmniMechs, quads, tripods, LAMs, or non-biped section cuts.
- Changes to combat rules, sessions, saves, replays, digests, or multiplayer protocol (AGENTS.md invariants 7–8).
- Modifying `scripts/miniatures/mounts/bodies/*.json` or regenerating any approved digests.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `unit-sprite-system`: adds real artist mesh section segmentation and capping, runtime custom loadout hot-swap on artist bare bodies, calibrated body cuts and custom seats, and retires blocky procedural BattleMech fallbacks and the `'fitted'` appearance option.
- `tactical-map-interface`: modifies `Disclosed Section Loss On Battle Miniatures` so damaged artist models segment their real artist mesh instead of falling back to a procedural sculpture, and units without an artist model render as clean non-miniature tactical tokens in Tabletop and Orbit.

## Impact

- New: `src/components/gameplay/miniatureHierarchy/{planarClip,bodySegmentation}.ts`, `src/components/gameplay/miniatureAssets/weapons/*`, `src/components/gameplay/miniatureAssets/{weaponGeometry,weaponStyle,assembleCustomMount}.ts`, `scripts/miniatures/mounts/bodyCuts.json`, `scripts/miniatures/__tests__/bodySegmentation.test.ts`.
- Changed: `miniatureHierarchy/hardpoints.ts`, `miniatureHierarchy/data/preparedHardpoints.json`, `miniatureAssets/{load,catalog,preferences}.ts`, `miniatureAssets/AppearanceSelect.tsx`, `battleMiniatures/{loadBattleParts,BattleMiniatures}.ts(x)`, `tabletop/{TabletopMech,TabletopLabels.modelBounds}.tsx`, `BattleView3D/{BattleView3D.parts,BattleView3D.units}.ts(x)`, `miniatureWorkshop/{MountUse,Sculpt,ModelComparison,EditedMiniature}.tsx`, `pages-modules/gameplay/MiniatureWorkshopPage.tsx`, `scripts/miniatures/mounts/{trimCap,geometry,hardpoints}.ts`, `scripts/miniatures/mounts/weapons/{index,guns,racks,layout}.ts`.
- Updated/retired tests referencing blocky procedural fallbacks or `'fitted'`.
- Temporal availability, tech base, rules level, weight, and critical slots: not applicable (presentation-only change; no equipment rules altered).
