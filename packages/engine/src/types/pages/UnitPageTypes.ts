import type { IUnitContract } from '@/types/contracts';
/**
 * Shared Types for Unit Pages
 *
 * Common interfaces used across unit-related pages.
 * Extracted to avoid DRY violations.
 */
import type { TechBase } from '@/types/enums/TechBase';
import type { WeightClass } from '@/types/enums/WeightClass';
import type { Era } from '@/types/temporal/Era';
import type {
  IAerospaceMovement,
  IAerospaceUnit,
  IGroundMovement,
  ISquadMovement,
} from '@/types/unit/BaseUnitInterfaces';
import type { UnitFamily } from '@/types/unit/UnitIndex';

/**
 * Lightweight unit entry for lists and search results
 */
export interface IUnitEntry {
  family?: UnitFamily;
  id: string;
  name: string;
  chassis: string;
  variant: string;
  clanName?: string;
  tonnage: number;
  techBase: TechBase;
  /** Present when the design mixes both technologies. */
  isMixedTech?: true;
  era: Era;
  weightClass: WeightClass;
  unitType: string;
  /** Introduction year */
  year?: number;
  /** Role (e.g., Juggernaut, Scout, Striker) */
  role?: string;
  /** Rules level (INTRODUCTORY, STANDARD, ADVANCED, EXPERIMENTAL) */
  rulesLevel?: string;
  /** C-Bill cost */
  cost?: number;
  /** Battle Value 2.0 */
  bv?: number;
}

/**
 * Full unit details for detail pages
 */
export interface IUnitDetails
  extends
    Partial<ISquadMovement & Pick<IAerospaceUnit, 'structuralIntegrity'>>,
    Pick<IUnitContract, 'quirks' | 'weaponQuirks'> {
  id: string;
  name?: string;
  chassis?: string;
  model?: string;
  variant?: string;
  clanName?: string;
  tonnage: number;
  unitType?: string;
  configuration?: string;
  techBase?: string;
  rulesLevel?: string;
  era?: string;
  year?: number;
  engine?: IEngineConfig;
  gyro?: IGyroConfig;
  cockpit?: string;
  structure?: IStructureConfig;
  armor?: IArmorConfig;
  heatSinks?: IHeatSinkConfig;
  movement?: IMovementConfig;
  equipment?: IMountedEquipmentEntry[];
  metadata?: IPageUnitMetadata;
  /** Gun emplacements only. */
  isTurret?: boolean;
  /** Buildings and handheld weapons. */
  armorPoints?: number;
  /** Buildings only, as the next three. */
  buildingType?: string;
  buildingClass?: string;
  height?: number;
  constructionFactor?: number;
  source?: string;
  role?: string;
}

/**
 * Engine configuration
 */
export interface IEngineConfig {
  type: string;
  rating: number;
}

/**
 * Gyro configuration
 */
export interface IGyroConfig {
  type: string;
}

/**
 * Structure configuration
 */
export interface IStructureConfig {
  type: string;
}

/**
 * Armor configuration with allocation
 */
export interface IArmorConfig extends Pick<
  NonNullable<IUnitContract['armor']>,
  'byLocation' | 'byArc'
> {
  type: string;
  allocation?: Record<string, number | IArmorFrontRear>;
}

/**
 * Front/rear armor allocation for torso locations
 */
export interface IArmorFrontRear {
  front: number;
  rear: number;
}

/**
 * Heat sink configuration
 */
export interface IHeatSinkConfig {
  type: string;
  count: number;
}

/**
 * Movement configuration
 */
export interface IMovementConfig extends Partial<
  IGroundMovement & IAerospaceMovement & ISquadMovement
> {
  walk?: number;
  jump?: number;
  jumpJetType?: string;
  enhancements?: string[];
}

/**
 * Mounted equipment entry
 */
export interface IMountedEquipmentEntry {
  id: string;
  location: string;
  slots?: number[];
  isRearMounted?: boolean;
}

/**
 * Lightweight unit metadata for page display
 *
 * Note: This is a simplified subset of IUnitMetadata from BattleMechInterfaces.
 * Use this for page-level display; use the full IUnitMetadata for unit data.
 */
export interface IPageUnitMetadata {
  chassis?: string;
  model?: string;
  role?: string;
  manufacturer?: string;
  notes?: string;
}

/**
 * Type guard to check if armor value is front/rear object
 */
export function isArmorFrontRear(value: unknown): value is IArmorFrontRear {
  return (
    typeof value === 'object' &&
    value !== null &&
    'front' in value &&
    'rear' in value &&
    typeof (value as IArmorFrontRear).front === 'number' &&
    typeof (value as IArmorFrontRear).rear === 'number'
  );
}

/**
 * Calculate total armor points from allocation
 */
export function calculateTotalArmor(armor: IArmorConfig | undefined): number {
  if (!armor?.allocation) return 0;
  return Object.values(armor.allocation).reduce((sum: number, val) => {
    if (typeof val === 'number') return sum + val;
    if (isArmorFrontRear(val)) {
      return sum + val.front + val.rear;
    }
    return sum;
  }, 0);
}
