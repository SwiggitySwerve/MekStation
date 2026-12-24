import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IAerospace,
  IConventionalFighter,
  ISmallCraft,
} from '@/types/unit/AerospaceInterfaces';

import { isClanBlkEngine } from '@/services/conversion/blkEngineIdentity';
import { resolveSmallCraftBlkArmorWeightDivergence } from '@/services/conversion/BlkExportAerospaceMetadata';
import { resolveSmallCraftUnitPaidTonnage } from '@/services/conversion/smallCraftArmorWeight';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import cockpitCodes from '@/types/formats/blk-aerospace-cockpit.json';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { resolveBlkAerospaceHeatSinkType } from '@/utils/construction/aerospace/aerospaceBVUnitAdapter';
import { computeAerospaceEngineRating } from '@/utils/construction/aerospace/engineRating';
import { resolveFwsBlkImportArmor } from '@/utils/construction/aerospace/fwsArmorIdentity';

import {
  BlkProjectionError,
  CONTRACT_MAX_ENGINE_RATING,
  findRawTag,
  parseStrictInt,
  parseStrictNonNegativeNumber,
  resolveContractArmorType,
  resolveContractEngineName,
} from './importBLKDefinition.helpers';

const REAR_MOUNT_PREFIX = '(R) ';

const AERO_EQUIPMENT_LOCATIONS: Readonly<Record<string, string>> = {
  nose: 'NOSE',
  front: 'NOSE',
  'left wing': 'LEFT_WING',
  left: 'LEFT_WING',
  'right wing': 'RIGHT_WING',
  right: 'RIGHT_WING',
  aft: 'AFT',
  rear: 'AFT',
  fuselage: 'FUSELAGE',
  body: 'FUSELAGE',
  wings: 'WINGS',
};

const SMALL_CRAFT_EQUIPMENT_LOCATIONS: Readonly<Record<string, string>> = {
  nose: 'NOSE',
  'left side': 'LEFT_SIDE',
  'left wing': 'LEFT_SIDE',
  'right side': 'RIGHT_SIDE',
  'right wing': 'RIGHT_SIDE',
  aft: 'AFT',
  hull: 'HULL',
  fuselage: 'FUSELAGE',
  body: 'FUSELAGE',
};

function parseOptionalTagInt(
  rawTags: IBlkDocument['rawTags'],
  key: string,
  min: number,
  max: number,
): number | undefined {
  const raw = findRawTag(rawTags, key);
  return raw === undefined ? undefined : parseStrictInt(raw, key, min, max);
}

function resolveAerospaceCockpit(doc: IBlkDocument, type: UnitType): string {
  if (type !== UnitType.AEROSPACE) return 'STANDARD';
  const code = parseOptionalTagInt(doc.rawTags, 'cockpit_type', 0, 999);
  if (code === undefined) return 'STANDARD';
  const name = (cockpitCodes as Readonly<Record<string, string>>)[String(code)];
  if (!name) {
    throw new BlkProjectionError(`Unsupported aerospace cockpit_type: ${code}`);
  }
  return name;
}

/**
 * Fighter engine rating from pinned MegaMek 48fcb2f64:
 * - BLKAeroSpaceFighterFile.java:133-141: (SafeThrust - 2) * trunc(tonnage),
 *   primitive rounds * 1.2 up to multiple of 5.
 * - BLKConvFighterFile.java:118: SafeThrust * trunc(tonnage).
 * - BLKFixedWingSupportFile.java:100-106 & Engine.java:getRating:
 *   min(500, tonnage * SafeThrust).
 */
function resolveAerospaceEngineRating(
  unit: IAerospace | IConventionalFighter,
  isFws: boolean,
  cockpit: string,
): number | undefined {
  const family = isFws
    ? 'fixedWingSupport'
    : unit.unitType === UnitType.CONVENTIONAL_FIGHTER
      ? 'conventionalFighter'
      : 'aerospaceFighter';
  const rating = computeAerospaceEngineRating({
    family,
    tonnage: unit.tonnage,
    safeThrust: unit.movement.safeThrust,
    ...(family === 'aerospaceFighter'
      ? { primitiveCockpit: cockpit === 'PRIMITIVE' }
      : {}),
  });
  return rating !== undefined &&
    Number.isFinite(rating) &&
    rating >= 0 &&
    rating <= CONTRACT_MAX_ENGINE_RATING
    ? rating
    : undefined;
}

