/**
 * Equipment Color Types & Category Color Map
 *
 * Leaf module containing the shared type definition and the
 * single-source-of-truth color map. `equipmentColors.ammo.ts` imports
 * from here to avoid a circular dependency through `equipmentColors.ts`.
 *
 * Do not import from `./equipmentColors` or `./equipmentColors.ammo`
 * from this file — it must remain a leaf.
 */

import { EquipmentCategory } from '@/types/equipment';

export interface CategoryColorDefinition {
  readonly label: string;
  readonly badgeVariant: string;
  readonly slotBg: string;
  readonly slotBorder: string;
  readonly slotText: string;
  readonly slotHoverBg: string;
  readonly indicatorBg: string;
  /**
   * Left accent bar for neutral list/card surfaces (catalog rows, loadout
   * rail). Category reads as a thin edge instead of a full fill so warnings
   * and selection stay the most prominent color on screen.
   */
  readonly accentBorder: string;
}

/** The neutral classes Structural and Misc equipment share. */
const NEUTRAL_EQUIPMENT = {
  badgeVariant: 'slate',
  slotBg: 'bg-slate-700',
  slotBorder: 'border-slate-400',
  slotText: 'text-white',
  slotHoverBg: 'hover:bg-slate-600',
  indicatorBg: 'bg-slate-500',
  accentBorder: 'border-l-slate-500',
} as const;

// SINGLE SOURCE OF TRUTH: Equipment Category Colors

/**
 * Color definitions for each equipment category.
 *
 * Keep equipment distinct from the fixed systems, and Energy and Ammo away from
 * the amber selection accent.
 */
export const EQUIPMENT_CATEGORY_COLORS: Record<
  EquipmentCategory,
  CategoryColorDefinition
> = {
  // WEAPON CATEGORIES - Each has a distinct color

  [EquipmentCategory.ENERGY_WEAPON]: {
    label: 'Energy',
    badgeVariant: 'yellow',
    slotBg: 'bg-yellow-600',
    slotBorder: 'border-yellow-400',
    slotText: 'text-black',
    slotHoverBg: 'hover:bg-yellow-500',
    indicatorBg: 'bg-yellow-300',
    accentBorder: 'border-l-yellow-300',
  },

  [EquipmentCategory.BALLISTIC_WEAPON]: {
    label: 'Ballistic',
    badgeVariant: 'red',
    slotBg: 'bg-red-700',
    slotBorder: 'border-red-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-red-600',
    indicatorBg: 'bg-red-500',
    accentBorder: 'border-l-red-500',
  },

  [EquipmentCategory.MISSILE_WEAPON]: {
    label: 'Missile',
    badgeVariant: 'teal',
    slotBg: 'bg-teal-700',
    slotBorder: 'border-teal-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-teal-600',
    indicatorBg: 'bg-teal-500',
    accentBorder: 'border-l-teal-500',
  },

  [EquipmentCategory.ARTILLERY]: {
    label: 'Artillery',
    badgeVariant: 'violet',
    slotBg: 'bg-violet-700',
    slotBorder: 'border-violet-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-violet-600',
    indicatorBg: 'bg-violet-500',
    accentBorder: 'border-l-violet-500',
  },

  [EquipmentCategory.CAPITAL_WEAPON]: {
    label: 'Capital',
    badgeVariant: 'fuchsia',
    slotBg: 'bg-fuchsia-700',
    slotBorder: 'border-fuchsia-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-fuchsia-600',
    indicatorBg: 'bg-fuchsia-500',
    accentBorder: 'border-l-fuchsia-500',
  },

  [EquipmentCategory.PHYSICAL_WEAPON]: {
    label: 'Physical',
    badgeVariant: 'pink',
    slotBg: 'bg-pink-700',
    slotBorder: 'border-pink-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-pink-600',
    indicatorBg: 'bg-pink-400',
    accentBorder: 'border-l-pink-400',
  },

  // -------------------------------------------------------------------------
  // AMMUNITION - Slots and bars take the weapon's colour (plus stripes in
  // slots); this neutral covers ammunition with no weapon type and the key.
  // -------------------------------------------------------------------------

  [EquipmentCategory.AMMUNITION]: {
    label: 'Ammo',
    badgeVariant: 'slate',
    slotBg: 'bg-slate-600',
    slotBorder: 'border-slate-300',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-slate-500',
    indicatorBg: 'bg-slate-300 ammo-dot',
    accentBorder: 'border-l-slate-300',
  },

  // OTHER EQUIPMENT - Avoiding reserved system component colors

  [EquipmentCategory.ELECTRONICS]: {
    label: 'Electronics',
    badgeVariant: 'lime',
    slotBg: 'bg-lime-700',
    slotBorder: 'border-lime-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-lime-600',
    indicatorBg: 'bg-lime-400',
    accentBorder: 'border-l-lime-400',
  },

  [EquipmentCategory.MOVEMENT]: {
    label: 'Movement',
    badgeVariant: 'emerald',
    slotBg: 'bg-emerald-700',
    slotBorder: 'border-emerald-400',
    slotText: 'text-white',
    slotHoverBg: 'hover:bg-emerald-600',
    indicatorBg: 'bg-emerald-600',
    accentBorder: 'border-l-emerald-600',
  },

  [EquipmentCategory.STRUCTURAL]: {
    label: 'Structural',
    ...NEUTRAL_EQUIPMENT,
  },

  [EquipmentCategory.MISC_EQUIPMENT]: {
    label: 'Misc',
    ...NEUTRAL_EQUIPMENT,
  },
};
