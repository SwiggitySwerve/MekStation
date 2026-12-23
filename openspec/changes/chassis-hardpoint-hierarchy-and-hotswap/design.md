## Context

Two facts make this change possible.

1. **A baked mount is a body plus pieces.** The mount builder places weapon pieces on a prepared body and then only merges: it concatenates surfaces per (group, material) in first-seen order and offsets the indices (`scripts/miniatures/mounts/geometry.ts:46-74`, `assemble.ts:443-464`). The study re-encoded all 84 installed mount GLBs byte for byte and reproduced all 6 pinned bare-body digests (`_scratch/miniature-pack-build/hotswap-study/study.md` §2.3). If the app performs the same merge on pieces that ship already placed, the result is bitwise equal to the approved build. No floating-point operation happens before the digest check.
2. **The renderers already draw a parts list.** Both battle views read `IBattleMiniature.parts` from `BattleMiniatureContext` (`battleMiniatures/types.ts:7-11`, `BattleMiniatures.tsx:117-129`). Tabletop keys its raster on the parts array (`tabletop/TabletopMech.tsx:140`). Orbit caches meshes in a `WeakMap` keyed by the parts array (`BattleView3D/BattleView3D.sculptGeometry.ts:213-246`). Filtering the list before it enters the context changes both views without editing a Phase 6 file, provided the filtered array is reference-stable.

What is missing:

- **Anatomy.** `IMechPart` carries only `group` (`lower` or `upper`) (`tabletop/mechKitParts.ts:45-66`). Procedural part IDs follow study-specific conventions (`forearm-l`, `joint-lf`, `hump-front`; `loadout/mountAnchors.ts:103-227`). Only the Atlas sculpt has path IDs (`left-arm/…/hand`).
- **Hardpoint identity.** Prepared seats know a stock location (`contract.ts:199-228`) but not the sub-part they hang from. For example, the Wasp `right-elbow` seat is location Right Arm, while its occupant replaces the forearm. Procedural anchors are computed per (location, rear) (`mountAnchors.ts`).
- **Damage on the client.** Live tokens carry no location damage (`lib/gameplay/unitStateToToken.ts:326-341`). Only replay tokens carry `armorPipState`. The authority is `IUnitGameState.destroyedLocations` (`types/gameplay/GameSessionStateTypes.ts:498`), which holds `CombatLocation` strings (`types/gameplay/CombatLocationTypes.ts:4-21`). The miniature roster is built from the session in `battleMiniatures/mapEquipment.ts:31-60` and `soloBattle/SoloBattleBoard.tsx:573-586`. Hosted multiplayer gets no roster (`mapEquipment.ts:37-39`).

Product rulings from the coordinator, recorded on the swarm board on 19 December 2026 (messages 8 and 9):

- The hierarchy goes all the way down, as a per-chassis subset of one canonical biped tree.
- Every hardpoint and every procedural part names its section.
- Live battle maps only destroyed locations to omissions. Actuator critical hits stay advisory.
- A disclosed unit with a destroyed location falls back from print or mount to the section-aware procedural body.
- Non-biped configurations omit nothing.
- `surfaceDigest` widens Uint16 indices and honours `byteOffset`. `geometry.ts` keeps re-exporting.

## Goals / Non-Goals

Goals:

- One owner each for the section tree, the cascade rule, the hardpoint table schema, the frame math, `merge` and `surfaceDigest`, and the piece-library format.
- Exact runtime assembly of all 42 approved mounts, with 84/84 digest parity proven in CI.
- Disclosed destroyed locations visibly removed in both battle views. Nothing about a hidden unit is revealed.

Non-goals are listed in `proposal.md`.

## Decisions

### 1. One canonical biped tree; omission runs on the canonical tree

The tree is fixed in code (contract §A). The cascade always runs on the canonical tree. A chassis declares which sections it physically has, but an absent section still owns its hardpoints by allocation. A Catapult has no forearm or hand, and its arm pods are hosted on the torso. A destroyed Left Arm still removes those pods, because their effective section is the left upper arm.

- Rejected: cascading on the per-chassis subset. A destroyed location whose root section is absent would remove nothing, so torso-hosted arm weapons would survive the loss of their arm.

### 2. Live damage roots

Each destroyed location removes the subtree of its root section:

| Destroyed location | Root section | Sections omitted |
| --- | --- | --- |
| Head | `HEAD` | `HEAD` |
| Left Torso | `LEFT_TORSO` | `LEFT_TORSO`, `LEFT_SHOULDER`, `LEFT_UPPER_ARM`, `LEFT_FOREARM`, `LEFT_HAND` |
| Right Torso | `RIGHT_TORSO` | mirror of Left Torso |
| Left Arm | `LEFT_UPPER_ARM` | `LEFT_UPPER_ARM`, `LEFT_FOREARM`, `LEFT_HAND` |
| Right Arm | `RIGHT_UPPER_ARM` | mirror of Left Arm |
| Left Leg | `LEFT_THIGH` | `LEFT_THIGH`, `LEFT_SHIN`, `LEFT_FOOT` |
| Right Leg | `RIGHT_THIGH` | mirror of Left Leg |
| Center Torso | none | nothing. The unit is destroyed, and the existing wreck pose and palette apply. |

Each hardpoint whose effective section (decision 3) is omitted is also omitted, together with every part fitted to it.

The shoulder and the hip are joint housings on the torso and pelvis. They stay when the arm or leg is lost, and go with their side torso.

