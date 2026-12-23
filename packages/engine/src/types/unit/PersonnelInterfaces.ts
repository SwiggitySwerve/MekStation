/**
 * Personnel Unit Interfaces
 *
 * Defines interfaces for Battle Armor and Infantry units.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 1.1
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IBlkProtoEquipmentSource } from '@/types/formats/BlkProtoEquipmentSource';

import type {
  IInfantryBVBreakdown,
  IProtoMechBVBreakdown,
} from './BVBreakdownTypes';
import type { IUnitMountedEquipmentIdentity } from './MountedEquipmentInterfaces';

import {
  BattleArmorLocation,
  ProtoMechLocation,
} from '../construction/UnitLocation';
import { ISquadUnit, SquadMotionType } from './BaseUnitInterfaces';
import { UnitType } from './BattleMechInterfaces';
import { ProtoChassis } from './ProtoMechInterfaces';

// ============================================================================
// Battle Armor Types
// ============================================================================

/**
 * Battle Armor chassis type
 */
export enum BattleArmorChassisType {
  BIPED = 'Biped',
  QUAD = 'Quad',
}

/**
 * Battle Armor weight class
 */
export enum BattleArmorWeightClass {
  PA_L = 'PA(L)',
  LIGHT = 'Light',
  MEDIUM = 'Medium',
  HEAVY = 'Heavy',
  ASSAULT = 'Assault',
}

/**
 * Battle Armor manipulator type
 */
export enum ManipulatorType {
  NONE = 'None',
  ARMORED_GLOVE = 'Armored Glove',
  BASIC = 'Basic',
  BASIC_MINE_CLEARANCE = 'Basic/Mine Clearance',
  BATTLE = 'Battle',
  BATTLE_VIBRO = 'Battle Vibro',
  HEAVY_BATTLE = 'Heavy Battle',
  HEAVY_BATTLE_VIBRO = 'Heavy Battle Vibro',
  CARGO_LIFTER = 'Cargo Lifter',
  INDUSTRIAL_DRILL = 'Industrial Drill',
  SALVAGE_ARM = 'Salvage Arm',
}

// ============================================================================
// Battle Armor Equipment
// ============================================================================

/**
 * Battle Armor-mounted equipment item
 */
export interface IBattleArmorMountedEquipment extends IUnitMountedEquipmentIdentity {
  /** Row in librarySource.equipment. Null for an addition, absent in older drafts. */
  readonly sourceRow?: number | null;
  /** Native entity location (Squad/Point/Trooper N), distinct from suit mount. */
  readonly unitLocation?: string;
  /** Location (Squad, Body, Left Arm, Right Arm, Turret) */
  readonly location: BattleArmorLocation;
  /** Is this anti-personnel mount equipment */
  readonly isAPMount: boolean;
  /** Is this turret-mounted */
  readonly isTurretMounted: boolean;
  /** Is this modular (can be swapped in field) */
  readonly isModular: boolean;
}

// ============================================================================
// Battle Armor Interface
// ============================================================================

/** Derived from the chassis, movement and installed equipment. */
export interface IBattleArmorCapabilities {
  readonly mechanized: boolean;
  readonly swarm: boolean;
  readonly leg: boolean;
  readonly ap: boolean;
}

/**
 * Interface for Battle Armor units
 */
export interface IBattleArmor extends ISquadUnit {
  readonly unitType: UnitType.BATTLE_ARMOR;
  /** Parsed inputs without a native UnitType tag. Native BLKs use nativePersonnelConstruction. */
  readonly headerlessBattleArmorConstruction?: IBlkDocument;
  /** Internal deep-copied parse-time BLK origin for in-memory revalidation; never emitted to BLK, catalog, or editor saves. */
  readonly parsedBattleArmorSource?: IBlkDocument;
  /** Native armor tech level, independent of a mixed-tech chassis. */
  readonly sourceArmorTech?: number;

