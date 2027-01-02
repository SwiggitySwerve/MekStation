/**
 * Which seat shapes may use each special fitting.
 * @spec docs/miniature-weapon-mounts.md
 */
import { MechPartGroup } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';

import type { FrameVec3 } from './frames';

import { isLauncherStyle } from '../miniatureAssets/weapons/layout';
import { reachesCut } from './boundedClip';
import { isFiniteVec3, isRecord } from './hardpointGeometry';
import {
  ChassisSource,
  HardpointFacing,
  HardpointAnchorKind,
  SeatRole,
  SectionCutMode,
  type ISectionCut,
  HEEL_INSET,
} from './hardpointTypes';
import {
  isSideTorso,
  SectionId,
  sectionParent,
  sectionSubtree,
} from './sectionHierarchy';

/** A LAM retains its configuration and uses its walking section tree. */
export function isGalleryConfiguration(
  value: unknown,
): value is MechConfiguration {
  return (
    value === MechConfiguration.BIPED ||
    value === MechConfiguration.LAM ||
    value === MechConfiguration.TRIPOD ||
    value === MechConfiguration.QUAD ||
    value === MechConfiguration.QUADVEE
  );
}

/** A turret can turn above a fixed cockpit. Follow the measured visor cut
 * for that seat, and keep all hardware on a rigid print in the lower group. */
export function gallerySeatGroup(
  location: MechLocation,
  rigid: boolean,
  cuts: readonly ISectionCut[],
): MechPartGroup {
  if (rigid || isUntwistedLegWeaponLocation(location))
    return MechPartGroup.Lower;
  if (location === MechLocation.HEAD) {
    const head = cuts.filter((cut) => cut?.section === SectionId.HEAD);
    if (head.length && head.every((cut) => cut.group === MechPartGroup.Lower))
      return MechPartGroup.Lower;
  }
  return MechPartGroup.Upper;
}

/** A retained arm panel belongs to a complete detachable launcher pod.
 * Its embedded seat must leave inside the same bounded shell selection. */
function isArmPod(
  hp: Record<string, unknown>,
  cuts: readonly ISectionCut[],
): boolean {
  if (
    (hp.section !== SectionId.LEFT_UPPER_ARM &&
      hp.section !== SectionId.RIGHT_UPPER_ARM) ||
    !isRecord(hp.anchor) ||
    !isRecord(hp.anchor.rest)
  )
    return false;
  const { origin } = hp.anchor.rest;
  if (!isFiniteVec3(origin)) return false;
  return cuts.some((cut) => {
    if (
      cut?.section !== hp.section ||
      cut.group !== hp.group ||
      cut.mode !== SectionCutMode.REMOVE_SHELLS ||
      !isFiniteVec3(cut.plane?.point) ||
      !isFiniteVec3(cut.plane?.normal) ||
      !isFiniteVec3(cut.bounds?.lo) ||
      !isFiniteVec3(cut.bounds?.hi)
    )
      return false;
    const { lo, hi } = cut.bounds;
    return (
      origin.every((v, i) => lo[i] <= v && v <= hi[i]) &&
      reachesCut({ lo: origin, hi: origin }, cut.plane)
    );
  });
}