The pure resolver accepts any set of sections, so the Workshop or a future rule can remove only `LEFT_HAND`, or `LEFT_FOREARM` and the hand below it. In live battle only the location roots above are used.

### 3. Effective section: one rule for hardpoints and fitted parts

`effectiveSection(section, location)` returns `section` when that section's owning location equals `location`. Otherwise it returns the location's section (contract §A). For example, an LA hardpoint hosted on the torso or the shoulder resolves to `LEFT_UPPER_ARM`. Both the hardpoint omission check and the section stamped on fitted equipment parts use this function. No other code derives a section from a location.

### 4. Damage reaches the board through the roster, not through the load key

The request key is `JSON.stringify(request)`, and it keys the loader cache (`requests.ts:173`). Putting the destroyed list in the request would refetch on every location loss, and it would blank the model while the new key loads. So:

- `IBattleRoster.destroyedLocations` (new, optional) is filled by the two roster producers from the same `IGameSession` snapshot the tokens were projected from.
- `requestFor` reads it only after its existing gates, and only where it already discloses weapon rows: `!roster.solo || own`. Without fog of war, enemy damage is shown, as the event log already shows it. With fog of war, an enemy gets no request at all (`requests.ts:85`).
- `IBodyRequest.sectionLoss?: true` is set when at least one section is omitted. It changes the key once, from intact to damaged, and makes `loadBattleParts` skip the print and mount paths.
- `IDisplayModel.omitted` carries the resolved sections. It is not part of the key.
- `BattleMiniatures` filters the loaded parts through a reference-stable memo, so the Tabletop raster cache and the Orbit `WeakMap` see a new array only when the omitted set changes.

When a roster producer cannot prove that its tokens and its session state are the same snapshot, for example in a replay scrub or a GM rewind preview, it SHALL omit `destroyedLocations`. The miniature then stays intact rather than showing damage from another moment.

- Rejected: damage in `IBodyRequest`. It refetches and flickers on every hit.
- Rejected: reading `armorPipState` from tokens. Live tokens do not carry it.

### 5. Prints and mounts with a disclosed loss fall back to the procedural body

Print geometry has only the `lower` and `upper` groups. It cannot lose a section without changing its digest, and print geometry is never evidence of damage (`loadBattleParts.ts:153-155`). `sectionLoss` therefore sends the request straight to the procedural fitted path. An intact unit keeps today's print and mount behaviour unchanged, so the 84/84 parity is untouched.

Known limitation: if the procedural path itself fails, the views draw their built-in kit (`TabletopMech.tsx:156-177`; Orbit `partsFor` in a Phase 6 file), and that kit is intact. This is accepted for this change.

### 6. Hardpoint tables: generated, validated, single schema owner

- The schema, the validator and the registry factory belong to `miniatureHierarchy` (workstream 1).
- Procedural recipes get a generated canonical table: a FRONT hardpoint for each of the 8 biped locations, and a REAR hardpoint for Head, Center Torso, Left Torso and Right Torso. Placement geometry stays computed by `mountAnchors.ts`. Visible placement does not change.
- Prepared bodies get a table generated by `npm run miniatures:hardpoints` (with `--check`) from the recipe seats. The section of each seat comes from the hand-authored `scripts/miniatures/mounts/seatSections.json`. Recipes, approvals and digests stay unchanged.
- An invalid table is dropped with a logged reason, as the catalog drops entries. It is never thrown at module load.

### 7. Runtime assembly is copy-only and digest-gated

- The assembler reorders the decoded body surfaces into the library's `bodyOrder`. A GLB stores the lower node first, which loses the merged bucket order, as pipeline-dev noted on the board.
- It then appends each piece's surfaces in the approved piece order, calls `merge`, and requires `surfaceDigest(result) === mountTrial.surfaceHashes[level]`. Any failure throws, and the existing fallback draws the Automatic appearance.
- The gate is unchanged: `mountAccepted` still selects one approved assembly before any file is requested.

### 8. Manifest version 2 is additive

- The asset fields of version 1 stay byte-identical. That includes `board` and `studio`, which become virtual: the digests of the encoded assembly, checked by the verifier and the parity test.
- An assembled mount adds `mountTrial.parts`.
- The pack adds `mountBodies`.
- The catalog reads versions 1 and 2. Until the owner approves pack-3, the committed `public/miniature-mounts/manifest.json` stays version 1. The builder writes version 2 only into a staging folder.

### 9. Workshop downloads for assembled mounts

`ModelSource` hides the Board GLB and Studio GLB links for an assembled mount and says the model is assembled in the app from shared parts. Credits stay. `encode.ts` and `srgbLinear.ts` are now in `src/components/gameplay/miniatureAssets` for tests and the model builders. No app screen uses them, and the ruling below to hide the download links stands. **Ruled by the coordinator on 19 December 2026 (board message 14): hide.** Browser-side GLB generation is a later follow-up.

### 10. Pilot pairs

`roll-out-prepared-weapon-mounts` keeps the nine pilot appearances as complete pairs and proves split delivery to a 1e-4 tolerance. **Ruled by the coordinator on 19 December 2026 (board message 14): assemble all 42, pilots included.** The proof is stricter than the roll-out's: bitwise digest equality, plus re-encoded GLB equality with the recorded `board` and `studio` digests under Node 22. It is recorded as MODIFIED deltas of Prepared Weapon Mount Delivery and Prepared Weapon Mount Split Equivalence. Pack-3 members are written only to a local staging folder. Publishing, the pin move and any release upload need the owner's word.