  /** Chassis type (biped or quad) */
  readonly chassisType: BattleArmorChassisType;

  /** Weight class */
  readonly baWeightClass: BattleArmorWeightClass;

  /** Weight per trooper (kg) */
  readonly weightPerTrooper: number;

  /** Squad size (typically 4-6) */
  readonly squadSize: number;

  /** Left arm manipulator */
  readonly leftManipulator: ManipulatorType;

  /** Right arm manipulator */
  readonly rightManipulator: ManipulatorType;

  /** Motion type */
  readonly motionType: SquadMotionType;

  /** Jump MP (if jump capable) */
  readonly jumpMP: number;

  /** Has mechanical jump boosters (instead of jump jets) */
  readonly hasMechanicalJumpBoosters: boolean;

  /** UMU MP (underwater maneuvering unit) */
  readonly umuMP: number;

  /** Armor type code */
  readonly armorType: number;

  /** Armor points per trooper */
  readonly armorPerTrooper: number;

  /** Equipment mounted on this BA */
  readonly equipment: readonly IBattleArmorMountedEquipment[];

  // ===== BA-Specific Options =====

  /** Has anti-personnel weapon mount */
  readonly hasAPMount: boolean;

  /** Has modular weapon mount */
  readonly hasModularMount: boolean;

  /** Has turret mount */
  readonly hasTurretMount: boolean;

  /** Native turret slot capacity (`<turret>` tag, BLKBattleArmorFile.java:146-156). */
  readonly turretSize?: number;

  /** Whether the turret is modular/configurable (`BLKBattleArmorFile.java:151-154`). */
  readonly hasModularTurret?: boolean;

  /** Native exoskeleton flag (`BLKBattleArmorFile.java:69-71`). */
  readonly isExoskeleton?: boolean;

  /** Native Clan exoskeleton without HarJel flag (`BLKBattleArmorFile.java:73-79`). */
  readonly clanExoWithoutHarJel?: boolean;

  /** Has stealth system */
  readonly hasStealthSystem: boolean;

  /** Stealth system type */
  readonly stealthType?: string;

  /** Has mimetic armor */
  readonly hasMimeticArmor: boolean;

  /** Has fire-resistant armor */
  readonly hasFireResistantArmor: boolean;

  // ===== Special Abilities =====

  /** Can swarm attack mechs */
  readonly canSwarm: boolean;

  /** Can make leg attacks */
  readonly canLegAttack: boolean;

  /** Can mount on OmniMechs */
  readonly canMountOmni: boolean;

  /** Can perform anti-mech attacks */
  readonly canAntiMech: boolean;
}

// ============================================================================
// Infantry Types
// ============================================================================

/**
 * Infantry primary weapon type
 */
export enum InfantryPrimaryWeaponType {
  RIFLE = 'Rifle',
  LASER = 'Laser',
  SRM = 'SRM',
  FLAMER = 'Flamer',
  MACHINE_GUN = 'Machine Gun',
  AUTO_RIFLE = 'Auto-Rifle',
  NEEDLER = 'Needler',
  GYROJET = 'Gyrojet',
  SUPPORT = 'Support',
  ARCHAIC = 'Archaic',
}

/**
 * Infantry armor kit type
 */
export enum InfantryArmorKit {
  NONE = 'None',
  STANDARD = 'Standard',
  FLAK = 'Flak',
  ABLATIVE = 'Ablative',
  SNEAK_CAMO = 'Sneak (Camo)',
  SNEAK_IR = 'Sneak (IR)',
  SNEAK_ECM = 'Sneak (ECM)',
  SNEAK_CAMO_IR = 'Sneak (Camo/IR)',
  SNEAK_IR_ECM = 'Sneak (IR/ECM)',
  SNEAK_COMPLETE = 'Sneak (Complete)',
  CLAN = 'Clan',
  ENVIRONMENTAL = 'Environmental',
}

/**
 * Infantry specialization
 */
