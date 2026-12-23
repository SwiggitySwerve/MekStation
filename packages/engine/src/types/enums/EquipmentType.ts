/**
 * EquipmentType - Top-level equipment type enumeration
 *
 * Defines the primary categories of equipment that can be mounted on a unit.
 * This is distinct from sub-categories (WeaponCategory, AmmoCategory, etc.)
 * which provide finer-grained classification within each type.
 */

/**
 * Top-level equipment types for classification and lookup.
 */
export enum EquipmentType {
  /** Weapons (energy, ballistic, missile, physical) */
  WEAPON = 'Weapon',

  /** Ammunition for weapons that require it */
  AMMUNITION = 'Ammunition',

  /** Electronic equipment (ECM, targeting, C3, etc.) */
  ELECTRONICS = 'Electronics',

  /** Miscellaneous equipment (heat sinks, jump jets, MASC, etc.) */
  MISCELLANEOUS = 'Miscellaneous',
}