## Contract (frozen)

All paths are relative to the repository root. Interfaces use the `I` prefix. Enums use PascalCase names and UPPER_SNAKE_CASE members. Every new file carries an `@spec` link to this change's delta.

### A. `src/components/gameplay/miniatureHierarchy/sectionHierarchy.ts` (workstream 1)

```ts
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';

export enum SectionId {
  PELVIS = 'pelvis',
  CENTER_TORSO = 'center-torso',
  HEAD = 'head',
  LEFT_TORSO = 'left-torso',
  RIGHT_TORSO = 'right-torso',
  LEFT_SHOULDER = 'left-shoulder',
  LEFT_UPPER_ARM = 'left-upper-arm',
  LEFT_FOREARM = 'left-forearm',
  LEFT_HAND = 'left-hand',
  RIGHT_SHOULDER = 'right-shoulder',
  RIGHT_UPPER_ARM = 'right-upper-arm',
  RIGHT_FOREARM = 'right-forearm',
  RIGHT_HAND = 'right-hand',
  LEFT_HIP = 'left-hip',
  LEFT_THIGH = 'left-thigh',
  LEFT_SHIN = 'left-shin',
  LEFT_FOOT = 'left-foot',
  RIGHT_HIP = 'right-hip',
  RIGHT_THIGH = 'right-thigh',
  RIGHT_SHIN = 'right-shin',
  RIGHT_FOOT = 'right-foot',
}

export interface ISectionNode {
  readonly id: SectionId;
  readonly parent: SectionId | null; // null only for PELVIS
  /** Location whose loss removes this section's own parts. */
  readonly location: MechLocation;
}

/** Canonical order = enum order; every parent precedes its children. */
export const SECTION_TREE: readonly ISectionNode[];
export const BIPED_LOCATION_SECTION: Readonly<Partial<Record<MechLocation, SectionId>>>;

export function sectionParent(id: SectionId): SectionId | null;
/** `id` followed by every descendant, in canonical order. */
export function sectionSubtree(id: SectionId): readonly SectionId[];
/** Union of the subtrees of `roots`, deduplicated, in canonical order. */
export function resolveOmittedSections(roots: Iterable<SectionId>): readonly SectionId[];
/** Accepts CombatLocation strings ('left_arm', 'left_torso_rear', …) through
 * combatLocationToMechLocation (types/gameplay/CombatAttackTypes.ts:13), and
 * MechLocation values. Ignores unknown strings, 'center_torso*', 'center_leg'
 * and non-biped locations. */
export function omittedSectionsForLocations(destroyed: readonly string[]): readonly SectionId[];
export function effectiveSection(section: SectionId | undefined, location: MechLocation): SectionId | undefined;
/** Returns `parts` itself, the same reference, when nothing is removed. */
export function omitSectionParts<T extends { readonly section?: SectionId }>(
  parts: readonly T[],
  omitted: readonly SectionId[],
): readonly T[];
```

The tree (parent → children) and each section's owning location:

| Section | Parent | Owning location |
| --- | --- | --- |
| `PELVIS` | none | Center Torso |
| `CENTER_TORSO` | `PELVIS` | Center Torso |
| `HEAD` | `CENTER_TORSO` | Head |
| `LEFT_TORSO` / `RIGHT_TORSO` | `CENTER_TORSO` | Left / Right Torso |
| `LEFT_SHOULDER` / `RIGHT_SHOULDER` | side torso | Left / Right Torso |
| `*_UPPER_ARM` | shoulder | Left / Right Arm |
| `*_FOREARM` | upper arm | Left / Right Arm |
| `*_HAND` | forearm | Left / Right Arm |
| `LEFT_HIP` / `RIGHT_HIP` | `PELVIS` | Center Torso |
| `*_THIGH` | hip | Left / Right Leg |
| `*_SHIN` | thigh | Left / Right Leg |
| `*_FOOT` | shin | Left / Right Leg |

`BIPED_LOCATION_SECTION` maps each location to its section:

| Location | Section |
| --- | --- |
| Head | `HEAD` |
| Center Torso | `CENTER_TORSO` |
| Left Torso | `LEFT_TORSO` |
| Right Torso | `RIGHT_TORSO` |
| Left Arm | `LEFT_UPPER_ARM` |
| Right Arm | `RIGHT_UPPER_ARM` |
| Left Leg | `LEFT_THIGH` |
| Right Leg | `RIGHT_THIGH` |

`omittedSectionsForLocations` resolves each mapped location through `resolveOmittedSections`, except Center Torso, which yields nothing (decision 2).

`effectiveSection(s, loc)` returns `s` when `s` is defined and its owning location equals `loc`. Otherwise it returns `BIPED_LOCATION_SECTION[loc]`.

### B. `src/components/gameplay/miniatureHierarchy/frames.ts` (workstream 1)

