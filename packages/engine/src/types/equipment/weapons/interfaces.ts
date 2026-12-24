import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
/**
 * Weapon Type Interfaces and Enumerations
 *
 * Core types shared across all weapon categories.
 */

import type { EquipmentFlag } from '../../enums/EquipmentFlag';
import type { RulesLevel } from '../../enums/RulesLevel';
import type { TechBase } from '../../enums/TechBase';
import type { UnitType } from '../../unit/BattleMechInterfaces';

/**
 * Weapon category enumeration
 */
export enum WeaponCategory {
  ENERGY = 'Energy',
  BALLISTIC = 'Ballistic',
  MISSILE = 'Missile',
  PHYSICAL = 'Physical',
  ARTILLERY = 'Artillery',
}

/**
 * Range bracket values
 */
export interface WeaponRanges {
  readonly minimum: number;
  readonly short: number;
  readonly medium: number;
  readonly long: number;
  readonly extreme?: number;
}

/**
 * Weapon interface
 */
export interface IWeapon extends Pick<
  ITemporalEntity,
  'introductionYear' | 'extinctionYear' | 'reintroductionYear'
> {
  readonly id: string;
  readonly name: string;
  readonly category: WeaponCategory;
  readonly subType: string;
  readonly techBase: TechBase;
  /** Present when the other technology may use the item too. */
  readonly sharedTechBase?: true;
  readonly rulesLevel: RulesLevel;
  readonly damage: number | string;
  readonly heat: number;
  /**
   * Range bracket. Optional because physical / melee weapons (hatchet, sword,
   * claws, etc.) have no ranges by design — they are loaded into the same
   * `IWeapon` pool. Every consumer MUST guard this field; the compiler now
   * enforces that.
   */
  readonly ranges?: WeaponRanges;
  readonly weight: number;
  readonly criticalSlots: number;
  readonly ammoPerTon?: number;
  readonly costCBills: number;
  readonly battleValue: number;
  readonly isExplosive?: boolean;
  readonly special?: readonly string[];

  /**
   * Unit types that can mount this weapon.
   * If empty or undefined, defaults to [BATTLEMECH, VEHICLE, AEROSPACE] for backwards compatibility.
   */
  readonly allowedUnitTypes?: readonly UnitType[];

  /**
   * Equipment flags defining behavior and properties.
   * @see EquipmentFlag
   */
  readonly flags?: readonly EquipmentFlag[];

  /**
   * Locations where this weapon can be mounted.
   * If undefined, weapon can be mounted in any valid weapon location for the unit type.
   */
  readonly allowedLocations?: readonly string[];

  /**
   * Formula id for weapons sized by the unit (physical weapons): weight,
   * slots and damage come from `variableEquipmentFormulas`, not the fixed
   * fields above.
   */
  readonly variableEquipmentId?: string;
}