export enum InfantrySpecialization {
  NONE = 'None',
  ANTI_MECH = 'Anti-Mech',
  PARATROOPER = 'Paratrooper',
  MOUNTAIN = 'Mountain',
  MARINE = 'Marine',
  XCT = 'XCT',
  TAG = 'TAG',
  ENGINEER = 'Engineer',
}

// ============================================================================
// Infantry Equipment
// ============================================================================

/**
 * Infantry field gun configuration
 */
export interface IInfantryFieldGun {
  /** Equipment ID of the field gun */
  readonly equipmentId: string;
  /** Display name */
  readonly name: string;
  /** Number of crew required */
  readonly crew: number;
}

// ============================================================================
// Infantry Interface
// ============================================================================

/**
 * Interface for conventional Infantry units
 */
export interface IInfantry extends ISquadUnit {
  readonly unitType: UnitType.INFANTRY;
  /** Native motive/equipment declarations absent from legacy editor records. */
  readonly constructionSource?: Readonly<Record<string, string | string[]>>;
  readonly armorKitCount?: number;

  /** Effective incoming-damage divisor, including armor, implants and mount. */
  readonly damageDivisor?: number;
  /** Adds 0.05 defensive structure BV per trooper. */
  readonly hasPheromoneEffuser?: boolean;
  readonly isArmorEncumbering?: boolean;
  readonly hasArmorKit?: boolean;
  readonly bvArmorFlags?: readonly string[];
  /** Pinned source facts; absent on legacy editor/store records. */
  readonly bvOffense?: {
    fieldGunEquipment?: readonly string[];
    runMP?: number;
    jumpMP?: number;
    umuMP?: number;
    specializations?: number;
    dermalCamoEligible?: boolean;
    prostheticDamage?: number;
    secondaryShooters: number;
    mp: number;
    antiMek: boolean;
    augmentations: readonly string[];
    prostheticAntiMek: boolean;
  };

  /** Squad size (soldiers per squad) */
  readonly squadSize: number;

  /** Number of squads in platoon */
  readonly numberOfSquads: number;

  /** Total platoon strength */
  readonly platoonStrength: number;

  /** Motion type */
  readonly motionType: SquadMotionType;

  /** Native beast mount spec (`Beast:*`, BLKInfantryFile.java:98-99). */
  readonly beastMount?: string;

  /** Primary weapon type */
  readonly primaryWeapon: string;

  /** Primary weapon equipment ID */
  readonly primaryWeaponId?: string;

  /** Secondary weapon (if any) */
  readonly secondaryWeapon?: string;

  /** Secondary weapon equipment ID */
  readonly secondaryWeaponId?: string;

  /** Number of secondary weapons in squad */
  readonly secondaryWeaponCount: number;

  /** Armor kit type */
  readonly armorKit: InfantryArmorKit;

  /** Specialization */
  readonly specialization: InfantrySpecialization;

  /** Field guns (if any) */
  readonly fieldGuns: readonly IInfantryFieldGun[];

  // ===== Infantry-Specific Options =====

  /** Has anti-mech training */
  readonly hasAntiMechTraining: boolean;

  /** Is augmented (cybernetics) */
  readonly isAugmented: boolean;

  /** Augmentation type */
  readonly augmentationType?: string;

  /** Can make swarm attacks */
  readonly canSwarm: boolean;

  /** Can make leg attacks */
  readonly canLegAttack: boolean;

  /**
   * Computed Battle Value breakdown populated by the infantry BV calculator.
   *
   * Optional to stay backwards-compatible with BLK-parsed units prior to the
   * calculator running. Populated by the handler after construction (or on
   * first BV-affecting store mutation) and consumed by the customizer UI.
   *
   * @spec openspec/changes/add-infantry-battle-value/specs/infantry-unit-system/spec.md
   */
  readonly bvBreakdown?: IInfantryBVBreakdown;
}

