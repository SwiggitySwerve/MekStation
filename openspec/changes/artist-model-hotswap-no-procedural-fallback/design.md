## Context

On 19 December 2026, after inspecting the six-case visual proof screenshots from `chassis-hardpoint-hierarchy-and-hotswap` (`main` @ `2ad2700f76`), the owner ruled:

- "Kill all the old fallbacks, they will never be used."
- "Prove cases on the actual models."
- Hold `pack-3` and `config/miniature-packs.json`.

Codebase measurements on `origin/main` (`2ad2700f76`):

1. **Real artist bare bodies (`minis-ship` pack-2, identical body coordinates across `board` and `studio`, matching `seat.rest.origin`):**
   - **Panther (`panther-alley-cat-1`):** `lower` Z=[0.0, 31.7], `upper` Z=[25.5, 47.5] (hanging R arm dips to Z=25.5; waist at Z=31.7). Welded shells (`studio`): `lower` has 5 clean shells (pelvis `X=[-4.4,4.4], Z=[20.0,31.7]`; L/R legs `|X|=[2.9..10.2], Z=[1.7,30.3]`; L/R feet `Z=[0.0,4.1]`); `upper` has 3 shells (fused torso+head `X=[-7.6,7.5], Z=[29.6,47.5]`; L arm `X=[-16.6,-4.9], Y=[-6.5,13.8], Z=[30.1,44.8]`; R arm `X=[5.0,16.7], Z=[25.5,44.8]`).
   - **Wasp (`wasp-wsp-1l`):** `lower` Z=[0.0, 28.3], `upper` Z=[23.6, 46.0] (hanging L arm dips to Z=23.6). Welded shells: `lower` has 12 shells (pelvis `X=[-3.1,3.9]`, L/R thigh, shin, foot all separate); `upper` has 16 shells (fused torso `X=[-7.8,8.5], Z=[28.3,41.4]`; separate head `X=[-2.7,3.0], Z=[38.1,46.0]`; separate L forearm/upper/shoulder and R upper/shoulder).
   - **Catapult C1 (`catapult-cplt-c1`):** `lower` Z=[0.0, 22.2] (asymmetric stride `X=[-20.3,16.6], Y=[-10.9,23.3]`), `upper` Z=[22.2, 50.5]. Welded shells: `lower` has 38 shells (pelvis `X=[-6.3,6.2]`, L leg `X<=-3.7`, R leg `X>=3.8`); `upper` has 33 shells (fused hull+nose cockpit `X=[-9.8,9.8], Y=[-8.9,20.8], Z=[22.3,36.9]`; separate L/R arm pods `|X|=[7.3..21.7], Z=[25.0,50.5]`).
2. **Weapon sculptors (`scripts/miniatures/mounts/weapons/`):** all 12 files import only `miniatureWorkshop/sculpture/sculpt`, `tabletop/mechMeshGround` (`V3` type), and sibling `./` files — zero Node, fs, crypto, Three.js, or server imports.
3. **Existing trim/cap math (`scripts/miniatures/mounts/trimCap.ts`):** `planeFrame`, `loopArea`, and `liveEdges` are pure math (only `cross` imported from `contract.ts`, already moved to `miniatureHierarchy/frames.ts`), while `capLoops` uses Three.js `ShapeUtils`. Moving pure, Three-free planar clip & ear-clipping cap math into `src/components/gameplay/miniatureHierarchy/planarClip.ts` keeps client miniature modules Three-free while letting `trimCap.ts` reuse `planeFrame`, `loopArea`, and `liveEdges` (AGENTS.md invariant 1).
4. **Existing clean non-miniature tokens:** Tabletop SVG already uses `<TabletopMechBase>` (team-tinted plinth + selection ring + heading wedge) and `neutral` puck for fogged contacts (`TabletopMech.tsx:81-102, 188-202`). Orbit 3D already uses `CONTACT` (2-piece faceless plinth+beacon, `BattleView3D.parts.ts:50-54`) for withheld contacts.

## Goals / Non-Goals

Goals:

- Zero blocky procedural BattleMech robots rendered anywhere in battle, Workshop, or Customizer fallback paths.
- Real artist meshes lose disclosed destroyed sections (head, side torsos, arms, forearms, hands, legs, shins, feet) cleanly with flat `MechPartMaterial.Frame` cross-section caps, without altering intact 84/84 mount digests.
- Any disclosed BattleTech weapon loadout (stock, custom, cross-family swap, or empty after weapon removal) mounts dynamically onto a chassis's real artist bare body using the single-owner moved weapon sculptors.
- Units without an artist model, units whose artist model cannot load, and fogged/withheld contacts render as clean non-miniature tactical tokens.

