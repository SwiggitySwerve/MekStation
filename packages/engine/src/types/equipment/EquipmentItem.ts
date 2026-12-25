import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
/**
 * Unified Equipment Item Interface
 *
 * Represents any equipment item in a normalized form for listing,
 * browsing, filtering, and lookup purposes.
 */

import type { EquipmentFlag } from '../enums/EquipmentFlag';
import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';
import type { UnitType } from '../unit/BattleMechInterfaces';
import type { EquipmentCategory } from './EquipmentCategory';
import type { IWeapon } from './weapons/interfaces';

/**
 * Fields the electronics and misc equipment records share
 */
export interface IEquipmentItemBase extends Pick<
  ITemporalEntity,
  'introductionYear' | 'extinctionYear' | 'reintroductionYear'
> {
  readonly id: string;
  readonly name: string;
  readonly techBase: TechBase;
  /** Present when the other technology may use the item too. */
  readonly sharedTechBase?: true;
  readonly rulesLevel: RulesLevel;
  readonly weight: number;
  readonly criticalSlots: number;
  readonly costCBills: number;
  readonly battleValue: number;
  readonly special?: readonly string[];
  /** ID for variable equipment formula lookup in FormulaRegistry */
  readonly variableEquipmentId?: string;

  /**
   * Unit types that can mount this equipment.
   * Critical for items like jump jets (mech vs vehicle variants), MASC, etc.
   */
  readonly allowedUnitTypes?: readonly UnitType[];

  /**
   * Equipment flags defining behavior and properties.
   * Used to identify equipment type (JUMP_JET, MASC, TSM, etc.) and behaviors.
   * @see EquipmentFlag
   */
  readonly flags?: readonly EquipmentFlag[];

  /**
   * Locations where this equipment can be mounted.
   * If undefined, equipment can be mounted in any valid location for the unit type.
   */
  readonly allowedLocations?: readonly string[];
}

/**
 * Unified equipment item (for listing/browsing)
 */
export interface IEquipmentItem extends Pick<
  ITemporalEntity,
  'introductionYear' | 'extinctionYear' | 'reintroductionYear'
> {
  readonly id: string;
  readonly name: string;
  readonly category: EquipmentCategory;
  /**
   * Additional categories this equipment should appear under.
   * Used for dual-purpose equipment like AMS (weapon + defensive).
   */
  readonly additionalCategories?: readonly EquipmentCategory[];
  /** Declared compatible weapon IDs for ammunition; imports may omit them. */
  readonly compatibleWeaponIds?: readonly string[];
  /** External ammunition capacity and behavior metadata for weapon validation. */
  readonly ammoPerTon?: number;
  readonly flags?: readonly string[];
  /**
   * Unit types the catalog lists for this item (Java F_*_WEAPON and
   * F_*_EQUIPMENT flags). Absent means the catalog does not describe it, not
   * that every unit may mount it.
   * An explicit empty list admits no unit types and must not become absent.
   */
  readonly allowedUnitTypes?: readonly string[];
  readonly special?: readonly string[];
  readonly techBase: TechBase;
  /** Present when the other technology may use the item too. */
  readonly sharedTechBase?: true;
  readonly rulesLevel: RulesLevel;
  readonly weight: number;
  /** Raw construction heat, before BV-specific modifiers; absent when unknown. */
  readonly heat?: number;
  /** A weapon's catalog damage, as `resolveCatalogDamage` reads it for a battle. */
  readonly damage?: IWeapon['damage'];
  /** A weapon's range brackets in hexes; a melee weapon has none. */
  readonly ranges?: IWeapon['ranges'];
  readonly criticalSlots: number;
  readonly costCBills: number;
  readonly battleValue: number;
  /**
   * Variable equipment formula ID for equipment with variable properties.
   * If present, weight and criticalSlots should be calculated dynamically
   * using the EquipmentCalculatorService with the appropriate context.
   *
   * Examples: 'targeting-computer-is', 'masc-is', 'hatchet'
   */
  readonly variableEquipmentId?: string;
}
