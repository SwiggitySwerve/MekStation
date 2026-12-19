/**
 * Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Segments bare surfaces when sections are omitted,
 * mounts non-omitted exterior weapons onto eligible `PRIMARY` seats with
 * deterministic `±right` fan-out on overflow, and caps unoccupied required
 * seats that declare an `emptyCover`.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import type { IFrame } from '../miniatureHierarchy/frames';
import type {
  IChassisHardpointTable,
  IHardpoint,
  ISeatAnchor,
} from '../miniatureHierarchy/hardpoints';
import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IMiniatureSurface, MiniatureLevel } from './format';
import type { ModuleStyle } from './weapons';

import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import { cross } from '../miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  hardpointOmitted,
  SeatRole,
} from '../miniatureHierarchy/hardpoints';
import { effectiveSection } from '../miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { partsFromSurfaces } from './decode';
import { merge } from './surfaces';
import {
  MountLevel,
  sculpt,
  surfaces,
  transformByFrame,
} from './weaponGeometry';
import { sculptModule } from './weapons';
import { weaponModuleStyle } from './weaponStyle';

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
  /** Hardpoint IDs that received a flush cover plate because they were unoccupied. */
  readonly emptyCovers: readonly string[];
}

type SeatHardpoint = IHardpoint & { readonly anchor: ISeatAnchor };

const FANOUT_SPACING = 0.22;

function fanOutFrame(rest: IFrame, slotIndex: number): IFrame {
  if (slotIndex === 0) return rest;
  const right = cross(rest.forward, rest.up);
  const rank = Math.ceil(slotIndex / 2);
  const sign = slotIndex % 2 === 1 ? 1 : -1;
  const shift = sign * rank * FANOUT_SPACING * rest.scale;
  return {
    ...rest,
    origin: [
      rest.origin[0] + right[0] * shift,
      rest.origin[1] + right[1] * shift,
      rest.origin[2] + right[2] * shift,
    ],
  };
}

export function assembleCustomMount(
  input: ICustomMountInput,
): ICustomMountResult {
  const omitted = input.omittedSections ?? [];
  const omittedSet = new Set<SectionId>(omitted);
  const mountLevel =
    input.level === 'studio' ? MountLevel.Studio : MountLevel.Board;

  // 1. Segment bare body surfaces first when omittedSections is non-empty.
  // When empty, segmentBodySurfaces returns input.bodySurfaces by exact reference.
  const { surfaces: bodyAfterCut } = segmentBodySurfaces(
    input.bodySurfaces,
    omitted,
    input.table.sectionCuts,
  );

  // 2. Select non-omitted PRIMARY seat hardpoints (skipping ALTERNATE & CLEAR_ONLY).
  const eligibleSeats = input.table.hardpoints.filter(
    (hp): hp is SeatHardpoint =>
      hp.anchor.kind === HardpointAnchorKind.SEAT &&
      (hp.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY &&
      !hardpointOmitted(hp, omitted),
  );

  const occupiedCount = new Map<string, number>();
  const placements: ICustomWeaponPlacement[] = [];
  const placedSurfaces: IMiniatureSurface[] = [];

  // 3. Assign and sculpt each non-omitted exterior weapon.
  for (const mount of input.loadout) {
    if (!mount.location) continue;
    const style = weaponModuleStyle(mount);
    if (!style) continue;

    const locSection = effectiveSection(undefined, mount.location);
    if (locSection && omittedSet.has(locSection)) continue;

    const desiredFacing = mount.isRearMounted
      ? HardpointFacing.REAR
      : HardpointFacing.FRONT;
    const inLocation = eligibleSeats.filter(
      (hp) => hp.location === mount.location,
    );
    const facingMatched = inLocation.filter(
      (hp) => hp.facing === desiredFacing,
    );
    const candidates =
      facingMatched.length > 0
        ? facingMatched
        : desiredFacing === HardpointFacing.REAR
          ? inLocation.filter((hp) => hp.facing === HardpointFacing.FRONT)
          : [];
    if (candidates.length === 0) continue;

    // Pick the least-occupied candidate seat (ties broken by table order).
    let seat = candidates[0];
    let minCount = occupiedCount.get(seat.id) ?? 0;
    for (let i = 1; i < candidates.length; i++) {
      const c = occupiedCount.get(candidates[i].id) ?? 0;
      if (c < minCount) {
        seat = candidates[i];
        minCount = c;
      }
    }

    occupiedCount.set(seat.id, minCount + 1);
    const placedFrame = fanOutFrame(seat.anchor.rest, minCount);
    const rawWeapon = surfaces(
      sculpt(mountLevel, (f) => sculptModule(f, style)),
      seat.group,
    );
    for (const s of transformByFrame(rawWeapon, placedFrame)) {
      placedSurfaces.push(s);
    }
    placements.push({
      instanceId: mount.instanceId,
      hardpointId: seat.id,
      section: effectiveSection(seat.section, mount.location) ?? seat.section,
      style,
    });
  }

  // 4. Cap any unoccupied eligible seat carrying an emptyCover specification.
  const emptyCovers: string[] = [];
  for (const seat of eligibleSeats) {
    if ((occupiedCount.get(seat.id) ?? 0) > 0 || !seat.emptyCover) continue;
    const { width, height, depth, material } = seat.emptyCover;
    const coverMat = material ?? M.Armor;
    const edge = Math.min(0.06, width * 0.15, depth * 0.15, height * 0.15);
    const rawCover = surfaces(
      sculpt(mountLevel, (f) => {
        f.block(
          'empty-cover',
          coverMat,
          [0, depth / 2, 0],
          [width, depth, height],
          edge,
          0.08,
        );
      }),
      seat.group,
    );
    for (const s of transformByFrame(rawCover, seat.anchor.rest)) {
      placedSurfaces.push(s);
    }
    emptyCovers.push(seat.id);
  }

  // 5. Merge body + weapon/cover surfaces and build authored parts.
  const mergedSurfaces =
    placedSurfaces.length === 0
      ? bodyAfterCut
      : merge([...bodyAfterCut, ...placedSurfaces]);
  const parts = partsFromSurfaces(input.assetId, mergedSurfaces);

  return {
    parts,
    surfaces: mergedSurfaces,
    placements,
    emptyCovers,
  };
}