Non-goals are listed in `proposal.md`.

## Decisions

### 1. Two-mode group-scoped section segmentation on real artist meshes

Limb shells overlap torso AABBs in X (Panther arms `|X|=[4.9..16.7]` vs torso `|X|<=7.6`; Catapult pods `|X|=[7.3..21.7]` vs hull `|X|<=9.8`), and hanging arms in `upper` dip below the waist (`Z=23.6` on Wasp, `25.5` on Panther). Every `ISectionCut` therefore specifies:

- `group: MechPartGroup` (`Lower` or `Upper`) — leg cuts never clip hanging arms and vice versa.
- `mode: SectionCutMode`:
  - `REMOVE_SHELLS`: welds vertices by exact float32 position within `group`, partitions into connected triangle shells, and drops every shell whose centroid (and optional `bounds` intersection) lies on the removal side of `plane`. Drops whole arms, pods, heads, legs, and feet cleanly with zero torso gouging.
  - `CLIP_AND_CAP`: clips triangles in `group` (within optional `bounds`) against `plane`, linearly interpolating both positions and smooth normals across crossing edges, tracing closed boundary loops via `planarClip.ts` (gracefully skipping open contours on decimated meshes), and emitting flat `MechPartMaterial.Frame` cap triangles facing `plane.normal`.

Intact fast path: when `omitted.length === 0`, `segmentBodySurfaces` returns the input `IMiniatureSurface[]` **by exact reference** with zero work, preserving all 84/84 approved digests byte for byte.

For any biped gallery artist print without calibrated `sectionCuts`, `defaultBipedSectionCuts(surfaces)` derives deterministic `CLIP_AND_CAP` planes from the `lower` and `upper` surface bounding boxes so all 173 gallery biped bodies support disclosed section loss immediately. Calibrated `table.sectionCuts` always take precedence.

### 2. Zero churn to `bodies/*.json` — calibrated cuts and custom seats live in `bodyCuts.json`

`scripts/miniatures/mounts/bodies/*.json` and their approvals remain byte-identical (invariant 8). Per-body `sectionCuts`, seat roles (`PRIMARY | ALTERNATE | CLEAR_ONLY`), empty-seat covers (`IEmptyCoverSpec`), and reviewed `customSeats` for locations absent from stock recipes (Panther `LA/RT/HD/LL/RL`, Wasp `LA/CT/HD/RL`, Catapult `HD/LL/RL`) are authored in `scripts/miniatures/mounts/bodyCuts.json`. `scripts/miniatures/mounts/hardpoints.ts` ingests `bodyCuts.json` alongside `seatSections.json` and emits `src/components/gameplay/miniatureHierarchy/data/preparedHardpoints.json`. Offline `--check` validates every approved body (`approvals.length > 0`) has calibrated `sectionCuts`, finite unit normals, non-degenerate bounds, and zero drift. Real-mesh cut verification runs in a model-gated Jest suite (`describeWithModels`).

### 3. Single-owner browser-safe weapon sculptors and runtime custom hot-swap

All 12 files under `scripts/miniatures/mounts/weapons/` move verbatim into `src/components/gameplay/miniatureAssets/weapons/` with zero float32 order changes (84/84 parity stays bitwise identical). Thin re-exports remain in `scripts/miniatures/mounts/weapons/{index,guns,racks,layout}.ts` (the exact 4 paths imported by `scripts/miniatures/**`).

`MountLevel`, `LEVELS`, `SCULPT_DETAIL`, `sculpt`, `surfaces`, and `transform` move verbatim from `scripts/miniatures/mounts/geometry.ts` into `src/components/gameplay/miniatureAssets/weaponGeometry.ts` (re-exported by `geometry.ts`, invariant 1), plus `transformByFrame(surfaces, frame)` using `applyFrame`/`rotateDirection` from `miniatureHierarchy/frames.ts`.

`weaponStyle.ts` uses `mountStyle` (`miniatureWorkshop/loadout/mountStyle.ts`, invariant 1) to map any exterior BattleTech weapon deterministically to one of the 122 `MODULE_STYLES` via a fixed fallback ladder (`exact -> drop variant -> nearest rating -> drop rating -> nearest size in family`). Internal/non-weapon items return `undefined`.