export function isFrontPanel(
  hp: Record<string, unknown>,
  podCuts: readonly ISectionCut[],
): boolean {
  return (
    hp.customOnly === true &&
    (hp.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY &&
    hp.group === MechPartGroup.Upper &&
    hp.facing === HardpointFacing.FRONT &&
    (isSideTorso(hp.section) || isArmPod(hp, podCuts)) &&
    hp.allowed === undefined &&
    hp.barrelFit === undefined &&
    hp.saddle === undefined
  );
}

/** A bare front shoulder can pivot a single box rack about its contact.
 * Shaped sockets, covers and authored supports have their own geometry. */
export function isBareShoulder(hp: unknown): boolean {
  return (
    isRecord(hp) &&
    isFrontPanel(hp, []) &&
    hp.podFace === undefined &&
    hp.emptyCover === undefined
  );
}

/** Only an unshaped, forward right torso plug on a fixed quad cab can
 * carry the measured three-laser bracket. Other combinations stay generic. */
export function isCabLaserSeat(
  hp: unknown,
  configuration: unknown,
  rigid: boolean,
): boolean {
  if (!isRecord(hp) || !isRecord(hp.anchor) || !isRecord(hp.anchor.rest))
    return false;
  const { forward, up } = hp.anchor.rest;
  return (
    rigid &&
    configuration === MechConfiguration.QUAD &&
    hp.customOnly === true &&
    hp.group === MechPartGroup.Lower &&
    hp.location === MechLocation.RIGHT_TORSO &&
    hp.section === SectionId.RIGHT_TORSO &&
    hp.facing === HardpointFacing.FRONT &&
    hp.role === SeatRole.PRIMARY &&
    hp.anchor.kind === HardpointAnchorKind.SEAT &&
    hp.collarFront === 1 &&
    hp.allowed === undefined &&
    hp.barrelFit === undefined &&
    hp.podFace === undefined &&
    hp.saddle === undefined &&
    hp.emptyCover === undefined &&
    hp.launcherGrade === undefined &&
    isFiniteVec3(forward) &&
    forward[1] === 1 &&
    isFiniteVec3(up) &&
    up[2] === 1
  );
}

/** An offline quad can have a fixed barrel below its visor while the
 * matching side weapons turn with the turret. The entire measured bore
 * must occupy the center gap above both front thighs, clear of the head. */
export function fixedHullBore(
  hp: Record<string, unknown>,
  cuts: readonly ISectionCut[],
): boolean {
  const fit = hp.barrelFit;
  if (
    hp.location !== MechLocation.CENTER_TORSO ||
    hp.section !== SectionId.CENTER_TORSO ||
    hp.facing !== HardpointFacing.FRONT ||
    hp.role !== SeatRole.PRIMARY ||
    !isRecord(hp.anchor) ||
    hp.anchor.kind !== HardpointAnchorKind.SEAT ||
    !isRecord(hp.anchor.rest) ||
    !isRecord(fit) ||
    fit.estimated !== undefined ||
    typeof fit.front !== 'number' ||
    typeof fit.width !== 'number' ||
    typeof fit.height !== 'number'
  )
    return false;
  const { origin, forward, scale } = hp.anchor.rest;
  if (
    !isFiniteVec3(origin) ||
    !isFiniteVec3(forward) ||
    typeof scale !== 'number' ||
    forward[1] <= 0
  )
    return false;
  const slice = (section: SectionId, normal: FrameVec3) => {
    const matches = cuts.filter((c) => c?.section === section);
    const [c] = matches;
    if (
      matches.length === 1 &&
      c.group === MechPartGroup.Lower &&
      c.mode === SectionCutMode.CLIP_AND_CAP &&
      c.clipBounds === true &&
      isFiniteVec3(c.bounds?.lo) &&
      isFiniteVec3(c.bounds?.hi) &&
      isFiniteVec3(c.plane?.normal) &&
      isFiniteVec3(c.plane?.point) &&
      normal.every((n, i) => c.plane.normal[i] === n)
    )
      return { bounds: c.bounds, plane: c.plane };
    return undefined;
  };
  const head = slice(SectionId.HEAD, [0, 1, 0]);
  if (!head) return false;
  const diameter = Math.max(fit.width, fit.height);
  if (fit.front - HEEL_INSET <= 2 * diameter) return false;
  const radius = (diameter * scale) / 2;
  const distance = scale * fit.front;
  const tip = origin.map((v, i) => v + forward[i] * distance);
  const lower = Math.min(origin[2], tip[2]) - radius;
  return (
    origin[1] > Math.max(0, head.bounds.lo[1]) &&
    tip[1] <= head.bounds.hi[1] &&
    Math.min(origin[0], tip[0]) - radius >= head.bounds.lo[0] &&
    Math.max(origin[0], tip[0]) + radius <= head.bounds.hi[0] &&
    Math.max(Math.abs(origin[0]), Math.abs(tip[0])) < radius &&
    Math.max(origin[2], tip[2]) + radius < head.bounds.lo[2] &&
    [SectionId.FRONT_LEFT_THIGH, SectionId.FRONT_RIGHT_THIGH].every((id) => {
      const cut = slice(id, [0, 0, -1]);
      return (
        cut &&
        lower > cut.plane.point[2] &&
        origin[1] > cut.bounds.lo[1] &&
        tip[1] < cut.bounds.hi[1] &&
        cut.bounds.lo[0] < radius &&
        cut.bounds.hi[0] > -radius
      );
    })
  );
}

/** A launcher too large for the end of a forearm bay keeps its table tubes in
 * a frame of its own. A collar round the bay carries that frame, so each
 * bracket holds one launcher and states its frame and its collar. */
function areCollaredRacks(layouts: unknown): boolean {
  return (
    Array.isArray(layouts) &&
    layouts.every(
      (l) =>
        isRecord(l) &&
        isRecord(l.support) &&
        Array.isArray(l.slots) &&
        l.slots.length === 1 &&
        isLauncherStyle(l.slots[0]?.style) &&
        isRecord(l.slots[0].plate),
    )
  );
}

/** A forearm carries brackets of its own on a measured wrist, or as collared
 * racks round a closed bay. */
export function takesForearmLayouts(hp: Record<string, unknown>): boolean {
  if (
    hp.customOnly !== true ||
    hp.allowed !== undefined ||
    hp.group !== MechPartGroup.Upper ||
    hp.facing !== HardpointFacing.FRONT ||
    (hp.section !== SectionId.LEFT_FOREARM &&
      hp.section !== SectionId.RIGHT_FOREARM)
  )
    return false;
  if (hp.barrelFit !== undefined) return isRecord(hp.barrelFit);
  return (
    isRecord(hp.podFace) &&
    isRecord(hp.saddle) &&
    areCollaredRacks(hp.weaponLayouts)
  );
}

/** A cradle opens evenly from the center line, so the point which names it
 * stands to one side with the saddle of a half, and its partner is an ordinary
 * seat in the middle, on the same section and facing the same way. The halves
 * move their guns, so the partner has no printed bay or barrel to keep and no
 * other point shares it. Neither half follows a slope. */
export function isCradlePoint(
  hp: Record<string, unknown>,
  seats: readonly unknown[],
): boolean {
  const across = (seat: Record<string, unknown>): unknown => {
    const rest = isRecord(seat.anchor) ? seat.anchor.rest : undefined;
    return isRecord(rest) && isFiniteVec3(rest.origin)
      ? rest.origin[0]
      : undefined;
  };
  const room = hp.extraPoint;
  if (
    !isRecord(room) ||
    room.side !== undefined ||
    !isRecord(hp.saddle) ||
    hp.saddle.rake !== undefined
  )
    return false;
  const sharing = seats.filter(
    (s) =>
      isRecord(s) &&
      isRecord(s.extraPoint) &&
      s.extraPoint.cradle === room.cradle,
  );
  return (
    !!across(hp) &&
    sharing.length === 1 &&
    seats.some(
      (s) =>
        isRecord(s) &&
        s.id === room.cradle &&
        s.section === hp.section &&
        s.facing === hp.facing &&
        s.extraPoint === undefined &&
        s.weaponLayouts === undefined &&
        s.podFace === undefined &&
        s.barrelFit === undefined &&
        s.muzzle === undefined &&
        across(s) === 0,
    )
  );
}

/** A gun pod without a forearm or hand is itself the terminal mounting
 * plate. Only a complete, lateral shell selector establishes that shape. */
export function isWholeArmLauncherSeat(table: unknown, hp: unknown): boolean {
  if (
    !isRecord(table) ||
    !isRecord(hp) ||
    table.source !== ChassisSource.GALLERY_CANDIDATE ||
    table.configuration !== MechConfiguration.BIPED ||
    table.rigid !== undefined ||
    !Array.isArray(table.joints) ||
    table.joints.length ||
    !Array.isArray(table.sections) ||
    !Array.isArray(table.sectionCuts) ||
    (hp.section !== SectionId.LEFT_UPPER_ARM &&
      hp.section !== SectionId.RIGHT_UPPER_ARM) ||
    hp.group !== MechPartGroup.Upper ||
    hp.facing !== HardpointFacing.FRONT ||
    hp.customOnly !== true ||
    hp.allowed !== undefined ||
    (hp.role ?? SeatRole.PRIMARY) !== SeatRole.PRIMARY ||
    !isRecord(hp.barrelFit) ||
    hp.barrelFit.estimated !== undefined ||
    hp.barrelFit.sleeveWells !== undefined ||
    !isRecord(hp.anchor) ||
    !isRecord(hp.anchor.rest) ||
    !isFiniteVec3(hp.anchor.rest.origin)
  )
    return false;
  for (
    let parent = sectionParent(hp.section);
    parent;
    parent = sectionParent(parent)
  )
    if (!table.sections.includes(parent)) return false;
  const branch = sectionSubtree(hp.section, MechConfiguration.BIPED);
  const present = table.sections.filter((s) => branch.includes(s));
  const cuts = table.sectionCuts.filter((c) => branch.includes(c?.section));
  const [cut] = cuts;
  const sign = hp.section === SectionId.LEFT_UPPER_ARM ? -1 : 1;
  return (
    present.length === 1 &&
    present[0] === hp.section &&
    cuts.length === 1 &&
    cut.section === hp.section &&
    cut.group === hp.group &&
    cut.mode === SectionCutMode.REMOVE_SHELLS &&
    cut.bounds === undefined &&
    isFiniteVec3(cut.plane?.point) &&
    isFiniteVec3(cut.plane?.normal) &&
    cut.plane.normal[0] === sign &&
    cut.plane.normal[1] === 0 &&
    cut.plane.normal[2] === 0 &&
    sign * cut.plane.point[0] > 0 &&
    sign * (hp.anchor.rest.origin[0] - cut.plane.point[0]) > 0
  );
}

/** A terminal arm pod can take one launcher in each reviewed pose. */
export function takesWholeArmLayouts(
  table: unknown,
  hp: Record<string, unknown>,
): boolean {
  return (
    isWholeArmLauncherSeat(table, hp) &&
    Array.isArray(hp.weaponLayouts) &&
    hp.weaponLayouts.every(
      (l) =>
        Array.isArray(l?.slots) &&
        l.slots.length === 1 &&
        isLauncherStyle(l.slots[0]?.style),
    )
  );
}

/** Ordinary gallery seats can opt in to banks without enabling unrelated poses. */
export function onlyBanks(layouts: unknown): boolean {
  return (
    Array.isArray(layouts) &&
    layouts.every((layout) => isRecord(layout) && layout.bank === true)
  );
}
