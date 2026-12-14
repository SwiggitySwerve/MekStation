/**
 * Pinned Battle Armor source armor mass owner.
 *
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 * - `EquipmentType.java:113-123` (`T_ARMOR_BA_STANDARD = 28` .. `T_ARMOR_BA_REACTIVE = 38`)
 * - `BattleArmor.java:328` (default armor type is `T_ARMOR_BA_STANDARD = 28`)
 * - `ArmorType.java:70-82,1422-1834` (IS/Clan `weightPerPoint` in tons and opposite-side fallback)
 * - `BLKFile.java:1950-1989` (`setArmorTechLevelFromDataFile`, `normalizeAllTechBaseArmor`)
 * - `TestBattleArmor.java:503-510` (`getWeightArmor`)
 */

import { isClanTechLevel } from '@/types/formats/ArmorTechSide';

interface BAArmorSideWeights {
  readonly isTons?: number;
  readonly clanTons?: number;
  /** True when the IS record carries TechBase.ALL (normalized on non-mixed units). */
  readonly isAllTechBase?: boolean;
}

/**
 * Tons per armor point for every pinned Battle Armor `ArmorType` (`ArmorType.java:1422-1834`).
 * Single-side entries omit the absent side so `ArmorType.of` opposite-side fallback applies.
 */
const PINNED_BA_ARMOR_WEIGHTS: Readonly<Record<number, BAArmorSideWeights>> = {
  // T_ARMOR_BA_STANDARD: IS 0.050 (TechBase.ALL, :1430,1443), Clan 0.025 (:1459,1466)
  28: { isTons: 0.05, clanTons: 0.025, isAllTechBase: true },
  // T_ARMOR_BA_STANDARD_PROTOTYPE: IS 0.100 (:1489-1490)
  29: { isTons: 0.1 },
  // T_ARMOR_BA_STANDARD_ADVANCED: IS 0.040 (:1509-1510)
  30: { isTons: 0.04 },
  // T_ARMOR_BA_STEALTH_BASIC: IS 0.055 (:1582-1583), Clan 0.030 (:1605-1606)
  31: { isTons: 0.055, clanTons: 0.03 },
  // T_ARMOR_BA_STEALTH: IS 0.060 (:1630-1631), Clan 0.035 (:1655-1656)
  32: { isTons: 0.06, clanTons: 0.035 },
  // T_ARMOR_BA_STEALTH_IMP: IS 0.060 (:1680-1681), Clan 0.035 (:1705-1706)
  33: { isTons: 0.06, clanTons: 0.035 },
  // T_ARMOR_BA_STEALTH_PROTOTYPE: IS 0.100 (:1558-1559)
  34: { isTons: 0.1 },
  // T_ARMOR_BA_FIRE_RESIST: Clan 0.030 (:1533-1534)
  35: { clanTons: 0.03 },
  // T_ARMOR_BA_MIMETIC: IS 0.050 (:1729-1730)
  36: { isTons: 0.05 },
  // T_ARMOR_BA_REFLECTIVE: IS 0.055 (:1805-1806), Clan 0.030 (:1831-1832)
  37: { isTons: 0.055, clanTons: 0.03 },
  // T_ARMOR_BA_REACTIVE: IS 0.060 (:1754-1755), Clan 0.035 (:1780-1781)
  38: { isTons: 0.06, clanTons: 0.035 },
};

/**
 * Known IS/Clan TechConstants values that `BLKFile.normalizeAllTechBaseArmor`
 * (`BLKFile.java:1970-1989`) rewrites onto the unit's side. Unknown (`-1`)
 * and `T_TW_ALL` (`4`) / `T_ALL` (`13`) hit `default` and remain unchanged.
 */
const NORMALIZABLE_ARMOR_TECH_LEVELS = new Set([
  0, // T_INTRO_BOX_SET
  1, // T_IS_TW_NON_BOX
  2, // T_CLAN_TW
  3, // T_IS_TW_ALL
  5, // T_IS_ADVANCED
  6, // T_CLAN_ADVANCED
  7, // T_IS_EXPERIMENTAL
  8, // T_CLAN_EXPERIMENTAL
  9, // T_IS_UNOFFICIAL
  10, // T_CLAN_UNOFFICIAL
  11, // T_ALL_IS
  12, // T_ALL_CLAN
]);

export type BAArmorWeightResolution =
  | { readonly weightPerPoint: number; readonly clanArmor: boolean }
  | { readonly gap: string };

/**
 * Resolve the pinned Java `ArmorType.forEntity(ba).getWeightPerPoint()` in tons.
 *
 * Returns an explicit `gap` for non-BA or unknown `armor_type` codes instead
 * of guessing or falling back to zero.
 */
export function resolveBattleArmorSourceArmorWeightPerPoint(input: {
  readonly armorTypeCode: number;
  readonly armorTechLevel?: number;
  readonly isClanChassis: boolean;
  readonly isMixedTech: boolean;
}): BAArmorWeightResolution {
  const entry = PINNED_BA_ARMOR_WEIGHTS[input.armorTypeCode];
  if (!entry) {
    return {
      gap: `Unsupported Battle Armor armor_type ${input.armorTypeCode} (expected 28-38 per EquipmentType.java:113-123)`,
    };
  }

  // BLKFile.java:1951-1957: absent armor_tech_level/armor_tech defaults to the
  // entity's own tech base side.
  let clanSide =
    input.armorTechLevel === undefined
      ? input.isClanChassis
      : isClanTechLevel(input.armorTechLevel);

  // BLKFile.java:1965-1989: non-mixed units normalize TechBase.ALL armor
  // records onto the unit's side for known IS/Clan tech constants.
  const initialUsesAllTechBase =
    !clanSide && entry.isAllTechBase === true && entry.isTons !== undefined;
  if (
    !input.isMixedTech &&
    initialUsesAllTechBase &&
    input.armorTechLevel !== undefined &&
    NORMALIZABLE_ARMOR_TECH_LEVELS.has(input.armorTechLevel)
  ) {
    clanSide = input.isClanChassis;
  }

  // ArmorType.java:75-81: look up requested side, falling back to opposite side
  // when the armor exists on only one tech base.
  if (clanSide) {
    if (entry.clanTons !== undefined) {
      return { weightPerPoint: entry.clanTons, clanArmor: true };
    }
    if (entry.isTons !== undefined) {
      return { weightPerPoint: entry.isTons, clanArmor: false };
    }
  } else {
    if (entry.isTons !== undefined) {
      return { weightPerPoint: entry.isTons, clanArmor: false };
    }
    if (entry.clanTons !== undefined) {
      return { weightPerPoint: entry.clanTons, clanArmor: true };
    }
  }

  return {
    gap: `No pinned weightPerPoint for Battle Armor armor_type ${input.armorTypeCode}`,
  };
}