`assembleCustomMount.ts` mounts any disclosed loadout onto a real artist bare body:
- Segments bare body surfaces first when `omittedSections` is non-empty.
- Considers only `anchor.kind === SEAT`, `(role ?? PRIMARY) === PRIMARY`, and `!hardpointOmitted(hp, omittedSections)` seats.
- Skips weapons whose `effectiveSection(undefined, location)` is omitted or whose `weaponStyle` is `undefined`.
- Assigns weapons by location and facing, one gun per connection point. Two guns share a point only in a reviewed pair that fits both at full size. When the ordinary seats of a location and facing are full, an extra point takes the next gun. A rear weapon may use a front seat in the same location when there is no rear seat or free rear extra point. A gun without a point is left off and reported.
- Fits the hardware in seat coordinates before applying the rest frame. The generator takes a pod's largest directly compatible face from its reviewed carriers and the forearm saddle from the seat fixture. Missile racks replace the existing pod face. A backing plate connects other weapons to the recessed wall. These changes affect custom assemblies only.
- Draws every gun at the one size of its weight class ([requirements](../automate-gallery-hardpoints/specs/unit-sprite-system/spec.md)); the opening and the number of guns never change it. In a reviewed pair a shared plate bridges narrower breeches on curved armor. The `collarFronts` entries in `bodyCuts.json` place it at the measured collar depth when the original plug is recessed. The real-mesh tests check separate weapons against their support and the correct moving group at both detail levels.
- For any unoccupied seat with `emptyCover`, sculpts a flush cover plate at `seat.rest` so stripped bodies (`wasp` `right-elbow`, `catapult` `left-pod`/`right-pod`) never display open holes on weapon removal.

### 4. Routing damaged & custom units on pack-2 (v1) AND pack-3 (v2) with zero blocky fallbacks

- **Intact stock unit with approved mount:** uses `loadModel` (exact 84/84 `surfaceHashes` path, unchanged).
- **Damaged stock unit (`omitted.length > 0`):**
  - If a v2 bare body is present (`mountBodyForBase(baseId)`) and a prepared table exists: loads bare body surfaces via `loadBodySurfaces` and runs `assembleCustomMount` with `omittedSections`.
  - Else (current v1 pack-2): loads the accepted approved mount or gallery artist print's raw surfaces via `loadAssetSurfaces`, runs `segmentBodySurfaces(surfaces, omitted, table?.sectionCuts)`, and returns `partsFromSurfaces(asset.id, segmented)`! Every real artist mount and gallery print loses blown-off limbs right now on pack-2.
- **Custom non-stock loadout (`request.custom`):**
  - Resolves chassis gallery body via `modelBody` / `chassis` match.
  - If a v2 bare body + `PREPARED_HARDPOINTS` table exist: loads bare body surfaces via `loadBodySurfaces` and runs `assembleCustomMount` (custom weapons + optional `omittedSections`).
  - Else if a gallery default artist print exists (v1 pack-2): loads gallery artist print surfaces via `loadAssetSurfaces`, segments if `omitted.length > 0`, and returns `partsFromSurfaces(asset.id, surfaces)` — never stacking custom weapons on top of unstripped baked print weapons, and never falling back to a blocky robot.
- **No artist model / fetch unavailable / withheld contact:** `loadBattleParts` returns `undefined` (zero `buildSculpture` calls).
  - **Tabletop SVG (`TabletopMech.tsx`):** renders `<TabletopMechBase>` (team-tinted plinth + selection ring + crisp tactical heading chevron on the base; `neutral` dashed puck for fogged contacts). Zero `buildMechModel` / `projectMechModel` calls. `TabletopLabels.modelBounds.tsx` uses a fixed tactical-base headroom offset when `fitted` is absent.
  - **Orbit 3D (`BattleView3D.parts.ts`):** deletes `BIPED` and `SHOULDER_PODS` box robots; returns `TACTICAL_MECH` (clean low-profile team-tinted plinth + directional wedge/beacon in the same visual family as `CONTACT`) for `shape === 'mech'` without an artist sculpt.
