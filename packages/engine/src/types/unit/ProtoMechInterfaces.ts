/**
 * ProtoMech Construction Interfaces
 *
 * Canonical data shapes for ProtoMech units (Clan-only per BattleTech canon).
 * Covers chassis type, weight class, armor-by-location, movement, and main gun.
 *
 * @spec openspec/changes/add-protomech-construction/specs/protomech-unit-system/spec.md
 */

import type { IBlkProtoEquipmentSource } from '@/types/formats/BlkProtoEquipmentSource';

import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import type { IProtoMechBVBreakdown } from './BVBreakdownTypes';

// =============================================================================
// Enumerations
// =============================================================================

/**
 * ProtoMech chassis type.
 *
 * The motives are Biped, Quad and Glider (MegaMekLab PMChassisView.java:75-77).
 * Ultraheavy is a mass above 9 t, not a chassis (PMChassisView.java:205-207).
 */
export enum ProtoChassis {
  BIPED = 'Biped',
  QUAD = 'Quad',
  GLIDER = 'Glider',
  /**
   * @deprecated Ultraheavy is a mass, not a chassis; the editor never produces this
   * value (a heavy biped is `BIPED`). The member stays only so the replay init schema
   * (`z.nativeEnum(ProtoChassis)`), the source model and old saved units still parse;
   * saved units are read through `readSavedProtoChassis`.
   */
  ULTRAHEAVY = 'Ultraheavy',
}

/**
 * ProtoMech weight class derived from individual unit tonnage.
 *
 * Mirrors pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * `EntityWeightClass.java:49-54,106,178-184,397-402`
 * (`protoWeightLimits = { 0, 3, 5, 7, 9, 10 }`):
 * - Light: 2–3 tons
 * - Medium: 4–5 tons
 * - Heavy: 6–7 tons
 * - Assault: 8–9 tons
 * - Ultraheavy: 10–15 tons (`EntityWeightClass.WEIGHT_SUPER_HEAVY`)
 */
export enum ProtoWeightClass {
  LIGHT = 'Light',
  MEDIUM = 'Medium',
  HEAVY = 'Heavy',
  ASSAULT = 'Assault',
  ULTRAHEAVY = 'Ultraheavy',
}

/**
 * ProtoMech armor / structure locations.
 *
 * Combat uses Head, Torso and one Legs location on every chassis, arms
 * on non-quads and Main Gun when fitted (MegaMek 48fcb2f64,
 * ProtoMek.java:685-735). The split leg keys belong to the older editor
 * shape and cannot be passed to the combat damage resolver.
 */
export enum ProtoLocation {
  HEAD = 'Head',
  TORSO = 'Torso',
  LEFT_ARM = 'Left Arm',
  RIGHT_ARM = 'Right Arm',
  LEGS = 'Legs',
  /** Present only when hasMainGun === true */
  MAIN_GUN = 'Main Gun',
  /** Legacy quad construction field. */
  FRONT_LEGS = 'Front Legs',
  /** Legacy quad construction field. */
  REAR_LEGS = 'Rear Legs',
}

// =============================================================================
// Armor by location
// =============================================================================

/**
 * Armor allocation for a standard (Biped / Glider / Ultraheavy) ProtoMech.
 * mainGun is present in the record but treated as 0 when hasMainGun is false.
 */
export interface IProtoArmorByLocation {
  [ProtoLocation.HEAD]: number;
  [ProtoLocation.TORSO]: number;
  [ProtoLocation.LEFT_ARM]: number;
  [ProtoLocation.RIGHT_ARM]: number;
  [ProtoLocation.LEGS]: number;
  [ProtoLocation.MAIN_GUN]: number;
}

/**
 * Legacy quad construction allocation. Combat requires a single Legs value.
 */
export interface IProtoQuadArmorByLocation {
  [ProtoLocation.HEAD]: number;
  [ProtoLocation.TORSO]: number;
  [ProtoLocation.FRONT_LEGS]: number;
  [ProtoLocation.REAR_LEGS]: number;
  [ProtoLocation.MAIN_GUN]: number;
}

// =============================================================================
// Per-tonnage armor maximums (constant table)
// =============================================================================

/**
 * Maximum armor points per location, indexed by tonnage (2–15).
 * Source: BattleTech Total Warfare ProtoMech construction rules.
 *
 * Format: { head, torso, arm, legs, mainGun }
 */
