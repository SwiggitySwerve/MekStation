/**
 * Armor technology level -> side. `mtf-component-vocabulary.json`
 * (`clanTechLevels`) is the one owner, read here and by the catalog converter.
 *
 * MegaMek 48fcb2f64: `ArmorType.forEntity` (ArmorType.java:96-101) weighs the
 * Clan ArmorType when `TechConstants.isClan` (TechConstants.java:394-399)
 * holds for the location's armor technology level.
 */
import { TechBase } from '@/types/enums/TechBase';

import vocabulary from './mtf-component-vocabulary.json';

const CLAN_TECH_LEVELS: ReadonlySet<number> = new Set(
  vocabulary.clanTechLevels.levels,
);

export function isClanTechLevel(level: number): boolean {
  return CLAN_TECH_LEVELS.has(level);
}

/** Total Warfare levels, MegaMek 48fcb2f64 TechConstants.java:55-75. */
export function standardArmorTechLevel(side: TechBase): number {
  return side === TechBase.CLAN ? 2 : 1;
}

/** A tech side as the unit contract spells it. */
export type ContractTechSide = 'CLAN' | 'INNER_SPHERE';

// MegaMek 48fcb2f64 ArmorType.java:70-82,122-210: the armor codes with separate
// Inner Sphere and Clan types. Every other code has one type for both sides.
const TWO_SIDED_ARMOR_CODES: ReadonlySet<number | undefined> = new Set([
  1, 2, 3, 11, 12, 13, 19, 28, 31, 32, 33, 37, 38, 41,
]);

/**
 * The `componentTechBases` field a BLK unit states. A Mixed unit states its
 * chassis side and, when `armor` is given, its armor side. Another unit states
 * only an armor side that differs from its own, and only for armor that has two
 * sides. Leave `armor` out for a unit without one armor side (patchwork).
 */
export function blkComponentTechBases(
  chassis: ContractTechSide,
  isMixedTech: boolean,
  armor?: {
    /** The side the file states for its armor, when it states one. */
    readonly stated: ContractTechSide | undefined;
    /** The armor code the unit's loader uses. */
    readonly loadedCode: () => number | undefined;
  },
): {
  readonly componentTechBases?: {
    readonly chassis?: ContractTechSide;
    readonly armor?: ContractTechSide;
  };
} {
  if (isMixedTech) {
    return {
      componentTechBases: {
        chassis,
        armor: armor ? (armor.stated ?? chassis) : undefined,
      },
    };
  }
  const side = armor?.stated;
  if (
    side === undefined ||
    side === chassis ||
    !TWO_SIDED_ARMOR_CODES.has(armor?.loadedCode())
  )
    return {};
  return { componentTechBases: { armor: side } };
}