- **`'fitted'` mode retired:** removed from `preferences.ts`, `catalog.ts`, `AppearanceSelect.tsx`, and `MountUse.tsx`. Any legacy `'fitted'` entry in `localStorage` is dropped on read and falls back to Automatic.
- **Workshop & Customizer (`Sculpt.tsx`, `ModelComparison.tsx`, `EditedMiniature.tsx`, `MiniatureWorkshopPage.tsx`):** zero `buildMechModel` / `buildSculpture` fallbacks. `EditedMiniature.tsx` renders the real artist model (with live `assembleCustomMount` when a bare body + table is available, or the gallery artist print otherwise) and shows a clean unavailable notice when no artist model is available. Shared pure primitives (`miniatureWorkshop/sculpture/{sculpt,surface,mesh}.ts` and `miniatureWorkshop/loadout/{mountStyle,types}.ts`) are preserved for `weapons/*` and `weaponStyle.ts`.

### 5. Supersession of `chassis-hardpoint-hierarchy-and-hotswap` Decision 5

This change explicitly supersedes `chassis-hardpoint-hierarchy-and-hotswap` Decision 5 ("Prints and mounts with a disclosed loss fall back to the procedural body") and `roll-out-prepared-weapon-mounts` procedural fallback wording, per the owner's 19 December 2026 ruling.

### 6. Loss cuts fitted to released prints

Prints without a prepared table end their default boxes inside the hull, so most lost heads, arms and legs stay open. A third source of cuts fills that gap without touching `bodies/*.json` or the pack:

- Order: the table's `sectionCuts`, then the print's fitted cuts, then `defaultBipedSectionCuts`. A table without cuts does not block a fit.
- The boxes are fitted offline and written into `miniatureHierarchy/data/fittedLossCuts.json`, which loads with the battle loader chunk.
- Each entry names its board mesh. Another mesh means default cuts, so a re-minted pack never gets boxes of the old shape.
- What a measure or a look rejected is listed in `scripts/miniatures/fittedLossCutsRejected.json`, so that naming a batch cannot ship it.

## Contract (frozen)

All paths are relative to the repository root. Interfaces use the `I` prefix; enums use PascalCase names and UPPER_SNAKE_CASE values. Every new file carries an `@spec` link to this change's delta.

### A. `WS-A` (`hierarchy-dev`): Planar clip, body segmentation & hardpoint schema extensions

#### `src/components/gameplay/miniatureHierarchy/hardpoints.ts` (extensions)

```ts
export enum SeatRole {
  PRIMARY = 'primary',
  ALTERNATE = 'alternate',
  CLEAR_ONLY = 'clear-only',
}

export enum SectionCutMode {
  REMOVE_SHELLS = 'remove-shells',
  CLIP_AND_CAP = 'clip-and-cap',
}

export interface ISectionCutPlane {
  readonly point: FrameVec3;
  /** Points toward the geometry to remove (unit length in canonical data). */
  readonly normal: FrameVec3;
}

export interface ISectionCutBounds {
  readonly lo: FrameVec3;
  readonly hi: FrameVec3;
}

export interface ISectionCut {
  readonly section: SectionId;
  readonly group: MechPartGroup;
  readonly mode: SectionCutMode;
  readonly plane: ISectionCutPlane;
  readonly bounds?: ISectionCutBounds;
}

export interface IEmptyCoverSpec {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly material?: MechPartMaterial;
}

// IHardpoint gains optional fields:
//   readonly role?: SeatRole;           // defaults to SeatRole.PRIMARY
//   readonly customOnly?: boolean;      // true for reviewed seats authored in bodyCuts.json
//   readonly emptyCover?: IEmptyCoverSpec;
//
// IChassisHardpointTable gains optional field:
//   readonly sectionCuts?: readonly ISectionCut[];
```

`hardpointTableErrors` validates every optional `role`, `emptyCover` (positive finite dimensions, valid material if set), and `sectionCuts` entry (valid `SectionId`, valid `MechPartGroup`, valid `SectionCutMode`, finite `point`, finite non-zero `normal`, finite `bounds` with `lo[k] <= hi[k]`).

#### `src/components/gameplay/miniatureHierarchy/planarClip.ts` (new, pure, zero Node, zero Three.js)