export interface IProtoArmorMaxByTonnage {
  /** Max armor on the Head location */
  head: number;
  /** Max armor on the Torso location */
  torso: number;
  /** Max armor on each arm (Biped) or Front Legs pair (Quad) */
  arm: number;
  /** Max armor on the Legs location (Biped) or Rear Legs (Quad) */
  legs: number;
  /** Max armor on the Main Gun location (when present) */
  mainGun: number;
}

// =============================================================================
// Core ProtoMech unit interface
// =============================================================================

/**
 * Canonical ProtoMech unit data shape.
 *
 * Uses a discriminated union on `chassisType` so Quad and non-Quad instances
 * carry the correct armor-by-location type at compile time.
 */
export interface IProtoMechUnit {
  // ---- Identity ----
  readonly id: string;
  readonly name: string;
  readonly chassis: string;
  readonly model: string;
  readonly mulId: string;
  readonly year: number;

  // ---- Classification ----
  /** Always PROTOMECH */
  readonly unitType: UnitType.PROTOMECH;
  /** Always Clan for canonical ProtoMechs */
  readonly techBase: TechBase;
  /** Tons per individual unit (2–15) */
  readonly tonnage: number;
  /** Derived weight class */
  readonly weightClass: ProtoWeightClass;
  /** Chassis configuration */
  readonly chassisType: ProtoChassis;
  /** Point size (default 5) */
  readonly pointSize: number;

  // ---- Movement ----
  /** Base Walk MP; unchanged by a myomer booster. */
  readonly walkMP: number;
  /** Derived running MP from the ProtoMech construction owner. */
  readonly runMP: number;
  /** Jump MP (0 for Ultraheavy) */
  readonly jumpMP: number;
  /** Construction rating from base walk MP, tonnage and chassis; see protomech/RULES.md. */
  readonly engineRating: number;
  /** Derived normal-engine mass in tons; null means the rating is unsupported. */
  readonly engineWeight: number | null;

  // ---- Special equipment ----
  /** Explicit enabled booster state; affects Run rather than Walk. */
  readonly myomerBooster: boolean;
  /** Glider Wings: Glider chassis only; folded into jump MP computation */
  readonly glidingWings: boolean;

  // ---- Armor ----
  /** Armor identity; unsupported loadable identities remain explicitly unknown. */
  readonly armorType: 'Standard' | 'Electric Discharge ProtoMech' | 'Unknown';
  readonly armorByLocation: IProtoArmorByLocation;
  readonly structureByLocation: IProtoArmorByLocation;

  // ---- Main gun ----
  /** Whether a MainGun location is present */
  readonly hasMainGun: boolean;
  /** Equipment ID of the main gun weapon, or undefined if no main gun */
  readonly mainGunWeaponId: string | undefined;

  // ---- Equipment ----
  readonly equipment: ReadonlyArray<IProtoMechMountedEquipment>;

  // ---- BV ----
  /**
   * Last-computed BV 2.0 breakdown for this ProtoMech. Populated by the proto
   * BV path (see {@link calculateProtoMechBV}) and persisted on the unit so
   * status bars, force-level tools, and the parity harness can read the
   * breakdown without recomputing. Optional because legacy fixtures and
   * freshly-parsed units may not yet have a breakdown attached.
   *
   * @spec openspec/changes/add-protomech-battle-value/specs/protomech-unit-system/spec.md
   *       — Requirement: ProtoMech BV Breakdown on Unit State
   */
  readonly bvBreakdown?: IProtoMechBVBreakdown;

  // ---- Metadata ----
  readonly isModified: boolean;
  readonly createdAt: number;
  readonly lastModifiedAt: number;
}

// =============================================================================
// Mounted equipment
// =============================================================================

/**
 * A single equipment item mounted on a ProtoMech.
 */
export interface IProtoMechMountedEquipment {
  /** Original source declarations; distinct from effective ammunition state. */
  readonly blkSource?: IBlkProtoEquipmentSource;
  /** Unique mount instance ID */
  readonly id: string;
  /** Equipment catalog ID */
  readonly equipmentId: string;
  /** Display name */
  readonly name: string;
  /** Location on the ProtoMech */
  readonly location: ProtoLocation;
  /** Linked ammo instance ID (weapons with ammo) */
  readonly linkedAmmoId: string | undefined;
  /** True when installed in the MainGun slot */
  readonly isMainGun: boolean;
}