```ts
export type FrameVec3 = readonly [number, number, number];
export type FrameMatrix = readonly [FrameVec3, FrameVec3, FrameVec3]; // contract.ts `M3`
export interface IFrame {
  readonly origin: FrameVec3;
  readonly forward: FrameVec3;
  readonly up: FrameVec3;
  readonly scale: number;
}
export const IDENTITY_FRAME: IFrame;
export const cross: (a: FrameVec3, b: FrameVec3) => FrameVec3;
export function rotation(frame: Pick<IFrame, 'forward' | 'up'>): FrameMatrix;
export function determinant(m: FrameMatrix): number;
export function frameErrors(frame: IFrame): string[];
export function frameFromMatrix(columns: FrameMatrix, origin: FrameVec3): IFrame;
export function applyFrame(frame: IFrame, p: FrameVec3): FrameVec3;
export function rotateDirection(frame: IFrame, n: FrameVec3): FrameVec3;
export function composeFrames(outer: IFrame, inner: IFrame): IFrame;
export function invertFrame(frame: IFrame): IFrame;
export const moduleToParent: (seat: IFrame, plug: IFrame) => IFrame;
export const childToBody: (parentToBody: IFrame, module: IFrame, childToModule: IFrame) => IFrame;

export interface ISectionJoint {
  readonly section: SectionId;
  readonly parent: SectionId;
  /** The child section's joint frame in its parent section's frame. */
  readonly rest: IFrame;
}
/** Composes joints from PELVIS (identity) down to `section`. A section with
 * no joint shares its parent's frame. */
export function sectionToBody(joints: readonly ISectionJoint[], section: SectionId): IFrame;
```

What moves, verbatim, from the "Connection math" block of `scripts/miniatures/mounts/contract.ts` (`contract.ts:405-526`, plus `Vec3` and `M3` at `:79-80` and `IFrame` at `:361-366`, at `6d81093c40`):

- `Vec3` (renamed `FrameVec3`), `M3` (renamed `FrameMatrix`) and `IFrame`;
- `cross`, `rotation`, `determinant`, `frameErrors`, `applyFrame`, `rotateDirection`, `IDENTITY_FRAME`, `composeFrames`, `invertFrame`, `moduleToParent`, `childToBody` and `frameFromMatrix`;
- the private helpers `EPS`, `dot`, `scaled`, `added`, `finite` and `times`.

After the move, `contract.ts` keeps no copy of any of them. It re-exports every moved public name, keeping `Vec3` as an alias of `FrameVec3`, so its callers (`attachment.ts:41` `rotation`, `trimCap.ts:14` `cross`, and `mountContract.test.ts`) need no change. These stay in `contract.ts` because they depend on zod, recipe types or `orient`, and they call the moved functions through imports: `frameSchema`, `isFrame` (which keeps calling `frameErrors`), `tiltAxes`, `seatTilt` and `childFrame`. Floating-point evaluation order is unchanged. `placementDigest` stays in `contract.ts` on `node:crypto`, because only the build uses it.

### C. `src/components/gameplay/miniatureHierarchy/hardpoints.ts` and `hardpointRegistry.ts` (workstream 1)

```ts
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

export enum ChassisSource {
  PROCEDURAL_RECIPE = 'procedural-recipe',
  PREPARED_BODY = 'prepared-body',
}
export enum HardpointFacing {
  FRONT = 'front',
  REAR = 'rear',
}
export enum HardpointAnchorKind {
  SEAT = 'seat',
  PROCEDURAL = 'procedural',
}
export interface ISeatAnchor {
  readonly kind: HardpointAnchorKind.SEAT;
  readonly seatId: string;
  /** Reviewed rest frame in body units (contract.ts seat `rest`). */
  readonly rest: IFrame;
}
export interface IProceduralAnchor {
  readonly kind: HardpointAnchorKind.PROCEDURAL;
}
export type HardpointAnchor = ISeatAnchor | IProceduralAnchor;
export interface IHardpoint {
  readonly id: string; // seat id, or `${locationSlug}/${facing}` for procedural
  readonly section: SectionId;
  readonly location: MechLocation;
  readonly facing: HardpointFacing;
  readonly group: MechPartGroup;
  readonly anchor: HardpointAnchor;
  readonly allowed?: readonly string[]; // seat `allowed` weapon keys
}
export interface IChassisHardpointTable {
  readonly version: 1;
  readonly chassisId: string; // recipe referenceId, or prepared body recipe id
  readonly source: ChassisSource;
  readonly configuration: MechConfiguration.BIPED;
  readonly sections: readonly SectionId[]; // physically present, canonical order
  readonly joints: readonly ISectionJoint[]; // [] in this change
  readonly hardpoints: readonly IHardpoint[];
}
export function hardpointTableErrors(value: unknown): string[];
export function isChassisHardpointTable(value: unknown): value is IChassisHardpointTable;
export function hardpointOmitted(hardpoint: IHardpoint, omitted: readonly SectionId[]): boolean;

// hardpointRegistry.ts
export interface IHardpointRegistry {
  readonly chassisIds: readonly string[];
  table(chassisId: string): IChassisHardpointTable | undefined;
  /** Invalid or duplicate tables, each dropped with a logger warning. */
  readonly dropped: readonly { readonly chassisId: string; readonly reason: string }[];
}
export function createHardpointRegistry(tables: readonly unknown[]): IHardpointRegistry;
export function proceduralHardpointTable(recipeId: string): IChassisHardpointTable;
```

`proceduralHardpointTable` emits a FRONT hardpoint for each of the 8 biped locations. It emits a REAR hardpoint exactly for the locations where `hasRearArmor` (`src/types/construction/mechConfigHelpers.ts:237`, the one owner) is true: Center Torso, Left Torso and Right Torso. That makes 11 hardpoints. No location set is copied. Biped membership uses `isBipedLocation` from the same module.

`hardpointTableErrors` rejects a table when any of the following holds:

- the version is not 1, or the configuration is not `BIPED`;
- it has a duplicate hardpoint ID;
- a section is not a `SectionId`;
- a hardpoint's location is not a biped location;
- a hardpoint's group disagrees with `isUntwistedLegWeaponLocation` (`utils/gameplay/weaponMountFiringArc.ts`), meaning a leg hardpoint must be `LOWER` and every other hardpoint `UPPER`;
- a joint's parent disagrees with `SECTION_TREE`;
- a seat frame fails `frameErrors`.

`hardpointOmitted(h, omitted)` is true when `effectiveSection(h.section, h.location)` is in `omitted`.

### D. `src/components/gameplay/miniatureAssets/surfaces.ts` (workstream 1)

```ts
export function merge(input: readonly IMiniatureSurface[]): IMiniatureSurface[]; // verbatim from geometry.ts
/** SHA-256 over positions, indices and normals of each surface in order, as
 * raw little-endian bytes, through js-sha256. Indices are hashed as Uint32:
 * a Uint16Array is widened first. Every view honours byteOffset/byteLength. */
export function surfaceDigest(input: readonly IMiniatureSurface[]): string;
```

`scripts/miniatures/mounts/geometry.ts` imports and re-exports both names. Its callers (`assemble.ts:39`, `moduleSheet.ts:26` and the two tests) keep their imports. The hex output equals the old `node:crypto` output, which a test pins on a fixture with a nonzero `byteOffset`.

### E. Part tags (workstream 2a, `runtime-dev`)

```ts
// tabletop/mechKitParts.ts — IMechPart gains:
readonly section?: SectionId;
// miniatureWorkshop/loadout/equippedModel.ts — IEquippedPart gains:
readonly hardpointId?: string;
```

New `src/components/gameplay/miniatureWorkshop/sectionTags.ts` is the one owner of the rules from part ID (and Atlas path prefix) to section:

```ts
export function tagSections<T extends IMechPart>(recipeId: string, parts: readonly T[]): T[];
```

- **Geometry is unchanged.** Tagging only adds `section`. Geometry fields, order and IDs stay the same.
- **Coverage.** Every part returned by `buildSculpture(recipe, loadout)` for every biped recipe in the registry SHALL have a `section`. A coverage test lists any untagged part by recipe and ID.
- **Spanning parts.** A part that spans sections of one location takes the most proximal of them. A part that spans sections of more than one location takes `BIPED_LOCATION_SECTION` of its most distal location, so that location's loss removes it. Examples: shoulder plus arm → `LEFT_UPPER_ARM`; hip plus leg → `LEFT_THIGH`; side torso plus arm → the arm's section. The one exception: a part that includes `PELVIS` or `CENTER_TORSO` geometry takes `CENTER_TORSO`, because a non-fatal loss never removes the core. The coverage test lists every part tagged under that exception, by recipe and ID.
- **Location-loss control.** For every biped recipe, each of Head, Left Torso, Right Torso, Left Arm, Right Arm, Left Leg and Right Leg SHALL remove at least one sculpture part wherever the recipe has a section of that location. With a loadout that places a weapon in each arm and leg, each arm and leg loss SHALL also remove at least one fitted part, including on armless recipes. A test with a "most proximal across locations" mutant SHALL fail.
- **Fitted parts.** `buildFittings` looks up `proceduralHardpointTable(recipe.referenceId)` for each (location, side). It stamps `hardpointId` and `section = effectiveSection(host.section, mount.location)` on every fitted part, including supports.
- **Preserved downstream.** `boardScale` and every spread on the procedural path must preserve both fields.

### F. Battle disclosure plumbing (workstream 2a, `runtime-dev`)

```ts
// battleMiniatures/requests.ts
export interface IBattleRoster {
  // …existing fields…
  /** CombatLocation strings per unit, from the same session snapshot the
   * tokens were projected from. Omit when that cannot be guaranteed. */
  readonly destroyedLocations?: Readonly<Record<string, readonly string[]>>;
}
export interface IBodyRequest {
  // …existing fields…
  /** Present only when at least one section is omitted. */
  readonly sectionLoss?: true;
}
export interface IDisplayModel {
  readonly token: IMechToken;
  readonly request: IBodyRequest;
  readonly key: string;
  /** Resolved omitted sections, canonical order; [] when intact. Not in `key`. */
  readonly omitted: readonly SectionId[];
}
```

- **Where `requestFor` reads it.** Only after every existing gate, only for a biped request (`configuration === undefined`), and only when `!roster.solo || own`. Under those conditions it computes `omitted = omittedSectionsForLocations(roster.destroyedLocations?.[unitId] ?? [])`.
- **Producers.** `mapEquipment.ts` fills it from `session.currentState.units[id]?.destroyedLocations`. In solo mode it is filtered to `solo.playerIds`, like the weapon rows. `SoloBattleBoard.tsx` fills it the same way for the player's units. A producer whose tokens do not come from that same `session.currentState` SHALL leave it undefined.
- **New `battleMiniatures/omittedParts.ts`.** It exports `omittedParts(parts, omitted)`, a memo over `omitSectionParts` held in a `WeakMap<parts, Map<omitted.join(','), parts>>`. `BattleMiniatures.tsx` passes `omittedParts(loaded, omitted)` into `IBattleMiniature.parts`.
- **Loader.** In `loadBattleParts.ts`, when `request.sectionLoss` is set, the print and mount block is skipped and the procedural path runs.

### G. Runtime assembly (workstream 2b, `mount-runtime-dev`)

