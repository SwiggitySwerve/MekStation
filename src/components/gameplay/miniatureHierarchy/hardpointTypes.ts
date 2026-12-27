/**
 * The vocabulary of a per-chassis hardpoint table.
 * @spec docs/miniature-weapon-mounts.md
 */
import {
  MechPartGroup,
  type MechPartMaterial,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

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

/** A side of a gun in its own axes: right is to the right of its bore. */
export enum GunSide {
  Left = 'left',
  Right = 'right',
  Bottom = 'bottom',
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
}

/** A flat patch of the body in seat coordinates and body units. */
export interface ICoverPlate {
  /** x, y, z per corner. */
  readonly points: readonly number[];
  /** Three corner indices per triangle. */
  readonly triangles: readonly number[];
}

/** Side bracket or centered backing plate, in seat coordinates. */
export interface ISeatSaddle {
  /** Rear face depth change per unit across and up. Front stays square. */
  readonly rake?: readonly [number, number];
  /** A centered round collar. Its width is the outside diameter. */
  readonly mouth?: readonly [radius: number, depth: number];
  readonly center: FrameVec3;
  readonly size: FrameVec3;
}

/** The two edges a round housing lies between, in body units: `gap` apart
 * and `rise` above the point. A wider housing rests on both. The widest one
 * which lies between them is `gap` high, and edges above its top would bury
 * it, so `rise` is at most `gap`. */
export interface IDrumGap {
  readonly gap: number;
  readonly rise: number;
}

export interface ISeatAnchor {
  readonly kind: HardpointAnchorKind.SEAT;
  readonly seatId: string;
  /** Reviewed rest frame in body units (contract.ts seat `rest`). */
  readonly rest: IFrame;
  /** Origin per detail level, where one table serves both levels and a
   * points file measured them apart. */
  readonly origins?: {
    readonly board?: FrameVec3;
    readonly studio?: FrameVec3;
  };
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
  /** On a printed bay: a launcher with up to `most` tubes does not spread
   * over the bay. It has a framed face of its own around `center`, rolled
   * upright. `foot` is the flat part of the bay which can carry it, about
   * that center. All in seat units and degrees. */
  readonly launcherFace?: {
    readonly most: number;
    readonly center: readonly [number, number];
    readonly roll: number;
    readonly foot: {
      readonly center: readonly [number, number];
      readonly width: number;
      readonly height: number;
    };
  };
  /** Reviewed child poses for known weapon combinations on this attachment. */
  readonly weaponLayouts?: readonly IWeaponLayout[];
  /** Draw a split weapon here when this location holds its other slots
   * and the named location owns it in the loadout. */
  readonly splitWith?: MechLocation;
  readonly saddle?: ISeatSaddle;
  /** Paint of the saddle and brackets under a gun, dark metal by default. A
   * cover keeps a paint of its own. */
  readonly supportMaterial?: MechPartMaterial;
  /** Marks an extra connection point: the largest gun measured clear there,
   * in body units. Used only once every ordinary seat of its location and
   * facing has a gun, and never by a larger gun. */
  readonly extraPoint?: {
    readonly width: number;
    readonly height: number;
    readonly length: number;
    /** The side with which a gun lies on the armor, for a point beside or on
     * top of a limb. The origin is then where that side touches, whatever the
     * gun's size, and every muzzle ends `length` in front of it. Without a
     * side the back of the gun stands on the point. */
    readonly side?: GunSide;
    /** On a point under the gun: a launcher lies there in a round housing of
     * its own size, on a saddle. Any other gun keeps its shape. */
    readonly drum?: IDrumGap;
    /** The seat on the center line this point shares a cradle with. A gun
     * alone there stays in the middle. With a gun on both, each stands on its
     * own half of the cradle, and the halves open just far enough for the
     * wider gun. This point gives the least offset and the saddle of a half. */
    readonly cradle?: string;
  };
  /** Local Y of the armor or collar in front of a recessed plug. */
  readonly collarFront?: number;
  /** Body units from the seat origin to the muzzle of the artist's print,
   * where no barrel was cut out to measure it (`barrelFit`). */
  readonly muzzle?: number;
  /** Body units by which the back of a gun alone on this seat is carried
   * straight into the armor, where corners of it would stand in the air. */
  readonly heelDepth?: number;
  /** Seats whose barrel length no gun here takes, because its muzzle would be
   * covered: the seat of a twin, or this one for its own estimate. */
  readonly coveredLengths?: readonly string[];
  /** The flush lenses, by seat, whose length a gun here may take, each with
   * the weapon styles it was measured to suit at this place. */
  readonly lensLengths?: Readonly<Record<string, readonly string[]>>;
  /** The flat body face under a measured printed barrel. */
  readonly coverPlate?: ICoverPlate;
  /** A corrected position from a points file. */
  readonly moved?: {
    readonly from: FrameVec3;
    readonly why: string;
    /** The seat as it was measured. What goes on it is chosen from this,
     * so a move never changes which gun a seat takes. */
    readonly was: IHardpoint;
  };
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
