/**
 * The vocabulary of a per-chassis hardpoint table.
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

import type { ModuleStyle } from '../miniatureAssets/weapons/styles';
import type { FrameVec3, IFrame, ISectionJoint } from './frames';
import type { IPodProfile } from './podProfile';
import type { IWeaponLayout } from './weaponLayouts';

import { SectionId } from './sectionHierarchy';

export enum ChassisSource {
  PROCEDURAL_RECIPE = 'procedural-recipe',
  PREPARED_BODY = 'prepared-body',
  GALLERY_CANDIDATE = 'gallery-candidate',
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