```ts
export interface IPlaneFrame {
  readonly origin: FrameVec3;
  readonly normal: FrameVec3;
  readonly u: FrameVec3;
  readonly v: FrameVec3;
}
export type Uv2 = readonly [number, number];
export interface ILiveEdges {
  readonly edges: readonly (readonly [number, number])[];
  readonly duplicate: number;
  readonly cancelled: number;
}
export function planeFrame(point: FrameVec3, normal: FrameVec3): IPlaneFrame;
export function loopArea(loop: readonly number[], uv: (n: number) => Uv2): number;
export function liveEdges(boundary: readonly (readonly [number, number])[]): ILiveEdges;
/** Traces directed edges into closed vertex loops. When `strict` is false,
 * open branches are discarded cleanly instead of throwing. */
export function traceLoops(
  edges: readonly (readonly [number, number])[],
  uv: (n: number) => Uv2,
  options?: { readonly strict?: boolean },
): number[][];
/** Ear-clipping triangulation of a 2D simple polygon (with optional holes)
 * returning triples of vertex indices into the supplied loops. */
export function capLoops2D(
  loops: readonly (readonly number[])[],
  uv: (n: number) => Uv2,
): readonly (readonly [number, number, number])[];
```

`scripts/miniatures/mounts/trimCap.ts` imports and re-exports `planeFrame`, `loopArea`, and `liveEdges` from `@/components/gameplay/miniatureHierarchy/planarClip` (Invariant 1).

#### `src/components/gameplay/miniatureHierarchy/bodySegmentation.ts` (new, pure, zero Node, zero Three.js)

```ts
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { ISectionCut } from './hardpoints';
import type { SectionId } from './sectionHierarchy';

export interface ISegmentationResult {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly removedTriangles: number;
  readonly capTriangles: number;
}

/** Deterministic fallback cuts derived from lower/upper surface AABBs for
 * gallery biped prints that lack calibrated sectionCuts. */
export function defaultBipedSectionCuts(
  surfaces: readonly IMiniatureSurface[],
): readonly ISectionCut[];

/** Segments real artist mesh surfaces for the given omitted SectionIds.
 * - When `omitted.length === 0`, returns `{ surfaces, removedTriangles: 0, capTriangles: 0 }`
 *   preserving exact reference identity on `surfaces` (84/84 intact parity).
 * - Uses calibrated `cuts` when provided and non-empty, else `defaultBipedSectionCuts(surfaces)`.
 * - Applies matching cuts in canonical order: `REMOVE_SHELLS` drops welded shells inside `cut.group`;
 *   `CLIP_AND_CAP` clips triangles in `cut.group` with interpolated positions & normals and appends
 *   flat `MechPartMaterial.Frame` cap triangles facing `cut.plane.normal`. */
export function segmentBodySurfaces(
  surfaces: readonly IMiniatureSurface[],
  omitted: readonly SectionId[],
  cuts?: readonly ISectionCut[],
): ISegmentationResult;
```

### B. `WS-B` (`mount-runtime-dev`): Weapon sculptors move, weapon style mapper & custom hot-swap assembler

#### `src/components/gameplay/miniatureAssets/weapons/*` (moved verbatim from `scripts/miniatures/mounts/weapons/*`)

- Move all 12 files verbatim; preserve `MODULE_STYLES`, `MODULE_REVISION`, `isModuleStyle`, `sculptModule`, `shaft`, `face`, and `layout` exports with zero float32 math changes.
- Thin re-exports remain in `scripts/miniatures/mounts/weapons/{index,guns,racks,layout}.ts`; delete the 8 unimported duplicate files in `scripts/miniatures/mounts/weapons/`.

#### `src/components/gameplay/miniatureAssets/weaponGeometry.ts` (new, single owner)

```ts
export enum MountLevel {
  Board = 'board',
  Studio = 'studio',
}
export const LEVELS: readonly [MountLevel.Board, MountLevel.Studio];
export const SCULPT_DETAIL: Readonly<Record<MountLevel, 1 | 4>>;
export function sculpt(level: MountLevel, author: (f: Sculpt) => void): IAuthoredPart[];
export function surfaces(parts: readonly IAuthoredPart[], group?: MechPartGroup): IMiniatureSurface[];
export function transform(input: readonly IMiniatureSurface[], origin: V3, scale: number, tilt: IPartTilt): IMiniatureSurface[];
/** Places surfaces into body coordinates via `applyFrame` / `rotateDirection`
 * from `miniatureHierarchy/frames.ts` (single owner). */
export function transformByFrame(input: readonly IMiniatureSurface[], frame: IFrame): IMiniatureSurface[];
```

`scripts/miniatures/mounts/geometry.ts` re-exports all moved symbols from `weaponGeometry.ts` (plus `merge`/`surfaceDigest` from `surfaces.ts`).