// ============================================================================
// ProtoMech Interface
// ============================================================================

// ProtoMechLocation is imported from ../construction/UnitLocation

/**
 * ProtoMech-mounted equipment item
 */
export interface IProtoMechMountedEquipment extends IUnitMountedEquipmentIdentity {
  /** Row in librarySource.equipment. Null for an addition, absent in older drafts. */
  readonly sourceRow?: number | null;
  /** Original source declarations; retained when current mount fields change. */
  readonly blkSource?: IBlkProtoEquipmentSource;
  /** Location */
  readonly location: ProtoMechLocation;
  /** Linked ammunition ID */
  readonly linkedAmmoId?: string;
}

/**
 * Interface for ProtoMechs
 */
export interface IProtoMech extends ISquadUnit {
  readonly originalBuildYear?: number;
  readonly sourceArmorTech?: number;
  readonly unitType: UnitType.PROTOMECH;

  /** Weight per ProtoMech (tons) */
  readonly weightPerUnit: number;

  /** Point size (typically 5) */
  readonly pointSize: number;

  /** Engine rating */
  readonly engineRating: number;

  /** Derived normal-engine mass; null is unavailable, omitted on legacy records. */
  readonly engineWeight?: number | null;

  /** Cruise MP */
  readonly cruiseMP: number;

  /** Jump MP */
  readonly jumpMP: number;

  /** Has main gun mount */
  readonly hasMainGun: boolean;

  /** Armor per location */
  readonly armorByLocation: Record<ProtoMechLocation, number>;

  /** Native BLK armor identity; omitted on legacy records. */
  readonly armorType?: number;

  /** Internal structure per location */
  readonly structureByLocation: Record<ProtoMechLocation, number>;

  /** Equipment mounted on this ProtoMech */
  readonly equipment: readonly IProtoMechMountedEquipment[];

  // ===== ProtoMech-Specific Options =====

  /**
   * Chassis configuration. Single source of truth for biped vs quad vs
   * glider vs ultraheavy variants — replaces the previous redundant
   * `isQuad`/`isGlider` boolean pair so the discriminant cannot drift.
   */
  readonly chassisType: ProtoChassis;

  /** Has myomer booster */
  readonly hasMyomerBooster: boolean;

  /** Has magnetic clamps */
  readonly hasMagneticClamps: boolean;

  /** Has extended torso twist */
  readonly hasExtendedTorsoTwist: boolean;

  /**
   * Last-computed BV 2.0 breakdown. Populated by the ProtoMech handler when
   * `calculateBV` runs; consumed by status bars, force-level tooling, and the
   * parity harness.
   *
   * @spec openspec/changes/add-protomech-battle-value/specs/protomech-unit-system/spec.md
   *       — Requirement: ProtoMech BV Breakdown on Unit State
   */
  readonly bvBreakdown?: IProtoMechBVBreakdown;
}

// ============================================================================
// Type Guards
// ============================================================================

/**
 * Check if unit is Battle Armor
 */
export function isBattleArmor(unit: {
  unitType: UnitType;
}): unit is IBattleArmor {
  return unit.unitType === UnitType.BATTLE_ARMOR;
}

/**
 * Check if unit is Infantry
 */
export function isInfantry(unit: { unitType: UnitType }): unit is IInfantry {
  return unit.unitType === UnitType.INFANTRY;
}

/**
 * Check if unit is ProtoMech
 */
export function isProtoMech(unit: { unitType: UnitType }): unit is IProtoMech {
  return unit.unitType === UnitType.PROTOMECH;
}

/**
 * Check if unit is any personnel type
 */
export function isPersonnelUnit(unit: {
  unitType: UnitType;
}): unit is IBattleArmor | IInfantry | IProtoMech {
  return (
    unit.unitType === UnitType.BATTLE_ARMOR ||
    unit.unitType === UnitType.INFANTRY ||
    unit.unitType === UnitType.PROTOMECH
  );
}