function projectAerospaceEquipment(
  document: IBlkDocument,
  isSmallCraft: boolean,
): Record<string, unknown>[] {
  const locationMap = isSmallCraft
    ? SMALL_CRAFT_EQUIPMENT_LOCATIONS
    : AERO_EQUIPMENT_LOCATIONS;
  const equipment: Record<string, unknown>[] = [];
  for (const [block, items] of Object.entries(document.equipmentByLocation)) {
    if (items.length === 0) continue;
    const key = block
      .replace(/ equipment$/i, '')
      .trim()
      .toLowerCase();
    const location = locationMap[key];
    if (!location) {
      throw new BlkProjectionError(
        `Unsupported aerospace equipment location block: ${block}`,
      );
    }
    for (const rawItem of items) {
      const trimmed = rawItem.trim();
      if (!trimmed) continue;
      // BLKAeroSpaceFighterFile.java:241-253; BLKFixedWingSupportFile.java:200-212.
      const isRearMounted = trimmed.startsWith(REAR_MOUNT_PREFIX);
      const token = isRearMounted
        ? trimmed.slice(REAR_MOUNT_PREFIX.length).trim()
        : trimmed;
      equipment.push({
        id: token,
        name: token,
        location,
        ...(isRearMounted ? { isRearMounted: true } : {}),
        ...(/:omni\b/i.test(token) ? { isOmniPodMounted: true } : {}),
      });
    }
  }
  return equipment;
}

function parseCargoCapacityFromTransporters(
  transporters: readonly string[] | undefined,
  fallback: number,
): number {
  const capacities = (transporters ?? [])
    .filter((line) => line.toLowerCase().startsWith('cargobay:'))
    .map((line) => Number(line.split(':')[1]))
    .filter(Number.isFinite);
  if (capacities.length === 0) return fallback;
  return Math.round(capacities.reduce((a, b) => a + b, 0) * 100) / 100;
}

/**
 * Resolve uniform BLK armor tech side (`BLKFile.java:1951-1958`) and Small Craft
 * `<armorWeight>` paid-tonnage divergence (`BLKSmallCraftFile.java:200-204`,
 * `BLKFile.java:1371-1373`).
 */