```ts
// miniatureAssets/decode.ts
/** Raw surfaces in the builder's pre-encode model frame: file order, Uint32
 * indices, no normalisation, no winding reversal. Identity checked as today. */
export function decodeSurfaces(bytes: ArrayBuffer | Uint8Array, expected: IMiniatureIdentity): IMiniatureSurface[];
/** Copies before normalising; never mutates its input. */
export function partsFromSurfaces(id: string, surfaces: readonly IMiniatureSurface[]): IAuthoredPart[];
// decodeMiniature(b, e) deep-equals partsFromSurfaces(e.id, decodeSurfaces(b, e)).
// surfaceDigest(decodeSurfaces(bareBodyGlb, …)) equals that body's surfaceHash.

// miniatureAssets/pieceLibrary.ts (the format's one owner; pipeline imports the encoder)
export const PIECE_LIBRARY_MAGIC = 0x4c504b4d; // bytes 'M','K','P','L' read as u32 LE
export const PIECE_LIBRARY_VERSION = 1;
export interface IPieceSurfaceEntry {
  readonly group: MechPartGroup;
  readonly material: MechPartMaterial;
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly indexWidth: 2 | 4;
  readonly byteOffset: number; // from the start of the binary block; multiple of 4
}
export interface IPieceEntry {
  readonly key: string;
  readonly surfaces: readonly IPieceSurfaceEntry[];
}
export interface IPieceLibraryHeader {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  /** Merged body bucket order, as `${group}/${material}` keys. */
  readonly bodyOrder: readonly string[];
  readonly pieces: readonly IPieceEntry[];
}
export interface IPieceLibrary {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  readonly bodyOrder: readonly string[];
  readonly pieces: ReadonlyMap<string, readonly IMiniatureSurface[]>; // Uint32 indices
}
export function encodePieceLibrary(input: {
  readonly bodyId: string;
  readonly level: MiniatureLevel;
  readonly bodyOrder: readonly string[];
  readonly pieces: readonly { readonly key: string; readonly surfaces: readonly IMiniatureSurface[] }[];
}): Uint8Array;
export function decodePieceLibrary(
  bytes: ArrayBuffer | Uint8Array,
  expected: { readonly bodyId: string; readonly level: MiniatureLevel },
): IPieceLibrary;
```

Binary layout, little-endian throughout:

1. A 12-byte header: `u32 magic`, `u32 version`, `u32 jsonByteLength`.
2. The UTF-8 JSON of `IPieceLibraryHeader`, padded with 0x20 to a multiple of 4.
3. The binary block. For each piece in header order, and each of its surfaces in order: float32 positions (3 × vertexCount), then float32 normals (3 × vertexCount), then the indices (u16 or u32 × indexCount). Each surface is zero-padded to a multiple of 4.

The encoder uses width 2 when vertexCount ≤ 65535, and 4 otherwise.

The decoder throws on any of the following:

- bad magic or version;
- invalid JSON;
- a body ID or level that differs from the expected one;
- an unknown group or material, `Helmet` (head/cockpit shell) at either level, or `Glint` at `board` level (`Glint` is permitted at `studio` level because `scripts/miniatures/mounts/weapons/guns.ts:18-19,118-121` sculpts weapon optic lens specular highlights at `SCULPT_DETAIL.studio`; coordinator ruling, 19 December 2026, board message 35);
- an index at or above vertexCount;
- a misaligned offset, or a range past the end;
- a duplicate key;
- a `bodyOrder` entry that is not a known `group/material` pair.

```ts
// miniatureAssets/assembleMount.ts (pure)
export enum AssemblyCheck {
  LEVEL = 'level',
  BODY_ORDER = 'body-order',
  UNKNOWN_PIECE = 'unknown-piece',
  MISSING_GROUP = 'missing-group',
  HELMET = 'helmet',
  GLINT = 'glint',
  DIGEST = 'digest',
}
export class MountAssemblyError extends Error {
  constructor(
    readonly mountId: string,
    readonly level: MiniatureLevel,
    readonly check: AssemblyCheck,
    message: string,
  );
}
export interface IMountAssemblyInput {
  readonly mountId: string;
  readonly level: MiniatureLevel;
  readonly body: readonly IMiniatureSurface[]; // decodeSurfaces output
  readonly library: IPieceLibrary;
  readonly pieces: readonly string[]; // mountTrial.parts.pieces, placement order
  readonly surfaceHash: string; // mountTrial.surfaceHashes[level]
}
export function assembleMountSurfaces(input: IMountAssemblyInput): IMiniatureSurface[];
export function assembleMount(input: IMountAssemblyInput): IAuthoredPart[]; // partsFromSurfaces(mountId, …)
```

`assembleMountSurfaces` runs these steps in order:

1. Check the level.
2. Reorder the body to `bodyOrder`, which must be an exact permutation of the body's bucket keys.
3. Resolve each key: an unknown key fails.
4. Check each piece surface: a group the body lacks fails, `Helmet` fails at either level, and `Glint` fails at `board` level (`Glint` is permitted at `studio` level for weapon optic lens specular highlights per `scripts/miniatures/mounts/weapons/guns.ts:18-19,118-121`).
5. Merge the body followed by the pieces in order.
6. Compare digests: a mismatch fails.

Each failure throws `MountAssemblyError`.

