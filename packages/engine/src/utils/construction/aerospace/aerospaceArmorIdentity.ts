/** Aerospace native and editor armor identity, shared by construction and BLK export.
 * MegaMek 48fcb2f64, BLKSmallCraftFile.java:154-163, BLKFile.java:1950-1958,
 * ArmorType.java:96-101,567-664,1186,1207 and SmallCraft.java:783-795.
 */
import { encodeBlkArmorType } from '@/services/conversion/BlkArmorCodes';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { standardArmorTechLevel } from '@/types/formats/ArmorTechSide';
import armorCodes from '@/types/formats/blk-armor-codes.json';
import { itemAt } from '@/utils/indexed';

// TechConstants.java:58-59 (48fcb2f64)
const TECH_LEVEL_IS = standardArmorTechLevel(TechBase.INNER_SPHERE);
const TECH_LEVEL_CLAN = standardArmorTechLevel(TechBase.CLAN);

export interface ArmorProjection {
  readonly code: number;
  readonly techLevel?: number;
}

/**
 * Fighter/ConvFighter armor code + tech level (`EquipmentType.java:85-124`).
 * Aerospace uses `T_ARMOR_ALUM` (19/20/21/27) rather than Mek Ferro-Fibrous (1/5/6).
 */
export function resolveFighterArmor(armorType: ArmorTypeEnum): ArmorProjection {
  switch (armorType) {
    case ArmorTypeEnum.STANDARD:
      return { code: 0 };
    case ArmorTypeEnum.FERRO_FIBROUS_IS:
      return { code: 19, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.FERRO_FIBROUS_CLAN:
      return { code: 19, techLevel: TECH_LEVEL_CLAN };
    case ArmorTypeEnum.HEAVY_FERRO:
      return { code: 20, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.LIGHT_FERRO:
      return { code: 21, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.FERRO_FIBROUS_PROTO:
      return { code: 27, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.REACTIVE:
      return { code: 2, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.REACTIVE_CLAN:
      return { code: 2, techLevel: TECH_LEVEL_CLAN };
    case ArmorTypeEnum.REFLECTIVE:
      return { code: 3, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.REFLECTIVE_CLAN:
      return { code: 3, techLevel: TECH_LEVEL_CLAN };
    case ArmorTypeEnum.HARDENED:
      return { code: 4 };
    case ArmorTypeEnum.FERRO_LAMELLOR:
      return { code: 16, techLevel: TECH_LEVEL_CLAN };
    case ArmorTypeEnum.STEALTH:
      return { code: 22, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.ANTI_PENETRATIVE_ABLATION:
      return { code: 23, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.BALLISTIC_REINFORCED:
      return { code: 26, techLevel: TECH_LEVEL_IS };
    case ArmorTypeEnum.PRIMITIVE:
      return { code: 39, techLevel: TECH_LEVEL_IS };
    default:
      return { code: encodeBlkArmorType(armorType) };
  }
}

/** Standard Aerospace has a single editor type, but two native densities. */
export function usesSmallCraftStandardArmor(tag: string | undefined): boolean {
  return tag === 'AEROSPACE' || tag === 'STANDARD';
}

/**
 * Resolve an explicit `smallCraftArmorType` contract tag to its BLK armor code
 * and optional tech level (`BLKSmallCraftFile.java:154-166`), returning
 * `undefined` when the tag is unrecognized.
 */
export function resolveSmallCraftArmorTag(
  smallCraftArmorType: string,
  armorType?: ArmorTypeEnum,
  standardArmorSide?: TechBase,
): ArmorProjection | undefined {
  if (usesSmallCraftStandardArmor(smallCraftArmorType)) {
    return standardArmorSide === undefined
      ? { code: 41 }
      : { code: 41, techLevel: standardArmorTechLevel(standardArmorSide) };
  }
  if (smallCraftArmorType === 'FERRO_FIBROUS_CLAN') {
    return resolveFighterArmor(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
  }
  if (smallCraftArmorType === 'FERRO_FIBROUS_IS') {
    return resolveFighterArmor(ArmorTypeEnum.FERRO_FIBROUS_IS);
  }
  const entries = Object.entries(armorCodes).filter(
    ([, tag]) => tag === smallCraftArmorType,
  );
  if (entries.length === 0) return undefined;
  const preferred =
    entries.find(([rawCode]) => {
      const n = Number(rawCode);
      return n >= 11 && n <= 41;
    }) ?? itemAt(entries, 0);
  const code = Number(preferred[0]);
  if (code === 1 || code === 19) {
    const techLevel =
      armorType === ArmorTypeEnum.FERRO_FIBROUS_IS ||
      armorType === ArmorTypeEnum.FERRO_FIBROUS_CLAN
        ? resolveFighterArmor(armorType).techLevel
        : undefined;
    return techLevel !== undefined ? { code: 19, techLevel } : { code: 19 };
  }
  if (code === 5) return resolveFighterArmor(ArmorTypeEnum.LIGHT_FERRO);
  if (code === 6) return resolveFighterArmor(ArmorTypeEnum.HEAVY_FERRO);
  return { code };
}

/** SmallCraft armor code + tech level (`BLKSmallCraftFile.java:154-166`). */
export function resolveSmallCraftArmor(
  armorType: ArmorTypeEnum,
  smallCraftArmorType: string | undefined,
  standardArmorSide?: TechBase,
): ArmorProjection {
  if (smallCraftArmorType) {
    const resolved = resolveSmallCraftArmorTag(
      smallCraftArmorType,
      armorType,
      standardArmorSide,
    );
    if (resolved) return resolved;
  }
  switch (armorType) {
    case ArmorTypeEnum.STANDARD:
      return { code: 41 };
    case ArmorTypeEnum.FERRO_FIBROUS_IS:
    case ArmorTypeEnum.FERRO_FIBROUS_CLAN:
    case ArmorTypeEnum.LIGHT_FERRO:
    case ArmorTypeEnum.HEAVY_FERRO:
    case ArmorTypeEnum.FERRO_FIBROUS_PROTO:
      return resolveFighterArmor(armorType);
    default:
      return { code: encodeBlkArmorType(armorType) };
  }
}
