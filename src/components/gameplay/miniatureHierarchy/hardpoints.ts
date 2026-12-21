/**
 * Single-owner per-chassis hardpoint table schema, validator, and omission
 * predicate unifying procedural recipes and prepared mount bodies.
 * @spec openspec/changes/chassis-hardpoint-hierarchy-and-hotswap/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  MechPartGroup,
  type MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { isUntwistedLegWeaponLocation } from '@/utils/gameplay/weaponMountFiringArc';
import { getLocationsForConfiguration } from '@/utils/mech/mechLocationRegistry';

import type { ModuleStyle } from '../miniatureAssets/weapons/styles';
import type { FrameVec3, IFrame, ISectionJoint } from './frames';
import type { IPodProfile } from './podProfile';
import type { IWeaponLayout } from './weaponLayouts';

import { isLauncherStyle } from '../miniatureAssets/weapons/layout';
import { reachesCut } from './boundedClip';
import { isCabLaserLayout } from './cabLaserLayout';
import {
  isFiniteVec3,
  isRecord,
  validateFrame,
  validateSeatGeometry,
} from './hardpointGeometry';
import {
  SectionId,
  effectiveSection,
  sectionParent,
  sectionSubtree,
  sectionTreeForConfiguration,
} from './sectionHierarchy';

export enum ChassisSource {
  PROCEDURAL_RECIPE = 'procedural-recipe',
  PREPARED_BODY = 'prepared-body',
  GALLERY_CANDIDATE = 'gallery-candidate',
}

/** Configurations with a physical section tree for gallery preparation. */
export function isGalleryConfiguration(
  value: unknown,
): value is Exclude<MechConfiguration, MechConfiguration.LAM> {
  return (
    value === MechConfiguration.BIPED ||
    value === MechConfiguration.TRIPOD ||
    value === MechConfiguration.QUAD ||
    value === MechConfiguration.QUADVEE
  );
}

export enum HardpointFacing {
  FRONT = 'front',
  REAR = 'rear',
}

export enum HardpointAnchorKind {
  SEAT = 'seat',
  PROCEDURAL = 'procedural',
}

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
  /** Also cap the walls where the removed half-space meets its bounding box. */
  readonly clipBounds?: boolean;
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

export interface IEmptyCoverSpec {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly material?: MechPartMaterial;
  /** A measured closed door remains on the artist body. The dimensions
   * still provide backing for a fitted weapon. */
  readonly retainDoor?: true;
}

/** Empty seats need a plate only when the artist body has no door. */
export function needsEmptyCover(seat: IHardpoint): boolean {
  return !!seat.emptyCover && seat.emptyCover.retainDoor !== true;
}

/** Gallery plug origins sit this far behind the armor in local seat units. */
export const HEEL_INSET = 0.44;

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