#### `src/components/gameplay/miniatureAssets/weaponStyle.ts` (new, single owner)

```ts
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from './weapons';

/** Deterministic total mapper from any BattleTech equipment mount to one of
 * the 122 reviewed `ModuleStyle` keys, delegating classification to
 * `mountStyle` (`miniatureWorkshop/loadout/mountStyle.ts`).
 * Returns `undefined` for internal or non-weapon equipment. */
export function weaponModuleStyle(
  mount: Pick<IMiniatureMount, 'equipmentId' | 'name' | 'category' | 'weight'>,
): ModuleStyle | undefined;
```

#### `src/components/gameplay/miniatureAssets/assembleCustomMount.ts` (new, pure)

```ts
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IChassisHardpointTable } from '../miniatureHierarchy/hardpoints';
import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import type { IMiniatureSurface, MiniatureLevel } from './format';
import type { ModuleStyle } from './weapons';

export interface ICustomWeaponPlacement {
  readonly instanceId: string;
  readonly hardpointId: string;
  readonly section: SectionId;
  readonly style: ModuleStyle;
}

export interface ICustomMountInput {
  readonly assetId: string;
  readonly level: MiniatureLevel;
  readonly bodySurfaces: readonly IMiniatureSurface[];
  readonly table: IChassisHardpointTable;
  readonly loadout: readonly IMiniatureMount[];
  readonly omittedSections?: readonly SectionId[];
}

export interface ICustomMountResult {
  readonly parts: readonly IAuthoredPart[];
  readonly surfaces: readonly IMiniatureSurface[];
  readonly placements: readonly ICustomWeaponPlacement[];
  readonly emptyCovers: readonly string[]; // hardpoint IDs that received a flush cover plate
}

/** Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Zero floating-point work on intact bare surfaces;
 * clips & caps bare body via `segmentBodySurfaces` when `omittedSections` is
 * non-empty; mounts all non-omitted exterior weapons onto eligible `PRIMARY`
 * seats, one gun per point, with a physical support for a reviewed pair
 * and flush `emptyCover` plates on unoccupied required seats. */
export function assembleCustomMount(input: ICustomMountInput): ICustomMountResult;
```

#### `src/components/gameplay/miniatureAssets/load.ts` (additive exports)

```ts
/** Fetches, SHA-256 verifies, and decodes raw unnormalized surfaces for a
 * gallery print or complete mount, using the bounded surface cache. */
export function loadAssetSurfaces(
  asset: IMiniatureAsset,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<readonly IMiniatureSurface[]>;

/** Fetches, SHA-256 verifies, and decodes raw unnormalized surfaces for a
 * manifest v2 prepared bare body (`IMountBodyFiles`), using the bounded cache. */
export function loadBodySurfaces(
  body: IMountBodyFiles,
  level: MiniatureLevel,
  signal?: AbortSignal,
): Promise<readonly IMiniatureSurface[]>;
```

### C. `WS-C` (`runtime-dev`): Retire all blocky procedural fallbacks & route runtime to real artist models

- `miniatureAssets/preferences.ts`, `catalog.ts`, `AppearanceSelect.tsx`, `miniatureWorkshop/MountUse.tsx`: remove `'fitted'` mode cleanly; `catalog.ts` adds `mountBodyForBase(baseId: string): IMountBodyFiles | undefined` (reads `mountBodies` when v2 manifest is present).
- `battleMiniatures/loadBattleParts.ts` + `BattleMiniatures.tsx`:
  - Remove `buildSculpture` import and call entirely.
  - `loadBattleParts` accepts `omitted: readonly SectionId[]` (or reads `request.omitted` / passes from `BattleMiniatures` — note: keep `omitted` OUT of the load key for intact units by passing `omitted` to `segmentBodySurfaces` inside `BattleMiniatures.tsx` OR caching raw artist surfaces per `key` and running `segmentBodySurfaces` + `partsFromSurfaces` inside a reference-stable `WeakMap` memo when `omitted` changes!).
  - **Exact reference-stable design for damaged artist models (prevents refetching on every hit!):**
    - `loadBattleParts` returns `IBattleLoadedModel` (or `IMechPart[]` plus raw cached `surfaces?: readonly IMiniatureSurface[]` + `chassisId?: string` + `assetId?: string` on a sidecar/result object, OR `BattleMiniatures.tsx` stores `{ parts, rawSurfaces?, sectionCuts?, assetId? }` per `key`). When `omitted.length === 0`, `parts` is returned unchanged by reference. When `omitted.length > 0` and `rawSurfaces` is present, a `WeakMap<rawSurfaces, Map<omittedKey, IMechPart[]>>` memo runs `segmentBodySurfaces(rawSurfaces, omitted, sectionCuts)` -> `partsFromSurfaces(assetId, segmented)` -> `boardScale(..., tonnage)` ONCE per `(rawSurfaces, omittedKey)` with ZERO network refetches on subsequent limb losses!
    - For custom snapshots (`request.custom`) on a chassis with a v2 bare body (`mountBodyForBase(baseId)`) + `PREPARED_HARDPOINTS` table: loads bare body surfaces via `loadBodySurfaces` and runs `assembleCustomMount` (and re-runs via memo if `omitted` changes). On v1 pack-2 (no bare body yet), loads the chassis's default gallery artist print surfaces via `loadAssetSurfaces` (segmented via memo if `omitted.length > 0`).
    - When no artist model exists for the chassis or fetch fails, returns `undefined` (no blocky robot).
