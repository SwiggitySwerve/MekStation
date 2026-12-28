import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type { IInfantry, IProtoMech } from '@/types/unit/PersonnelInterfaces';

import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { ProtoMechLocation } from '@/types/construction/UnitLocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { INFANTRY_ARMOR_FLAG_TAGS } from '@/types/unit/InfantryInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { resolveInfantryArmorKitNames } from '@/utils/construction/infantry/infantryBVAdapter';
import { parseInfantryProstheticEnhancements } from '@/utils/construction/infantry/infantryBVFactors';
import { lookupDeclaredInfantryMotion } from '@/utils/construction/infantry/infantryMotionFacts';
import {
  hasTroopersAntiMekGear,
  unknownFieldGunLines,
} from '@/utils/construction/infantry/infantrySourceMounts';
import {
  getInfantryKitDivisor,
  resolveInfantryArmorFlags,
} from '@/utils/construction/infantry/nativeArmorKits';
import { PROTO_ARMOR_CODES } from '@/utils/construction/protomech/armorType';
import {
  decodeBlkUnitTechnology,
  SOURCE_RULES_LEVEL_ORDER,
  UnitTechnologyDecodeError,
} from '@/utils/construction/unitTechnology';

import {
  BlkProjectionError,
  findRawTag,
  isContractEngineRating,
  firstTagValue,
  parseStrictInt,
  parseStrictNonNegativeNumber,
} from './importBLKDefinition.helpers';
import { projectInfantryDefinition } from './unitLoaderService/infantryDefinitionProjection';

const PROTO_CONTRACT_LOCATION_BY_VALUE: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.entries(ProtoMechLocation).map(([key, value]) => [value, key]),
  );

function protoContractLocation(location: string, blockKey?: string): string {
  if (blockKey?.trim().toLowerCase() === 'body') return 'BODY';
  const tag = PROTO_CONTRACT_LOCATION_BY_VALUE[location];
  if (!tag)
    throw new BlkProjectionError(`Unsupported ProtoMech location: ${location}`);
  return tag;
}

/** Normalized UnitContract fields for ProtoMechs. */
export function projectProtoMechBlkDefinition(
  document: IBlkDocument,
  unit: IProtoMech,
): Record<string, unknown> {
  const effectiveArmorCode =
    unit.armorType === undefined || unit.armorType === 0
      ? PROTO_ARMOR_CODES.STANDARD_PROTOMEK
      : unit.armorType;
  const armorType = Object.entries(PROTO_ARMOR_CODES).find(
    ([, code]) => code === effectiveArmorCode,
  )?.[0];
  if (!armorType)
    throw new BlkProjectionError(
      `Unsupported ProtoMech armor_type: ${unit.armorType}`,
    );

  const byLocation: Record<string, number> = {
    HEAD: unit.armorByLocation[ProtoMechLocation.HEAD],
    TORSO: unit.armorByLocation[ProtoMechLocation.TORSO],
    RIGHT_ARM: unit.armorByLocation[ProtoMechLocation.RIGHT_ARM],
    LEFT_ARM: unit.armorByLocation[ProtoMechLocation.LEFT_ARM],
    LEGS: unit.armorByLocation[ProtoMechLocation.LEGS],
    ...(unit.hasMainGun
      ? { MAIN_GUN: unit.armorByLocation[ProtoMechLocation.MAIN_GUN] }
      : {}),
  };

  const rawArmorTech =
    findRawTag(document.rawTags, 'armor_tech_level') ??
    findRawTag(document.rawTags, 'armor_tech');
  const sourceTechLevel =
    rawArmorTech === undefined
      ? undefined
      : parseStrictInt(rawArmorTech, 'armor_tech_level', -1, 999);

  const equipment = unit.equipment.map((mount) => ({
    id: mount.equipmentId,
    name: mount.name,
    location: protoContractLocation(mount.location, mount.blkSource?.blockKey),
  }));
  const mainGunWeapons = unit.hasMainGun
    ? equipment
        .filter((mount) => mount.location === 'MAIN_GUN')
        .map(({ id, name }) => ({ id, name }))
    : [];

  return {
    isQuad: unit.chassisType === ProtoChassis.QUAD,
    isGlider: unit.chassisType === ProtoChassis.GLIDER,
    hasMainGun: unit.hasMainGun,
    motionType: unit.motionType,
    // BLKProtoMekFile.java:93-95: ProtoMeks always use fusion engines.
    engine: {
      type: 'FUSION',
      ...(isContractEngineRating(unit.engineRating)
        ? { rating: unit.engineRating }
        : {}),
    },
    movement: {
      ...unit.movement,
      cruiseMP: unit.cruiseMP,
      jumpMP: unit.jumpMP,
    },
    armor: {
      type: armorType,
      ...(sourceTechLevel === undefined ? {} : { sourceTechLevel }),
      byLocation,
    },
    ...(mainGunWeapons.length ? { mainGun: { weapons: mainGunWeapons } } : {}),
    equipment,
  };
}

