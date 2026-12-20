/**
 * Pure runtime custom loadout hot-swap & section-destruction assembler on a
 * real artist bare body. Segments bare surfaces when sections are omitted,
 * mounts non-omitted exterior weapons onto eligible `PRIMARY` seats with
 * spacing fitted to each mount, and caps unoccupied required
 * seats that declare an `emptyCover`.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '../miniatureHierarchy/hardpoints';
import type { SectionId } from '../miniatureHierarchy/sectionHierarchy';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IAuthoredPart } from '../miniatureWorkshop/sculpture/surface';
import type { IMiniatureSurface, MiniatureLevel } from './format';
import type { ModuleStyle } from './weapons';

import { segmentBodySurfaces } from '../miniatureHierarchy/bodySegmentation';
import {
  HardpointAnchorKind,
  HardpointFacing,
  hardpointOmitted,
  SeatRole,
} from '../miniatureHierarchy/hardpoints';
import { effectiveSection } from '../miniatureHierarchy/sectionHierarchy';
import { partsFromSurfaces } from './decode';
import { seatHardware } from './seatHardware';
import { merge } from './surfaces';
import { MountLevel } from './weaponGeometry';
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

export function assembleCustomMount(
  input: ICustomMountInput,
): ICustomMountResult {
  const omitted = input.omittedSections ?? [];
  const omittedSet = new Set<SectionId>(omitted);
  const mountLevel =
    input.level === 'studio' ? MountLevel.Studio : MountLevel.Board;

  // Segment bare body surfaces first when omittedSections is non-empty.
  // When empty, segmentBodySurfaces returns input.bodySurfaces by exact reference.
  const { surfaces: bodyAfterCut } = segmentBodySurfaces(
    input.bodySurfaces,
    omitted,
    input.table.sectionCuts,
  );

  // Select non-omitted PRIMARY seat hardpoints (skipping ALTERNATE & CLEAR_ONLY).
  const eligibleSeats = input.table.hardpoints.filter(
    (hp): hp is ISeatHardpoint =>
      hp.anchor.kind === HardpointAnchorKind.SEAT &&
      (hp.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY &&
      !hardpointOmitted(hp, omitted),
  );

  const occupants = new Map<ISeatHardpoint, ModuleStyle[]>();
  const placements: ICustomWeaponPlacement[] = [];
  const placedSurfaces: IMiniatureSurface[] = [];

  // Assign first so each pod knows how much space its occupants can use.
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
    let minCount = occupants.get(seat)?.length ?? 0;
    for (let i = 1; i < candidates.length; i++) {
      const c = occupants.get(candidates[i])?.length ?? 0;
      if (c < minCount) {
        seat = candidates[i];
        minCount = c;
      }
    }

    const styles = occupants.get(seat) ?? [];
    styles.push(style);
    occupants.set(seat, styles);
    placements.push({
      instanceId: mount.instanceId,
      hardpointId: seat.id,
      section: effectiveSection(seat.section, mount.location) ?? seat.section,
      style,
    });
  }

  const emptyCovers: string[] = [];
  for (const seat of eligibleSeats) {
    const styles = occupants.get(seat) ?? [];
    if (!styles.length && !seat.emptyCover) continue;
    if (!styles.length) emptyCovers.push(seat.id);
    const hardware = seatHardware(seat, styles, mountLevel);
    placedSurfaces.push(...hardware.supports, ...hardware.weapons.flat());
  }

  // Merge body + weapon/cover surfaces and build authored parts.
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