function isFrontPanel(
  hp: Record<string, unknown>,
  podCuts: readonly ISectionCut[],
): boolean {
  return (
    hp.customOnly === true &&
    (hp.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY &&
    hp.group === MechPartGroup.Upper &&
    hp.facing === HardpointFacing.FRONT &&
    (hp.section === SectionId.LEFT_TORSO ||
      hp.section === SectionId.RIGHT_TORSO ||
      isArmPod(hp, podCuts)) &&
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

/** Opening of an existing launcher housing, in the seat's own coordinates. */
export interface IPodFace {
  readonly width: number;
  readonly height: number;
  readonly front: number;
  /** A flat gallery trim closed the housing at the measured contact. */
  readonly cutCap?: true;
  /** Gallery candidates only. Measured perimeter and ports in seat coordinates. */
  readonly profile?: IPodProfile;
}

/** A trimmed insert's backing extends behind the anchor by the same
 * distance as the cap lies ahead of it. Return the lip-to-cap distance. */
export function cutCapDepth(front: number, backing: number): number {
  return front - (backing - front);
}

/** Artist barrel envelope in seat coordinates. Front is the muzzle plane
 * measured from the buried heel, along the seat's own forward axis. */
export interface IBarrelFit {
  readonly width: number;
  readonly height: number;
  readonly front: number;
  /** Radius of a measured round arm opening. Width and height describe its
   * inscribed square backing, in the same seat coordinates. */
  readonly socketRadius?: number;
  /** The envelope belongs to a whole multi-port sleeve. A single gun
   * replacing a shallow face must keep its own shaft proportions. */
  readonly sleeveWells?: number;
  /** Both meshes agree on size but do not establish an independent bore. */
  readonly estimated?: true;
  /** Transverse clearance for individual tubes sharing a tight housing. */
  readonly housingScale?: number;
  /** A recessed opening may constrain only some replacement muzzles.
   * Without this list, housingScale applies to every gun on the seat. */
  readonly housingStyles?: readonly ModuleStyle[];
  /** Only the listed styles need to reach a measured projecting lip.
   * Keep the original muzzle plane for every other substitution. */
  readonly rim?: {
    readonly front: number;
    readonly styles: readonly ModuleStyle[];
  };
}

/** Bearing block of a side-mounted weapon, in seat coordinates. */
export interface ISeatSaddle {
  readonly center: FrameVec3;
  readonly size: FrameVec3;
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
  /** Seat id, or `${locationSlug}/${facing}` for procedural hardpoints. */
  readonly id: string;
  readonly section: SectionId;
  readonly location: MechLocation;
  readonly facing: HardpointFacing;
  readonly group: MechPartGroup;
  readonly anchor: HardpointAnchor;
  /** Seat `allowed` weapon keys (prepared bodies). */
  readonly allowed?: readonly string[];
  /** Defaults to `SeatRole.PRIMARY` when omitted. */
  readonly role?: SeatRole;
  /** True for reviewed seats authored in `bodyCuts.json` for custom hot-swap. */
  readonly customOnly?: boolean;
  /** Backing geometry for a mounted weapon or an empty seat cover. */
  readonly emptyCover?: IEmptyCoverSpec;
  readonly podFace?: IPodFace;
  readonly barrelFit?: IBarrelFit;
  /** Vertical setback per unit of rise on a bare shoulder patch. Only
   * a single free launcher follows this slope, pivoting at the armor. */
  readonly launcherGrade?: number;
  /** Reviewed child poses for known weapon combinations on this attachment. */
  readonly weaponLayouts?: readonly IWeaponLayout[];
  readonly saddle?: ISeatSaddle;
  /** Local Y of the armor or collar in front of a recessed plug. */
  readonly collarFront?: number;
}

export interface ISeatHardpoint extends IHardpoint {
  readonly anchor: ISeatAnchor;
}

/** Only a primary seat is an independently available attachment. */
export function isPrimarySeat(hp: IHardpoint): hp is ISeatHardpoint {
  return (
    hp.anchor.kind === HardpointAnchorKind.SEAT &&
    (hp.role ?? SeatRole.PRIMARY) === SeatRole.PRIMARY
  );
}

export interface IChassisHardpointTable {
  readonly version: 1;
  /** Recipe referenceId, or prepared body recipe id. */
  readonly chassisId: string;
  readonly source: ChassisSource;
  readonly configuration: MechConfiguration;
  /** A rigid gallery print moves as one lower group. */
  readonly rigid?: true;
  /** Physically present sections, canonical order. */
  readonly sections: readonly SectionId[];
  /** Per-section rest joints; empty array when joints are not authored. */
  readonly joints: readonly ISectionJoint[];
  readonly hardpoints: readonly IHardpoint[];
  /** Calibrated per-chassis anatomical section cuts on the real artist mesh. */
  readonly sectionCuts?: readonly ISectionCut[];
}

const SOURCE_VALUES: ReadonlySet<string> = new Set(
  Object.values(ChassisSource),
);
const FACING_VALUES: ReadonlySet<string> = new Set(
  Object.values(HardpointFacing),
);
const GROUP_VALUES: ReadonlySet<string> = new Set(Object.values(MechPartGroup));
const SEAT_ROLE_VALUES: ReadonlySet<string> = new Set(Object.values(SeatRole));
const CUT_MODE_VALUES: ReadonlySet<string> = new Set(
  Object.values(SectionCutMode),
);

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isSectionId(
  value: unknown,
  allowed: ReadonlySet<string>,
): value is SectionId {
  return typeof value === 'string' && allowed.has(value);
}

export enum GalleryCutRole {
  PRIMARY = 'primary',
  LEG_DETAIL = 'leg-detail',
  WAIST_TRIM = 'waist-trim',
}

/** A conversion waist above the leg armor leaves the underside of the
 * torso in the lower group. A side torso may clip that band with a
 * vertical plane through its own upper wall, above a floor and with capped
 * walls. A tilted wall is met where it crosses the plane's point. */
function waistTrim(
  cut: Record<string, unknown>,
  node: SectionId,
  cuts: readonly ISectionCut[],
): boolean {
  if (
    (node !== SectionId.LEFT_TORSO && node !== SectionId.RIGHT_TORSO) ||
    cut.group !== MechPartGroup.Lower ||
    cut.mode !== SectionCutMode.CLIP_AND_CAP ||
    cut.clipBounds !== true ||
    !isRecord(cut.plane) ||
    !isRecord(cut.bounds)
  )
    return false;
  const { lo, hi } = cut.bounds;
  const { normal, point } = cut.plane;
  if (
    !isFiniteVec3(lo) ||
    !isFiniteVec3(hi) ||
    !isFiniteVec3(normal) ||
    !isFiniteVec3(point) ||
    !lo.every((v, i) => v < hi[i]) ||
    Math.abs(normal[0]) !== 1 ||
    normal[1] !== 0 ||
    normal[2] !== 0
  )
    return false;
  return cuts.some((c) => {
    if (
      c?.section !== node ||
      c.group !== MechPartGroup.Upper ||
      c.mode !== SectionCutMode.CLIP_AND_CAP ||
      !isRecord(c.plane) ||
      !isFiniteVec3(c.plane.point) ||
      !isFiniteVec3(c.plane.normal) ||
      Math.sign(c.plane.normal[0]) !== normal[0]
    )
      return false;
    const n = c.plane.normal,
      p = c.plane.point;
    const length = Math.hypot(n[0], n[1], n[2]);
    const offset =
      n[0] * (point[0] - p[0]) +
      n[1] * (point[1] - p[1]) +
      n[2] * (point[2] - p[2]);
    return length > 0 && Math.abs(offset / length) <= 1e-6;
  });
}

/** The source print can carry a detached sliver of a thigh above the
 * twist joint. Require the normal lower leg cut too. The mesh audit must
 * prove that every selected upper shell belongs to that exact leg. */
export function galleryCutRole(
  cut: unknown,
  configuration: MechConfiguration,
  rigid: boolean,
  cuts: readonly ISectionCut[],
): GalleryCutRole | undefined {
  if (!isRecord(cut)) return;
  const node = sectionTreeForConfiguration(configuration).find(
    (n) => n.id === cut.section,
  );
  if (!node) return;
  if (cut.group === gallerySeatGroup(node.location, rigid, cuts))
    return GalleryCutRole.PRIMARY;
  if (
    !rigid &&
    configuration === MechConfiguration.BIPED &&
    waistTrim(cut, node.id, cuts)
  )
    return GalleryCutRole.WAIST_TRIM;
  if (
    rigid ||
    configuration !== MechConfiguration.BIPED ||
    (node.id !== SectionId.LEFT_THIGH && node.id !== SectionId.RIGHT_THIGH) ||
    cut.group !== MechPartGroup.Upper ||
    cut.mode !== SectionCutMode.REMOVE_SHELLS ||
    cut.clipBounds ||
    !isRecord(cut.plane) ||
    !isRecord(cut.bounds)
  )
    return;
  const { lo, hi } = cut.bounds;
  const { normal, point } = cut.plane;
  if (
    isFiniteVec3(lo) &&
    isFiniteVec3(hi) &&
    isFiniteVec3(normal) &&
    isFiniteVec3(point) &&
    lo.every((v, i) => v < hi[i]) &&
    (node.id === SectionId.LEFT_THIGH ? hi[0] < 0 : lo[0] > 0) &&
    normal[0] === 0 &&
    normal[1] === 0 &&
    normal[2] === -1 &&
    point[2] === hi[2] &&
    cuts.some((c) => c?.section === node.id && c.group === MechPartGroup.Lower)
  )
    return GalleryCutRole.LEG_DETAIL;
}

/** A prepared body may cap the walls of its upper head cut only. A cockpit
 * fused into the hull leaves its rim on the box once the cut stops above the
 * centre-torso housings, as on the Catapult C1. */
function preparedHeadCap(cut: Record<string, unknown>): boolean {
  return cut.section === SectionId.HEAD && cut.group === MechPartGroup.Upper;
}

function validateSectionCuts(
  cuts: unknown,
  errors: string[],
  sections: ReadonlySet<string>,
  rigid: boolean,
  candidate: boolean,
  configuration: MechConfiguration,
): void {
  if (!Array.isArray(cuts)) {
    errors.push('sectionCuts must be an array');
    return;
  }
  for (let i = 0; i < cuts.length; i++) {
    const cut = cuts[i];
    const where = `SectionCut[${i}]`;
    if (!isRecord(cut)) {
      errors.push(`${where}: must be an object`);
      continue;
    }
    if (!isSectionId(cut.section, sections)) {
      errors.push(`${where}: unknown section ${String(cut.section)}`);
    }
    if (typeof cut.group !== 'string' || !GROUP_VALUES.has(cut.group)) {
      errors.push(`${where}: invalid group ${String(cut.group)}`);
    } else if (
      candidate &&
      isSectionId(cut.section, sections) &&
      !galleryCutRole(cut, configuration, rigid, cuts)
    ) {
      errors.push(`${where}: wrong motion group for ${cut.section}`);
    }
    if (typeof cut.mode !== 'string' || !CUT_MODE_VALUES.has(cut.mode)) {
      errors.push(`${where}: invalid mode ${String(cut.mode)}`);
    }
    if (cut.clipBounds !== undefined && typeof cut.clipBounds !== 'boolean') {
      errors.push(`${where}: clipBounds must be a boolean`);
    } else if (
      cut.clipBounds &&
      (!(candidate || preparedHeadCap(cut)) ||
        cut.mode !== SectionCutMode.CLIP_AND_CAP ||
        !cut.bounds)
    ) {
      errors.push(
        `${where}: clipBounds requires a bounded gallery clip-and-cap cut`,
      );
    }
    if (!isRecord(cut.plane)) {
      errors.push(`${where}: plane must be an object`);
    } else {
      if (!isFiniteVec3(cut.plane.point)) {
        errors.push(`${where}: plane.point must be a finite Vec3`);
      }
      if (!isFiniteVec3(cut.plane.normal)) {
        errors.push(`${where}: plane.normal must be a finite Vec3`);
      } else {
        const len = Math.hypot(
          cut.plane.normal[0],
          cut.plane.normal[1],
          cut.plane.normal[2],
        );
        if (!(len > 0)) {
          errors.push(`${where}: plane.normal must be non-zero`);
        }
      }
    }
    if (cut.bounds !== undefined) {
      if (!isRecord(cut.bounds)) {
        errors.push(`${where}: bounds must be an object`);
      } else if (!isFiniteVec3(cut.bounds.lo) || !isFiniteVec3(cut.bounds.hi)) {
        errors.push(`${where}: bounds.lo and bounds.hi must be finite Vec3`);
      } else {
        for (let k = 0; k < 3; k++) {
          if (cut.bounds.lo[k] > cut.bounds.hi[k]) {
            errors.push(`${where}: bounds.lo[${k}] exceeds bounds.hi[${k}]`);
          }
        }
      }
    }
  }
}

/** An offline quad can have a fixed barrel below its visor while the
 * matching side weapons turn with the turret. The entire measured bore
 * must occupy the center gap above both front thighs, clear of the head. */
function fixedHullBore(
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

export function hardpointTableErrors(value: unknown): string[] {
  if (!isRecord(value)) {
    return ['Hardpoint table must be an object'];
  }
  const errors: string[] = [];

  if (value.version !== 1) {
    errors.push('Hardpoint table version must be 1');
  }
  if (!isNonEmptyString(value.chassisId)) {
    errors.push('chassisId must be a non-empty string');
  }
  if (typeof value.source !== 'string' || !SOURCE_VALUES.has(value.source)) {
    errors.push('Invalid chassis source');
  }
  const candidate = value.source === ChassisSource.GALLERY_CANDIDATE;
  const configuration = value.configuration;
  const supported =
    isGalleryConfiguration(configuration) &&
    (candidate || configuration === MechConfiguration.BIPED);
  if (!supported) {
    errors.push(
      candidate
        ? 'Unsupported gallery configuration'
        : 'configuration must be Biped',
    );
  }
  const rigid = candidate && value.rigid === true;
  if (value.rigid !== undefined && !rigid) {
    errors.push('Only gallery candidates may specify rigid: true');
  }
  const layout = supported ? configuration : MechConfiguration.BIPED;
  const locations = getLocationsForConfiguration(layout);
  const candidateCuts =
    candidate && Array.isArray(value.sectionCuts) ? value.sectionCuts : [];
  const anatomicalSections = new Set<string>(
    sectionTreeForConfiguration(layout).map((node) => node.id),
  );
  const seenSections = new Set<string>();

  if (!Array.isArray(value.sections)) {
    errors.push('sections must be an array');
  } else {
    for (const s of value.sections) {
      if (!isSectionId(s, anatomicalSections)) {
        errors.push(`Unknown section: ${String(s)}`);
      } else if (seenSections.has(s)) {
        errors.push(`Duplicate section: ${s}`);
      } else {
        seenSections.add(s);
      }
    }
  }

  // A generated seat, cut or joint may only use sections physically present
  // on this exact print. Legacy tables can describe alternate arm hardware.
  const allowedSections = candidate ? seenSections : anatomicalSections;
  if (!Array.isArray(value.joints)) {
    errors.push('joints must be an array');
  } else {
    const seenJoints = new Set<string>();
    for (let i = 0; i < value.joints.length; i++) {
      const joint = value.joints[i];
      const where = `Joint[${i}]`;
      if (!isRecord(joint)) {
        errors.push(`${where}: must be an object`);
        continue;
      }
      if (!isSectionId(joint.section, allowedSections)) {
        errors.push(`${where}: unknown section ${String(joint.section)}`);
      } else if (seenJoints.has(joint.section)) {
        errors.push(`${where}: duplicate joint for section ${joint.section}`);
      } else {
        seenJoints.add(joint.section);
        const expectedParent = sectionParent(joint.section);
        if (
          !isSectionId(joint.parent, allowedSections) ||
          joint.parent !== expectedParent
        ) {
          errors.push(
            `${where}: parent ${String(joint.parent)} disagrees with SECTION_TREE (expected ${String(expectedParent)})`,
          );
        }
      }
      validateFrame(joint.rest, where, errors);
    }
  }

  if (!Array.isArray(value.hardpoints)) {
    errors.push('hardpoints must be an array');
  } else {
    const seenIds = new Set<string>();
    for (let i = 0; i < value.hardpoints.length; i++) {
      const hp = value.hardpoints[i];
      const where =
        isRecord(hp) && isNonEmptyString(hp.id)
          ? `Hardpoint ${hp.id}`
          : `Hardpoint[${i}]`;
      if (!isRecord(hp)) {
        errors.push(`${where}: must be an object`);
        continue;
      }
      if (!isNonEmptyString(hp.id)) {
        errors.push(`${where}: id must be a non-empty string`);
      } else if (seenIds.has(hp.id)) {
        errors.push(`Duplicate hardpoint id: ${hp.id}`);
      } else {
        seenIds.add(hp.id);
      }
      if (!isSectionId(hp.section, allowedSections)) {
        errors.push(`${where}: unknown section ${String(hp.section)}`);
      }
      const validLoc =
        typeof hp.location === 'string' &&
        locations.includes(hp.location as MechLocation);
      if (!validLoc) {
        errors.push(
          `${where}: unknown location ${String(hp.location)} for ${layout}`,
        );
      } else if (
        candidate &&
        isSectionId(hp.section, allowedSections) &&
        effectiveSection(hp.section, hp.location as MechLocation) !== hp.section
      ) {
        errors.push(
          `${where}: section ${hp.section} does not belong to ${String(hp.location)}`,
        );
      }
      if (typeof hp.facing !== 'string' || !FACING_VALUES.has(hp.facing)) {
        errors.push(`${where}: invalid facing ${String(hp.facing)}`);
      }
      if (typeof hp.group !== 'string' || !GROUP_VALUES.has(hp.group)) {
        errors.push(`${where}: invalid group ${String(hp.group)}`);
      } else if (validLoc) {
        const fixed =
          candidate &&
          !rigid &&
          layout === MechConfiguration.QUAD &&
          fixedHullBore(hp, candidateCuts);
        const expectedGroup = fixed
          ? MechPartGroup.Lower
          : gallerySeatGroup(hp.location as MechLocation, rigid, candidateCuts);
        if (hp.group !== expectedGroup) {
          errors.push(
            `${where}: location ${hp.location as string} requires group ${expectedGroup}, got ${hp.group}`,
          );
        }
      }
      if (!isRecord(hp.anchor)) {
        errors.push(`${where}: anchor must be an object`);
      } else if (hp.anchor.kind === HardpointAnchorKind.PROCEDURAL) {
        if (candidate)
          errors.push(`${where}: gallery candidate requires a seat anchor`);
      } else if (hp.anchor.kind === HardpointAnchorKind.SEAT) {
        if (!isNonEmptyString(hp.anchor.seatId)) {
          errors.push(`${where}: seat anchor requires non-empty seatId`);
        } else if (candidate && hp.anchor.seatId !== hp.id) {
          errors.push(`${where}: seat anchor id differs from its hardpoint`);
        }
        validateFrame(hp.anchor.rest, `${where} seat`, errors);
      } else {
        errors.push(`${where}: invalid anchor kind ${String(hp.anchor.kind)}`);
      }
      if (hp.allowed !== undefined) {
        if (
          !Array.isArray(hp.allowed) ||
          !hp.allowed.every((k) => isNonEmptyString(k))
        ) {
          errors.push(
            `${where}: allowed must be an array of non-empty strings`,
          );
        }
      }
      if (
        hp.role !== undefined &&
        (typeof hp.role !== 'string' || !SEAT_ROLE_VALUES.has(hp.role))
      ) {
        errors.push(`${where}: invalid role ${String(hp.role)}`);
      }
      if (hp.customOnly !== undefined && typeof hp.customOnly !== 'boolean') {
        errors.push(`${where}: customOnly must be a boolean`);
      }
      if (!candidate && hp.barrelFit !== undefined) {
        errors.push(`${where}: barrelFit requires a gallery candidate`);
      }
      if (
        isRecord(hp.podFace) &&
        hp.podFace.cutCap !== undefined &&
        (!candidate ||
          hp.podFace.cutCap !== true ||
          hp.podFace.profile !== undefined ||
          !isRecord(hp.emptyCover) ||
          hp.emptyCover.retainDoor !== undefined ||
          hp.emptyCover.width !== hp.podFace.width ||
          hp.emptyCover.height !== hp.podFace.height ||
          typeof hp.podFace.front !== 'number' ||
          typeof hp.emptyCover.depth !== 'number' ||
          !(cutCapDepth(hp.podFace.front, hp.emptyCover.depth) > 0))
      ) {
        errors.push(
          `${where}: cutCap requires a plain gallery plate with a matching backing behind the lip`,
        );
      }
      if (
        isRecord(hp.emptyCover) &&
        hp.emptyCover.retainDoor !== undefined &&
        (hp.emptyCover.retainDoor !== true ||
          !candidate ||
          configuration !== MechConfiguration.BIPED ||
          !isFrontPanel(hp, candidateCuts) ||
          !isRecord(hp.podFace) ||
          hp.podFace.profile !== undefined ||
          hp.podFace.width !== hp.emptyCover.width ||
          hp.podFace.height !== hp.emptyCover.height ||
          hp.podFace.front !== hp.collarFront)
      ) {
        errors.push(
          `${where}: retainDoor requires a matching plain front panel on a gallery torso or detachable arm pod`,
        );
      }
      if (
        hp.launcherGrade !== undefined &&
        (!candidate ||
          typeof hp.launcherGrade !== 'number' ||
          !(hp.launcherGrade > 0 && hp.launcherGrade <= 1) ||
          !isBareShoulder(hp) ||
          hp.weaponLayouts !== undefined)
      ) {
        errors.push(
          `${where}: launcherGrade requires a bare front gallery shoulder and a slope in (0, 1]`,
        );
      }
      const shoulder =
        candidate &&
        configuration === MechConfiguration.BIPED &&
        hp.launcherGrade === undefined &&
        isBareShoulder(hp);
      if (hp.weaponLayouts !== undefined) {
        const prepared =
          value.source === ChassisSource.PREPARED_BODY && !hp.customOnly;
        const wrist =
          candidate &&
          hp.customOnly === true &&
          hp.allowed === undefined &&
          hp.group === MechPartGroup.Upper &&
          hp.facing === HardpointFacing.FRONT &&
          (hp.section === SectionId.LEFT_FOREARM ||
            hp.section === SectionId.RIGHT_FOREARM) &&
          isRecord(hp.barrelFit);
        const cab =
          isCabLaserSeat(hp, configuration, rigid) &&
          isCabLaserLayout(hp.weaponLayouts, HEEL_INSET);
        const armRack =
          isWholeArmLauncherSeat(value, hp) &&
          Array.isArray(hp.weaponLayouts) &&
          hp.weaponLayouts.every(
            (l) =>
              Array.isArray(l?.slots) &&
              l.slots.length === 1 &&
              isLauncherStyle(l.slots[0]?.style),
          );
        if (
          (!prepared && !wrist && !armRack && !cab && !shoulder) ||
          !isRecord(hp.anchor) ||
          hp.anchor.kind !== HardpointAnchorKind.SEAT ||
          (hp.role ?? SeatRole.PRIMARY) !== SeatRole.PRIMARY
        )
          errors.push(
            `${where}: weaponLayouts require a prepared primary seat, a measured gallery wrist or one-piece launcher arm, a bare shoulder or a fitted quad cab bracket`,
          );
      }
      if (
        !candidate &&
        isRecord(hp.podFace) &&
        hp.podFace.profile !== undefined
      ) {
        errors.push(`${where}: launcher profiles require a gallery candidate`);
      }
      validateSeatGeometry(
        hp,
        where,
        errors,
        shoulder ? HEEL_INSET : undefined,
      );
    }
  }

  if (value.sectionCuts !== undefined) {
    validateSectionCuts(
      value.sectionCuts,
      errors,
      allowedSections,
      rigid,
      candidate,
      layout,
    );
  }

  return errors;
}

export function isChassisHardpointTable(
  value: unknown,
): value is IChassisHardpointTable {
  return hardpointTableErrors(value).length === 0;
}

/** True when the hardpoint's effective section is in `omitted`. */
export function hardpointOmitted(
  hardpoint: IHardpoint,
  omitted: readonly SectionId[],
): boolean {
  if (omitted.length === 0) return false;
  const section = effectiveSection(hardpoint.section, hardpoint.location);
  return section !== undefined && omitted.includes(section);
}