function resolveUniformBlkArmorMetadata(
  document: IBlkDocument,
  unit: IAerospace | IConventionalFighter | ISmallCraft,
  isSmallCraft: boolean,
  armorTypeTag: string,
  byArc: Readonly<Record<string, number>>,
) {
  const { rawTags } = document;
  const chassisTechBase = isClanSourceChassis(document.type)
    ? TechBase.CLAN
    : TechBase.INNER_SPHERE;
  let effectiveArmorTechBase = chassisTechBase;
  let armorComponentTechBase: 'CLAN' | 'INNER_SPHERE' | undefined;
  const rawLevel =
    armorTypeTag !== 'PATCHWORK'
      ? (findRawTag(rawTags, 'armor_tech_level') ??
        findRawTag(rawTags, 'armor_tech'))
      : undefined;
  if (rawLevel !== undefined) {
    // -2 is T_ALLOWED_ALL (TechConstants.java:55), loaded as written.
    const parsed = parseStrictInt(rawLevel, 'armor_tech_level', -2, 999);
    // Explicit -1 also selects IS via TechConstants.java:394-399.
    if (parsed >= 0 || isSmallCraft) {
      const armorIsClan = isClanTechLevel(parsed);
      effectiveArmorTechBase = armorIsClan
        ? TechBase.CLAN
        : TechBase.INNER_SPHERE;
      if (armorIsClan !== (unit.techBase === TechBase.CLAN)) {
        armorComponentTechBase = armorIsClan ? 'CLAN' : 'INNER_SPHERE';
      }
    }
  }
  if (!isSmallCraft) return { armorComponentTechBase };
  const resolvedPaid = resolveSmallCraftUnitPaidTonnage(
    unit as ISmallCraft,
    document,
  );
  if (!resolvedPaid.ok) throw new BlkProjectionError(resolvedPaid.error);
  if (resolvedPaid.value === undefined) return { armorComponentTechBase };
  try {
    return {
      armorComponentTechBase,
      paidTonnage: resolveSmallCraftBlkArmorWeightDivergence({
        ...unit,
        paidTonnage: resolvedPaid.value,
        chassisTechBase,
        effectiveArmorTechBase,
        armorTypeTag,
        armorTypeByArc:
          'armorTypeByArc' in unit ? unit.armorTypeByArc : undefined,
        armorByArc: byArc,
      }),
    };
  } catch (error) {
    throw new BlkProjectionError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

/** Normalized UnitContract fields for ASF, ConvFighter, FixedWingSupport, SmallCraft. */
export function projectAerospaceBlkDefinition(
  document: IBlkDocument,
  unit: IAerospace | IConventionalFighter | ISmallCraft,
): Record<string, unknown> {
  const { rawTags } = document;
  const isSmallCraft = unit.unitType === UnitType.SMALL_CRAFT;
  const isFixedWingSupport =
    unit.unitType === UnitType.CONVENTIONAL_FIGHTER &&
    'isFixedWingSupport' in unit &&
    unit.isFixedWingSupport === true;
  const subType =
    unit.unitType === UnitType.AEROSPACE
      ? 'AerospaceFighter'
      : isFixedWingSupport
        ? 'FixedWingSupport'
        : isSmallCraft
          ? 'SmallCraft'
          : 'ConventionalFighter';
  const cockpit = resolveAerospaceCockpit(document, unit.unitType);
  const rawClanEngine = findRawTag(rawTags, 'clan_engine');

  let engine: Record<string, unknown>;
  let clanEngine: boolean | undefined;
  if (isSmallCraft) {
    // BLKSmallCraftFile.java:147-148; SmallCraft.java:128-130.
    engine = { type: 'ICE' };
  } else {
    const rawName = resolveContractEngineName(unit.engineType);
    const loaderKey =
      subType === 'AerospaceFighter'
        ? 'AeroSpaceFighter'
        : isFixedWingSupport
          ? 'FixedWingSupport'
          : 'ConvFighter';
    const isClan = isClanBlkEngine(loaderKey, document.type, rawClanEngine);
    if (rawClanEngine !== undefined) clanEngine = isClan;
    const rating = resolveAerospaceEngineRating(
      unit,
      isFixedWingSupport,
      cockpit,
    );
    engine = {
      type: rawName === 'XL' && isClan ? 'CLAN_XL' : rawName,
      ...(rating !== undefined && { rating }),
    };
  }

  // BLKSmallCraftFile.java:154-162 normalizes absent/0 armor_type to AEROSPACE (41).
  // BLKFile.java:484-532: FixedWingSupport separates installed armor_type from protection barrating.
  let armorType: string;
  let barRating: number | undefined;
  let barMaterialRating: number | undefined;
  let armorComponentTechBase: 'CLAN' | 'INNER_SPHERE' | undefined;
  if (isFixedWingSupport) {
    const fwsArmor = resolveFwsBlkImportArmor({
      rawTags,
      armorType:
        document.armorType ??
        (unit.armorType === JAVA_PATCHWORK_ARMOR_CODE
          ? JAVA_PATCHWORK_ARMOR_CODE
          : undefined),
      barRating: document.barRating,
      armorTypeByArc:
        'armorTypeByArc' in unit ? unit.armorTypeByArc : undefined,
      unitIsClan: unit.techBase === TechBase.CLAN,
    });
    if (!fwsArmor.ok) throw new BlkProjectionError(fwsArmor.error);
    ({ barRating, barMaterialRating, armorComponentTechBase } = fwsArmor);
    armorType = resolveContractArmorType(fwsArmor.armorCode);
  } else {
    armorType = resolveContractArmorType(
      isSmallCraft && unit.armorType === 0 ? 41 : unit.armorType,
    );
  }
  const byArc: Record<string, number> = isSmallCraft
    ? {
        NOSE: unit.armorByArc.nose,
        RIGHT_SIDE: unit.armorByArc.rightSide,
        LEFT_SIDE: unit.armorByArc.leftSide,
        AFT: unit.armorByArc.aft,
      }
    : {
        NOSE: unit.armorByArc.nose,
        RIGHT_WING: unit.armorByArc.rightWing,
        LEFT_WING: unit.armorByArc.leftWing,
        AFT: unit.armorByArc.aft,
      };

  // BLKFixedWingSupportFile.java:132-147,170-172: explicit ratings only; no invented default.
  const fwsFields: Record<string, unknown> = {};
  if (isFixedWingSupport) {
    const s = parseOptionalTagInt(rawTags, 'structural_tech_rating', 0, 5);
    const e = parseOptionalTagInt(rawTags, 'engine_tech_rating', 0, 5) ?? s;
    const a = parseOptionalTagInt(rawTags, 'armor_tech_rating', 0, 5) ?? s;
    const fc = findRawTag(rawTags, 'baseChassisFireConWeight');
    Object.assign(
      fwsFields,
      s !== undefined && { structuralTechRating: s },
      e !== undefined && { engineTechRating: e },
      a !== undefined && { armorTechRating: a },
      fc !== undefined && {
        baseChassisFireConWeight: parseStrictNonNegativeNumber(
          fc,
          'baseChassisFireConWeight',
        ),
      },
    );
  }

  const rawOmni = findRawTag(rawTags, 'omni');
  const omniPodHeatSinks = parseOptionalTagInt(
    rawTags,
    'omnipodheatsinks',
    0,
    10000,
  );
  // BLKConvFighterFile.java:165-167: presence of <vstol> sets VSTOL airframe on ConvFighter.
  const isVstolConvFighter =
    unit.unitType === UnitType.CONVENTIONAL_FIGHTER &&
    !isFixedWingSupport &&
    findRawTag(rawTags, 'vstol') !== undefined;

  // Entity.java:351,17917-17922: -1 means unspecified; positive integer is originalBuildYear.
  const parsedBuildYear = parseOptionalTagInt(
    rawTags,
    'originalBuildYear',
    -1,
    9999,
  );
  const originalBuildYear =
    parsedBuildYear !== undefined && parsedBuildYear > 0
      ? parsedBuildYear
      : undefined;

  // BLKSmallCraftFile.java:68-70,102-108 & BLKFile.java:1307-1318: retain explicit zero and omit unknown.
  const designType = isSmallCraft
    ? parseOptionalTagInt(rawTags, 'designtype', 0, 1)
    : undefined;
  const lifeBoats = isSmallCraft
    ? parseOptionalTagInt(rawTags, 'life_boat', 0, 10000)
    : undefined;
  const escapePods = isSmallCraft
    ? parseOptionalTagInt(rawTags, 'escape_pod', 0, 10000)
    : undefined;

  const uniformArmor = isFixedWingSupport
    ? undefined
    : resolveUniformBlkArmorMetadata(
        document,
        unit,
        isSmallCraft,
        armorType,
        byArc,
      );
  if (uniformArmor?.armorComponentTechBase !== undefined) {
    armorComponentTechBase = uniformArmor.armorComponentTechBase;
  }
  const smallCraftPaidTonnage = uniformArmor?.paidTonnage;

  return {
    subType,
    ...(isFixedWingSupport && { isFixedWingSupport: true }),
    ...(isVstolConvFighter && { vstol: true }),
    ...(originalBuildYear !== undefined && { originalBuildYear }),
    motionType: unit.motionType.toUpperCase(),
    movement: unit.movement,
    fuel: unit.fuel,
    structuralIntegrity: unit.structuralIntegrity,
    engine,
    ...(clanEngine !== undefined && { clanEngine }),
    ...(rawOmni !== undefined && { isOmni: true }),
    ...(omniPodHeatSinks !== undefined && { omniPodHeatSinks }),
    ...fwsFields,
    cockpit,
    heatSinks: {
      type: resolveBlkAerospaceHeatSinkType(unit.heatSinkType),
      count: unit.heatSinks,
    },
    armor: {
      type: armorType,
      ...(barRating !== undefined && { barRating }),
      ...(barMaterialRating !== undefined && { barMaterialRating }),
      byArc,
      ...('armorTypeByArc' in unit && unit.armorTypeByArc
        ? { typeByArc: unit.armorTypeByArc }
        : {}),
      ...(smallCraftPaidTonnage !== undefined && {
        paidTonnage: smallCraftPaidTonnage,
      }),
    },
    ...(armorComponentTechBase !== undefined && {
      componentTechBases: { armor: armorComponentTechBase },
    }),
    ...(document.transporters?.length
      ? { transporters: [...document.transporters] }
      : {}),
    ...(isSmallCraft
      ? {
          ...(document.crew !== undefined && { crew: document.crew }),
          passengers: document.passengers ?? 0,
          marines: document.marines ?? 0,
          cargoCapacity: parseCargoCapacityFromTransporters(
            document.transporters,
            unit.cargoCapacity,
          ),
          ...(designType !== undefined && { designType }),
          ...(escapePods !== undefined && { escapePods }),
          ...(lifeBoats !== undefined && { lifeBoats }),
        }
      : { hasBombBay: unit.hasBombBay, bombCapacity: unit.bombCapacity }),
    equipment: projectAerospaceEquipment(document, isSmallCraft),
  };
}