/** Normalized UnitContract fields for Infantry, retaining protection/divisor tags. */
export function projectInfantryBlkDefinition(
  document: IBlkDocument,
  unit: IInfantry,
): Record<string, unknown> {
  const rawMotion = document.motionType?.trim() ?? '';
  const declaredMotion =
    rawMotion && !rawMotion.startsWith('Beast:')
      ? lookupDeclaredInfantryMotion(rawMotion)
      : undefined;
  if (rawMotion && !rawMotion.startsWith('Beast:') && !declaredMotion) {
    throw new BlkProjectionError(
      `Invalid infantry movement type: "${rawMotion}" (BLKInfantryFile.java:101-104)`,
    );
  }

  let techIdentity: ReturnType<typeof decodeBlkUnitTechnology> | undefined;
  if (document.type) {
    try {
      techIdentity = decodeBlkUnitTechnology(document.type, document.year);
    } catch (error) {
      if (!(error instanceof UnitTechnologyDecodeError)) throw error;
    }
  }

  // BLKInfantryFile.java:183-191: explicit <armorKit> must name a real F_ARMOR_KIT.
  const rawArmorKit = document.armorKit?.trim();
  if (rawArmorKit && getInfantryKitDivisor(rawArmorKit) === undefined) {
    throw new BlkProjectionError(
      `${rawArmorKit} is not an infantry armor kit (BLKInfantryFile.java:185-189)`,
    );
  }

  const armorFlags = INFANTRY_ARMOR_FLAG_TAGS.filter((flag) => {
    const raw = findRawTag(document.rawTags, flag);
    if (raw === undefined) return false;
    const text = firstTagValue(raw)?.toLowerCase();
    return text !== 'false' && text !== '0';
  });
  const rawDivisor =
    findRawTag(document.rawTags, 'armordivisor') ??
    findRawTag(document.rawTags, 'InfantryArmor');
  const customArmorDamageDivisor =
    rawDivisor === undefined
      ? undefined
      : parseStrictNonNegativeNumber(rawDivisor, 'armordivisor');
  const customArmorName = firstTagValue(
    findRawTag(document.rawTags, 'armor_name'),
  );
  const resolvedArmorKit = resolveInfantryArmorKitNames(document.rawTags)[0];
  const projectedArmorKit = resolvedArmorKit ?? rawArmorKit;

  // BLKInfantryFile.java:357-375 (48fcb2f64): disposableWeapon requires >= Advanced.
  const disposableWeapon = firstTagValue(
    findRawTag(document.rawTags, 'disposableWeapon'),
  );
  if (
    disposableWeapon !== undefined &&
    techIdentity !== undefined &&
    SOURCE_RULES_LEVEL_ORDER[techIdentity.rulesLevel] <
      SOURCE_RULES_LEVEL_ORDER[RulesLevel.ADVANCED]
  ) {
    throw new BlkProjectionError(
      `Disposable Weapon requires Advanced or greater Tech Level (found: ${techIdentity.rulesLevel}) (BLKInfantryFile.java:359-363)`,
    );
  }

  // BLKInfantryFile.java:64-66,383-388 (48fcb2f64): SRM munition declaration.
  const rawSrmMunition = firstTagValue(
    findRawTag(document.rawTags, 'srmMunition'),
  );
  const srmMunition =
    rawSrmMunition !== undefined
      ? rawSrmMunition.toLowerCase() === 'inferno'
        ? 'Inferno'
        : rawSrmMunition
      : undefined;

  let prostheticEnhancements: Record<string, string>;
  let prostheticEnhancementCounts: Record<string, number>;
  try {
    ({ prostheticEnhancements, prostheticEnhancementCounts } =
      parseInfantryProstheticEnhancements(document.rawTags));
  } catch (error) {
    throw new BlkProjectionError(
      error instanceof Error ? error.message : String(error),
    );
  }
  const hasProsthetics = Object.keys(prostheticEnhancements).length > 0;

  const equipment = Object.entries(document.rawTags).flatMap(
    ([block, entries]) => {
      const location =
        block === 'Troopers Equipment'
          ? 'TROOPERS'
          : block === 'Field Guns Equipment'
            ? 'FIELD_GUNS'
            : undefined;
      return location
        ? (parseBlkLineList(entries) ?? []).map((name) => ({
            id: name,
            name,
            location,
          }))
        : [];
    },
  );

  // A platoon has no construction weight without each of its field gun lines.
  const unknownGuns = unknownFieldGunLines(
    equipment.flatMap((row) =>
      row.location === 'FIELD_GUNS' ? [row.name] : [],
    ),
  );
  if (unknownGuns.length > 0) {
    throw new BlkProjectionError(
      `Field guns equipment not in the equipment catalog: ${unknownGuns.join(', ')}`,
    );
  }

  // BLKInfantryFile.java:250-260 (48fcb2f64): legacy <antimek> != 8 equips AntiMekGear.
  const rawAntiMek = findRawTag(document.rawTags, 'antimek');
  if (rawAntiMek !== undefined) {
    const antiMekSkill = parseStrictInt(
      rawAntiMek,
      'antimek',
      -2147483648,
      2147483647,
    );
    if (antiMekSkill !== 8 && !hasTroopersAntiMekGear(equipment)) {
      equipment.push({
        id: 'AntiMekGear',
        name: 'AntiMekGear',
        location: 'TROOPERS',
      });
    }
  }

  const { armorKit: _omittedArmorKit, ...baseProjected } =
    projectInfantryDefinition({
      ...unit,
      platoonComposition: {
        squads: unit.numberOfSquads,
        troopersPerSquad: unit.squadSize,
      },
      motiveType: rawMotion || unit.motionType,
      armorKit: projectedArmorKit ?? '',
    });

  return {
    ...baseProjected,
    motionType:
      declaredMotion?.contractMotionType ?? unit.motionType.toUpperCase(),
    ...(projectedArmorKit !== undefined ? { armorKit: projectedArmorKit } : {}),
    ...(techIdentity?.isMixedTech
      ? {
          componentTechBases: {
            chassis:
              techIdentity.chassisTechBase === TechBase.CLAN
                ? 'CLAN'
                : 'INNER_SPHERE',
          },
        }
      : {}),
    specializations: unit.bvOffense?.specializations,
    augmentations: unit.bvOffense?.augmentations,
    effectiveArmorFlags: resolveInfantryArmorFlags(
      projectedArmorKit,
      armorFlags,
    ),
    ...(hasProsthetics
      ? { prostheticEnhancements, prostheticEnhancementCounts }
      : {}),
    ...(armorFlags.length ? { armorFlags } : {}),
    ...(customArmorDamageDivisor !== undefined && customArmorDamageDivisor > 0
      ? { customArmorDamageDivisor }
      : {}),
    ...(customArmorName ? { customArmorName } : {}),
    ...(disposableWeapon !== undefined ? { disposableWeapon } : {}),
    ...(srmMunition !== undefined ? { srmMunition } : {}),
    equipment,
  };
}