- `tabletop/TabletopMech.tsx` & `tabletop/TabletopLabels.modelBounds.tsx`: remove `buildMechModel` / `projectMechModel` fallback; when `image` is absent, draw `<TabletopMechBase>` with a crisp tactical heading chevron/marker (zero blocky robot).
- `BattleView3D/BattleView3D.parts.ts` & `BattleView3D.units.tsx`: remove `BIPED` and `SHOULDER_PODS` box robots; replace `'mech'` fallback with `TACTICAL_MECH` (clean low-profile team-tinted plinth + directional wedge/beacon).
- `miniatureWorkshop/{Sculpt,ModelComparison,EditedMiniature}.tsx` & `pages-modules/gameplay/MiniatureWorkshopPage.tsx`: remove `buildMechModel` / `buildSculpture` fallback calls; wire `EditedMiniature.tsx` to load the real artist model (or live `assembleCustomMount` on v2 bare bodies) and show a clean unavailable placeholder when no artist model is installed.
- Preserve `miniatureWorkshop/sculpture/{sculpt,surface,mesh}.ts` and `miniatureWorkshop/loadout/{mountStyle,types}.ts` untouched (used by WS-B).

### D. `WS-D` (`pipeline-dev`): Calibrated body cuts, custom seats, 84/84 parity & real-artist 6-case proof

- New `scripts/miniatures/mounts/bodyCuts.json`: calibrated `sectionCuts`, seat roles (`ALTERNATE` for Panther `right-forearm-turned`; `CLEAR_ONLY` for Catapult `center-torso-housings`), `emptyCover` specs (`wasp` `right-elbow`, `catapult` `left-pod`/`right-pod`), and reviewed `customSeats` for missing locations (Panther `LA/RT/HD/LL/RL`, Wasp `LA/CT/HD/RL`, Catapult `HD/LL/RL`) across all 3 approved prepared bodies (`panther-alley-cat-1`, `wasp-wsp-1l`, `catapult-cplt-c1`).
- Update `scripts/miniatures/mounts/hardpoints.ts` to merge `bodyCuts.json` + `seatSections.json` into `preparedHardpoints.json`, asserting every approved body (`approvals.length > 0`) has calibrated `sectionCuts` and passing `hardpointsTableErrors` cleanly offline (`--check`).
- New model-gated `scripts/miniatures/__tests__/bodySegmentation.test.ts` (`describeWithModels`): proves every calibrated cut on the 3 real bare bodies (`board` & `studio`) removes >0 triangles, leaves >0 surviving triangles, produces non-empty `M.Frame` cap triangles for `CLIP_AND_CAP` cuts, and leaves intact 84/84 digests untouched.
- Re-run `scripts/miniatures/__tests__/mountParts.test.ts` (`MEKSTATION_REQUIRE_MODELS=1`) proving 84/84 bitwise parity holds after the `weapons/*` move.
- Once WS-A/B/C integrate, produce the NEW **6-case real-artist-model visual proof** under `E:/Projects/Personal/_scratch/miniature-pack-build/hotswap-6case-proof-v2/` (read-only scratch, zero repo edits, zero pack-3 files!) proving all 6 cases on the REAL detailed artist models with ZERO blocky robots anywhere.

## File ownership matrix

Each file has exactly one owner. Zero overlap across all 4 parallel tracks:

| Owner | Files (N = new, C = changed, D = deleted) |
| --- | --- |
| **WS-A (`hierarchy-dev`)** | N `src/components/gameplay/miniatureHierarchy/{planarClip,bodySegmentation}.ts`, `miniatureHierarchy/__tests__/{planarClip,bodySegmentation}.test.ts`; C `src/components/gameplay/miniatureHierarchy/hardpoints.ts`, `miniatureHierarchy/__tests__/hardpoints.test.ts`; C `scripts/miniatures/mounts/trimCap.ts` |
| **WS-B (`mount-runtime-dev`)** | N `src/components/gameplay/miniatureAssets/weapons/*.ts` (12 moved files); C `scripts/miniatures/mounts/weapons/{index,guns,racks,layout}.ts` (thin re-exports); D the 8 unimported duplicate files in `scripts/miniatures/mounts/weapons/`; N `src/components/gameplay/miniatureAssets/{weaponGeometry,weaponStyle,assembleCustomMount}.ts`, `miniatureAssets/__tests__/{weaponGeometry,weaponStyle,assembleCustomMount}.test.ts`; C `scripts/miniatures/mounts/geometry.ts`, `src/components/gameplay/miniatureAssets/load.ts` |
| **WS-C (`runtime-dev`)** | C `src/components/gameplay/miniatureAssets/{catalog,preferences}.ts`, `miniatureAssets/AppearanceSelect.tsx`; C `src/components/gameplay/miniatureWorkshop/{MountUse,Sculpt,ModelComparison,EditedMiniature}.tsx`; C `src/pages-modules/gameplay/MiniatureWorkshopPage.tsx`; C `src/components/gameplay/battleMiniatures/{loadBattleParts,BattleMiniatures,requests}.ts(x)`; C `src/components/gameplay/tabletop/{TabletopMech,TabletopLabels.modelBounds}.tsx`; C `src/components/gameplay/BattleView3D/{BattleView3D.parts,BattleView3D.units}.ts(x)`; C tests under `miniatureAssets/__tests__/{catalog,preferences,selection,stockModel,workshop}.test.*`, `battleMiniatures/__tests__/*`, `tabletop/__tests__/TabletopLabels.test.tsx`, `BattleView3D/__tests__/*`, `customizer/__tests__/liveMiniatureInspector.test.tsx`, `e2e/{miniature-workshop,miniature-assets,customizer-model}.spec.ts` |
| **WS-D (`pipeline-dev`)** | N `scripts/miniatures/mounts/bodyCuts.json`; C `scripts/miniatures/mounts/hardpoints.ts`; C `src/components/gameplay/miniatureHierarchy/data/preparedHardpoints.json`, `miniatureHierarchy/__tests__/preparedHardpointRegistry.test.ts`; C `scripts/miniatures/__tests__/mountHardpoints.test.ts`; N `scripts/miniatures/__tests__/bodySegmentation.test.ts`; C `config/jest/test-durations.json` |

Never edited by anyone in this change:

- `public/**` (manifests, GLBs, WebPs);
- `config/miniature-packs.json`;
- `scripts/miniatures/mounts/bodies/*.json`;
- `src/components/gameplay/miniatureWorkshop/sculpture/{sculpt,surface,mesh}.ts` and `miniatureWorkshop/loadout/{mountStyle,types}.ts`;
- Combat rules, sessions, saves, replays, and multiplayer protocol.

**Merge order:**

1. **WS-A (`hierarchy-dev`)** merges first (defines `planarClip`, `bodySegmentation`, and extended `hardpoints.ts` schema).
2. **WS-B (`mount-runtime-dev`)** merges second (uses WS-A's `bodySegmentation` + `hardpoints.ts` extensions).
3. **WS-C (`runtime-dev`)** and **WS-D (`pipeline-dev`)** have zero file overlap and merge next in either order (both import WS-A and WS-B).

## Stop conditions

Stop and report to the coordinator when:

- any of the 84 approved mount digests changes after moving `weapons/*` or adding `bodySegmentation`;
- any calibrated cut on Panther, Wasp, or Catapult C1 removes zero triangles, leaves zero triangles, or gouges the intact torso;
- a disclosure test shows section loss or hidden loadouts leaking for a fogged contact or solo opponent;
- any combat, session, save, replay, or multiplayer digest changes;
- `public/**`, `config/miniature-packs.json`, or `bodies/*.json` would change.
