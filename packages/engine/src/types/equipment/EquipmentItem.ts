import type { ITemporalEntity } from '@/types/core/ITemporalEntity';
/**
 * Unified Equipment Item Interface
 *
 * Represents any equipment item in a normalized form for listing,
 * browsing, filtering, and lookup purposes.
 */

import type { RulesLevel } from '../enums/RulesLevel';
import type { TechBase } from '../enums/TechBase';
import type { EquipmentCategory } from './EquipmentCategory';
import type { IWeapon } from './weapons/interfaces';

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