```ts
// miniatureAssets/pack.ts additions
export interface IMountParts {
  readonly body: string; // IMountBodyFiles.id
  readonly pieces: readonly string[];
}
// IMountTrial gains: readonly parts?: IMountParts;
export interface IMountBodyLevel extends IAssetDigest {
  readonly surfaceHash: string;
}
export interface IMountBodyFiles {
  readonly id: string; // `${assetPrefix}-bare`
  readonly baseId: string; // gallery asset the body was prepared from
  readonly board: IMountBodyLevel;
  readonly studio: IMountBodyLevel;
  readonly boardPieces: IAssetDigest;
  readonly studioPieces: IAssetDigest;
}
// IMiniaturePack gains: readonly mountBodies?: readonly IMountBodyFiles[]; (version 2 only)
export type MountPartFile = MiniatureLevel | 'boardPieces' | 'studioPieces';
/** `${id}.board.glb` | `${id}.studio.glb` | `${id}.board.pieces.bin` | `${id}.studio.pieces.bin` */
export function mountPartFile(bodyId: string, kind: MountPartFile): string;
export function mountPartPath(bodyId: string, kind: MountPartFile): string; // '/miniature-mounts/' + file
/** Shared by the catalog (drop) and fetch (refuse). [] when valid. */
export function mountPartsErrors(pack: IMiniaturePack): readonly { readonly id: string; readonly reason: string }[];
```

- **Piece key** (frozen, produced by the builder): `<seatPath>|<moduleOrCarrier>@<revision>` for an occupant piece, and `<seatId>#<carrier>@<revision>` for a fixture. The seat ID is the key's prefix up to the first `/`, `|` or `#`.
- **Catalog.** `catalog.ts` accepts manifest versions 1 and 2. In version 2, a mount whose `parts.body` names no `mountBodies` entry with the same `baseId` is dropped with a reason, as are bad digests or an empty piece list.
- **Loader.** `load.ts` `readModel` gets an assembled branch. It fetches the body GLB and the library through `mountPartPath`, checks SHA-256 and bytes against `IMountBodyFiles`, then calls `decodeSurfaces` and `decodePieceLibrary`, and assembles. Verified bodies and libraries sit in a bounded cache keyed by (body, level): at most 4 at board level and 2 at studio level. Concurrent readers share one fetch, and an abort draws nothing.
- **Mount identity.** Every assembled part carries the mount ID as `assetId`.

### H. Pipeline (workstream 3)

- **Builder.** `scripts/miniatures/mounts/build.ts` gains `--parts <stagingDir>`. That writes each bare body GLB (the bytes already encoded at `build.ts:190-195`), the libraries through `encodePieceLibrary`, and manifest version 2. The builder:
  - keeps the in-memory full-assembly encode for the approval comparison;
  - asserts that a repeated piece key has identical bytes;
  - refuses an approval label `bare`;
  - leaves `public/miniature-mounts/manifest.json` unchanged.
- **Assembler output.** `assemble.ts` exposes `placeSeatPieces` output as `{ key, surfaces }[]`, in placement order, with no geometry change.
- **Hardpoint tables.** New `scripts/miniatures/mounts/hardpoints.ts` with `--check`, run as `npm run miniatures:hardpoints`, plus the hand-authored `scripts/miniatures/mounts/seatSections.json` (body → seat → `SectionId`). It writes the generated `src/components/gameplay/miniatureHierarchy/data/preparedHardpoints.json`. New `src/components/gameplay/miniatureHierarchy/preparedHardpointRegistry.ts` exports `PREPARED_HARDPOINTS = createHardpointRegistry(json)`.
- **Fetch.** `scripts/miniatures/fetch/manifests.ts` parses version 2 and validates it through `mountPartsErrors`. For an assembled mount, `expectedBundles` lists the body and library members instead of the mesh pair. In `bundle.ts`, `KINDS` accepts `.pieces.bin`, while `safeTarget` still rejects unknown extensions and nesting. `types.ts`, `cleanup.ts` and `scripts/miniatures/output.ts` (`checkName`) take the new names.
- **Test support.** `modelFiles.test-support.ts` (`firstMissingFile`) iterates body and library files for assembled mounts.
- **Verifier.** `scripts/miniatures/verify.ts` assembles mounts through `assembleMount`, re-encodes with `encodeMiniature`, and compares against the virtual `board` and `studio` SHA-256, bytes and triangles. It then runs the existing visor and pose checks, and prints body, library, mount and level counts. Zero mounts fails.
- **Parity test.** New `scripts/miniatures/__tests__/mountParts.test.ts`, model-gated. It covers 42 mounts × 2 levels for digest and encode parity, and three negative controls: a dropped triangle, a vertex moved by 1e-3, and a piece in the wrong group. Each control must fail and name the design, level and check.

## File ownership matrix

Each file has exactly one owner. An author edits only its own files. A request for a change in another owner's file goes to that owner on the board. The architect owns this change folder. Authors report evidence and do not edit `tasks.md`.

