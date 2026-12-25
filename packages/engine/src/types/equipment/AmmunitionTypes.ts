import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
/**
 * Ammunition Type Definitions
 *
 * Type definitions for ammunition and compatibility rules.
 *
 * NOTE: Actual ammunition data is now loaded from JSON files at runtime.
 * This file only contains type exports and empty arrays for backwards compatibility.
 */

import type { EquipmentFlag } from '../enums/EquipmentFlag';
import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';
import type { UnitType } from '../unit/BattleMechInterfaces';

/**
 * Ammunition category
 */
export enum AmmoCategory {
  AUTOCANNON = 'Autocannon',
  GAUSS = 'Gauss',
  MACHINE_GUN = 'Machine Gun',
  LRM = 'LRM',
  SRM = 'SRM',
  MRM = 'MRM',
  ATM = 'ATM',
  NARC = 'NARC',
  ARTILLERY = 'Artillery',
  AMS = 'AMS',
  CAPITAL = 'Capital',
  ENERGY = 'Energy',
  OTHER = 'Other',
}

/**
 * Special ammo variant types
 */
export enum AmmoVariant {
  STANDARD = 'Standard',
  OTHER = 'Other',
  ARMOR_PIERCING = 'Armor-Piercing',
  CLUSTER = 'Cluster',
  PRECISION = 'Precision',
  FLECHETTE = 'Flechette',
  INFERNO = 'Inferno',
  FRAGMENTATION = 'Fragmentation',
  INCENDIARY = 'Incendiary',
  SMOKE = 'Smoke',
  THUNDER = 'Thunder',
  SWARM = 'Swarm',
  TANDEM_CHARGE = 'Tandem-Charge',
  EXTENDED_RANGE = 'Extended Range',
  HIGH_EXPLOSIVE = 'High Explosive',
}

/**
 * Ammunition interface
 */
export interface IAmmunition extends Pick<
  ITemporalEntity,
  'introductionYear' | 'extinctionYear' | 'reintroductionYear'
> {
  readonly id: string;
  readonly name: string;
  readonly category: AmmoCategory;
  readonly variant: AmmoVariant;
  readonly techBase: TechBase;
  /** Present when the other technology may use the item too. */
  readonly sharedTechBase?: true;
  readonly rulesLevel: RulesLevel;
  readonly compatibleWeaponIds: readonly string[];
  readonly shotsPerTon: number;
  /** Kilograms of one shot, where MegaMek counts rounds by the shot. */
  readonly kgPerShot?: number;
  readonly weight: number;
  readonly criticalSlots: number;
  readonly costPerTon: number;
  readonly battleValue: number;
  readonly isExplosive: boolean;
  readonly damageModifier?: number;
  readonly rangeModifier?: number;
  readonly special?: readonly string[];

  /**
   * Unit types that can use this ammunition.
   * Typically matches the allowedUnitTypes of compatible weapons.
   */
  readonly allowedUnitTypes?: readonly UnitType[];

  /**
   * Equipment flags defining behavior and properties.
   * @see EquipmentFlag
   */
  readonly flags?: readonly EquipmentFlag[];
}

// ============================================================================
// AMMUNITION DATA - DEPRECATED
// All data now loaded from JSON files via EquipmentLookupService
// ============================================================================

/**
 * All ammunition types combined
 * @deprecated Use EquipmentLookupService.getAllAmmunition() instead.
 */
export const ALL_AMMUNITION: readonly IAmmunition[] = [] as const;

// ============================================================================
// CASE PROTECTION - Kept as these are structural, not equipment
// ============================================================================