| Owner | Files (new = N, changed = C) |
| --- | --- |
| **hierarchy-dev** (WS1) | N `src/components/gameplay/miniatureHierarchy/{sectionHierarchy,frames,hardpoints,hardpointRegistry}.ts` and `miniatureHierarchy/__tests__/{sectionHierarchy,frames,hardpoints,hardpointRegistry}.test.ts`; N `src/components/gameplay/miniatureAssets/surfaces.ts`, `miniatureAssets/__tests__/surfaces.test.ts`; C `scripts/miniatures/mounts/geometry.ts` (re-export only); C `scripts/miniatures/mounts/contract.ts` (frame math replaced by re-exports only) |
| **runtime-dev** (WS2a) | C `src/components/gameplay/tabletop/mechKitParts.ts` (optional field); N `src/components/gameplay/miniatureWorkshop/sectionTags.ts`; C `miniatureWorkshop/sculpture/buildSculpture.ts`, `miniatureWorkshop/loadout/equippedModel.ts`, plus any workshop builder file that needs a tag hook; C `battleMiniatures/{requests,BattleMiniatures,loadBattleParts,mapEquipment,boardScale}.ts(x)`; N `battleMiniatures/omittedParts.ts`; C `soloBattle/SoloBattleBoard.tsx`; all tests under `tabletop/__tests__/`, `miniatureWorkshop/__tests__/`, `battleMiniatures/__tests__/` and `soloBattle/__tests__/` |
| **mount-runtime-dev** (WS2b) | N `src/components/gameplay/miniatureAssets/{pieceLibrary,assembleMount}.ts`; C `miniatureAssets/{decode,load,pack,catalog}.ts`, `ModelSource.tsx`; all tests under `miniatureAssets/__tests__/` except `surfaces.test.ts` (WS1) and `modelFiles.test-support.ts` (WS3) |
| **pipeline-dev** (WS3) | C `scripts/miniatures/mounts/{build,assemble}.ts`; N `scripts/miniatures/mounts/{hardpoints.ts,seatSections.json}`; N `src/components/gameplay/miniatureHierarchy/data/preparedHardpoints.json`, `miniatureHierarchy/preparedHardpointRegistry.ts`, `miniatureHierarchy/__tests__/preparedHardpointRegistry.test.ts`; C `scripts/miniatures/fetch/{manifests,bundle,types,cleanup}.ts`, `scripts/miniatures/output.ts`, `scripts/miniatures/verify.ts`; C `src/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support.ts`; N `scripts/miniatures/__tests__/mountParts.test.ts` and fetch/verify test updates; C `package.json` (script only); C `config/jest/test-durations.json` (sole editor) |

Never edited by anyone in this change:

- the Phase 6 files TopBar, `BattleView3D/*` and CompactBattle;
- `public/**`, including both manifests;
- `config/miniature-packs.json`;
- the combat, session, replay and multiplayer code;
- the body recipes `scripts/miniatures/mounts/bodies/*.json`.

**Merge order.**

1. WS1 (`hierarchy-dev`) merges first, because both WS2a, WS2b and WS3 import it.
2. WS2a (`runtime-dev`) and WS2b (`mount-runtime-dev`) have zero file overlap and merge next in either order (`loadBattleParts.ts` calls `loadModel` with its unchanged signature).
3. WS3 (`pipeline-dev`) runs `git fetch origin` and `git merge origin/main` after WS1 and WS2b land.

Before that, WS2a, WS2b and WS3 code against the frozen signatures above. Tests that import another workstream's new exports wait for that workstream's merge.

## Supersession and archive order

| Text in `roll-out-prepared-weapon-mounts/specs/unit-sprite-system` | This change |
| --- | --- |
| Prepared Weapon Mount Delivery: "The nine pilot appearances SHALL stay complete pairs" | MODIFIED: every approved mount may assemble, pilots included (ruling of 19 December 2026) |
| same: "a per-design additions file at each level … SHALL name the exact prepared body revision" | One piece library per body and level, plus piece keys. The body revision is pinned by `mountBodies[].{board,studio}.sha256` and `surfaceHash`. |
| Prepared Weapon Mount Split Equivalence: the 1e-4 and 1e-3 tolerances, pixel and silhouette thresholds | Replaced by bitwise `surfaceDigest` equality and re-encoded GLB equality |
| Tasks 2.1–2.3 and 8.1–8.3 there | Delivered by this change's tasks 3.x and 4.x |

The two MODIFIED deltas name requirements that become canonical only when `roll-out-prepared-weapon-mounts` archives. The archive order is therefore strict:

1. Archive `render-battle-miniatures`.
2. Archive `roll-out-prepared-weapon-mounts`.
3. Archive this change. Its MODIFIED deltas then apply to canonical text.

## Stop conditions

Stop and report to the coordinator, without working around the problem, when:

- any assembled digest differs from its `surfaceHashes` value, or a negative control passes;
- adding `section` or `hardpointId` would change a committed fixture, golden, snapshot or digest (invariant 8);
- a test shows section loss, a destroyed location, a mount or a fitting requested for a unit the viewer may not see in detail;
- tokens and `destroyedLocations` cannot be shown to come from the same session snapshot;
- a session, save, replay or golden changes;
- the gallery or mount manifest under `public/` would change, or the pin would move;
- a change to a Phase 6 file would be needed.

## Risks / Trade-offs

- **Tag coverage.** Procedural studies use ad hoc part IDs. Within one location, a part that spans a joint stays with its proximal section, so removing only a hand can leave a fused forearm and hand. Across locations, the distal rule makes location loss remove the fused part. The core exception keeps a part fused with the center torso, such as a torso cast with its head, which then survives the head's loss. The coverage test lists those parts so they can be split in a later change.
- **Visual change on loss.** A mounted unit switches to the procedural body after its first disclosed loss. That is intended: the print cannot show the loss truthfully.
- **Order sensitivity.** A piece list out of placement order changes the digest. The assembler fails closed, and the parity test pins the order.
- **Cache memory.** Bodies and libraries add memory per base. The bounds are explicit counts.
- **Licensing.** Bodies and libraries carry the same credits as the mount GLBs. This is not legal advice.
