import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  ISupportVehicle,
  IVehicle,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';

import { isClanBlkEngine } from '@/services/conversion/blkEngineIdentity';
import { parseBlkLineList } from '@/services/conversion/BlkParserService.helpers';
import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
import {
  barRatingFromArmorCode,
  distinctBarMaterial,
  isSupportBarRating,
} from '@/types/construction/SupportArmorCodes';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import { isClanTechLevel } from '@/types/formats/ArmorTechSide';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  resolveInstalledVehicleArmor,
  type InstalledVehicleArmorFailure,
} from '@/utils/construction/vehicle/installedVehicleArmor';
import { resolveVehicleTechSide } from '@/utils/construction/vehicle/introYear';
import { projectNativeVehiclePatchwork } from '@/utils/construction/vehicle/vehiclePatchworkProjection';
import { entryAt } from '@/utils/indexed';

import {
  BlkProjectionError,
  CONTRACT_MAX_ENGINE_RATING,
  findRawTag,
  firstTagValue,
  parseStrictInt,
  parseStrictNonNegativeNumber,
  resolveContractArmorType,
  resolveContractEngineName,
} from './importBLKDefinition.helpers';
import { isSideDependentArmorTag } from './unitLoaderService/componentMappers';

const VEHICLE_CONTRACT_LOCATION_BY_VALUE: Readonly<Record<string, string>> =
  Object.fromEntries(
    Object.entries({
      ...VehicleLocation,
      ...SuperHeavyVehicleLocation,
      ...VTOLLocation,
    }).map(([key, value]) => [value, key]),
  );

const GROUND_MOTION_BY_LOWER: Readonly<Record<string, GroundMotionType>> = {
  ...Object.fromEntries(
    Object.values(GroundMotionType).map((mode) => [mode.toLowerCase(), mode]),
  ),
  glider: GroundMotionType.WIGE,
};

const VEHICLE_ENGINE_SIDE_LOADERS = new Set([
  'Tank',
  'Naval',
  'Surface',
  'Hydrofoil',
  'VTOL',
  'SupportTank',
  'LargeSupportTank',
  'SupportVTOL',
]);

function vehicleContractLocation(location: string): string {
  const tag = VEHICLE_CONTRACT_LOCATION_BY_VALUE[location];
  if (!tag)
    throw new BlkProjectionError(`Unsupported vehicle location: ${location}`);
  return tag;
}

function projectVehiclePatchworkArmor(
  unit: IVehicle | IVTOL | ISupportVehicle,
  locations: readonly string[],
) {
  try {
    const { armorTypeByLocation, barRatingByLocation } =
      projectNativeVehiclePatchwork(unit, locations);
    const toContract = (values: Readonly<Record<string, number>>) =>
      Object.fromEntries(
        Object.entries(values).map(([location, value]) => [
          vehicleContractLocation(location),
          value,
        ]),
      );
    return {
      typeByLocation: toContract(armorTypeByLocation),
      ...(barRatingByLocation
        ? { barRatingByLocation: toContract(barRatingByLocation) }
        : {}),
    };
  } catch (error) {
    throw new BlkProjectionError(
      error instanceof Error ? error.message : String(error),
    );
  }
}

function projectSupportBarRating(
  unit: ISupportVehicle,
  isPatchwork: boolean,
): number | undefined {
  // SupportTank.java:61-81, SupportVTOL.java:58-78, LargeSupportTank.java:59,
  // BLKFile.java:484-532 (MegaMek 48fcb2f64a1b): 0 means no uniform rating
  // (or patchwork, where per-location barRatingByLocation carries ratings).
  if (unit.barRating === 0) return undefined;
  if (!isSupportBarRating(unit.barRating)) {
    throw new BlkProjectionError(
      `Invalid support vehicle BAR rating: ${String(unit.barRating)}`,
    );
  }
  return isPatchwork ? undefined : unit.barRating;
}

function formatInstalledArmorProjectionError(
  failure: InstalledVehicleArmorFailure,
): string {
  switch (failure.kind) {
    case 'missing-map':
      return 'Missing vehicle armorByLocation';
    case 'no-locations':
      return 'No armored vehicle locations installed';
    case 'missing-points':
      return `Missing armor points at ${failure.location}`;
    case 'invalid-points':
      return `Invalid armor points at ${failure.location}: ${String(failure.points)}`;
    case 'conflicting-location':
    case 'invalid-locations':
      return failure.reason.charAt(0).toUpperCase() + failure.reason.slice(1);
  }
}

function projectInstalledVehicleArmor(
  unit: IVehicle | IVTOL | ISupportVehicle,
): {
  readonly installedLocations: readonly string[];
  readonly byLocation: Record<string, number>;
} {
  const resolved = resolveInstalledVehicleArmor(unit);
  if (!resolved.ok) {
    throw new BlkProjectionError(formatInstalledArmorProjectionError(resolved));
  }
  const byLocation: Record<string, number> = {};
  for (const loc of resolved.installedLocations) {
    byLocation[vehicleContractLocation(loc)] = entryAt(
      resolved.armorByLocation,
      loc,
    );
  }
  return { installedLocations: resolved.installedLocations, byLocation };
}

function projectVehicleArmor(
  unit: IVehicle | IVTOL | ISupportVehicle,
): Record<string, unknown> {
  if (unit.armorSourceError) {
    throw new BlkProjectionError(unit.armorSourceError);
  }
  if ('patchworkArmorError' in unit && unit.patchworkArmorError) {
    throw new BlkProjectionError(unit.patchworkArmorError);
  }
  const armorType = resolveContractArmorType(unit.armorType);
  const isPatchwork = unit.armorType === JAVA_PATCHWORK_ARMOR_CODE;
  const barRating =
    unit.unitType === UnitType.SUPPORT_VEHICLE
      ? projectSupportBarRating(unit, isPatchwork)
      : undefined;
  const { installedLocations, byLocation } = projectInstalledVehicleArmor(unit);
  const patchwork = isPatchwork
    ? projectVehiclePatchworkArmor(unit, installedLocations)
    : {};

  return {
    type: armorType,
    ...(barRating !== undefined ? { barRating } : {}),
    ...(unit.unitType === UnitType.SUPPORT_VEHICLE
      ? distinctBarMaterial(barRatingFromArmorCode(unit.armorType), barRating)
      : {}),
    byLocation,
    ...patchwork,
  };
}

/** Normalized UnitContract fields for combat vehicles, VTOLs, and support vehicles. */
export function projectVehicleBlkDefinition(
  document: IBlkDocument,
  unit: IVehicle | IVTOL | ISupportVehicle,
): Record<string, unknown> {
  const isSupportVehicle = unit.unitType === UnitType.SUPPORT_VEHICLE;
  const rawMotion = document.motionType?.trim();
  const mappedMotion = rawMotion
    ? GROUND_MOTION_BY_LOWER[rawMotion.toLowerCase()]
    : undefined;
  // Preserve unrecognized motion strings (e.g. Airship) instead of substituting a default.
  const motionType =
    mappedMotion ??
    (rawMotion
      ? rawMotion
      : unit.unitType === UnitType.VTOL
        ? GroundMotionType.VTOL
        : unit.motionType);

  const engineType = resolveContractEngineName(unit.engineType);
  const rawClanEngine = findRawTag(document.rawTags, 'clan_engine');
  const loaderKey = VEHICLE_ENGINE_SIDE_LOADERS.has(document.unitType)
    ? document.unitType
    : 'Tank';
  const clanEngine = isClanBlkEngine(loaderKey, document.type, rawClanEngine);
  const hasClanEngine =
    rawClanEngine !== undefined ||
    ('clanEngine' in unit && unit.clanEngine !== undefined);

  const armor = projectVehicleArmor(unit);
  // ArmorType.java:96-101 and BLKFile.java:501-525. Preserve a stated
  // armor side when the chassis or a mixed header cannot convey it.
  const chassis = resolveVehicleTechSide(unit);
  const clanArmor =
    unit.armorTechLevel === undefined
      ? chassis.clan
      : isClanTechLevel(unit.armorTechLevel);
  const needsArmorSide =
    (chassis.mixed || clanArmor !== chassis.clan) &&
    isSideDependentArmorTag(String(armor.type));

  const equipment: Record<string, unknown>[] = unit.equipment.map((mount) => ({
    id: mount.equipmentId,
    name: mount.name,
    location: vehicleContractLocation(mount.location),
    ...(mount.isRearMounted ? { isRearMounted: true } : {}),
    ...(mount.isOmniPodMounted ? { isOmniPodMounted: true } : {}),
  }));
  const rawSponson = findRawTag(document.rawTags, 'Sponson Turret Equipment');
  if (rawSponson !== undefined) {
    for (const item of parseBlkLineList(rawSponson) ?? []) {
      equipment.push({ id: item, name: item, location: 'SPONSON' });
    }
  }

  // Explicit support tech ratings only (never copy SupportVehicleUnitHandler's || 5 fallback).
  const supportRatings: Record<string, unknown> = {};
  if (isSupportVehicle) {
    const rawStruct =
      findRawTag(document.rawTags, 'structural_tech_rating') ??
      findRawTag(document.rawTags, 'structuraltechrating');
    const rawEngine = findRawTag(document.rawTags, 'engine_tech_rating');
    const rawArmor =
      findRawTag(document.rawTags, 'armor_tech_rating') ??
      findRawTag(document.rawTags, 'armortechrating');
    if (rawStruct !== undefined)
      supportRatings.structuralTechRating = parseStrictInt(
        rawStruct,
        'structural_tech_rating',
        0,
        5,
      );
    if (rawEngine !== undefined)
      supportRatings.engineTechRating = parseStrictInt(
        rawEngine,
        'engine_tech_rating',
        0,
        5,
      );
    if (rawArmor !== undefined)
      supportRatings.armorTechRating = parseStrictInt(
        rawArmor,
        'armor_tech_rating',
        0,
        5,
      );
  }

  // BLKSupportTankFile.java:96-98,174-188; BLKSupportVTOLFile.java:96-98,170-195;
  // BLKLargeSupportTankFile.java:96-98,176-194 (MegaMek 48fcb2f64a1b).
  // BLKTankFile and BLKVTOLFile do not load <fuel>.
  const rawFuel = isSupportVehicle
    ? findRawTag(document.rawTags, 'fuel')
    : undefined;
  const rawSupportTurret = isSupportVehicle
    ? findRawTag(document.rawTags, 'baseChassisTurretWeight')
    : undefined;
  const rawSupportTurret2 =
    isSupportVehicle && motionType !== GroundMotionType.VTOL
      ? findRawTag(document.rawTags, 'baseChassisTurret2Weight')
      : undefined;
  const rawSupportSponsonPintle = isSupportVehicle
    ? findRawTag(document.rawTags, 'baseChassisSponsonPintleWeight')
    : undefined;
  const baseChassisTurretWeight =
    rawSupportTurret !== undefined
      ? parseStrictNonNegativeNumber(
          rawSupportTurret,
          'baseChassisTurretWeight',
        )
      : 'baseChassisTurretWeight' in unit
        ? unit.baseChassisTurretWeight
        : undefined;
  const baseChassisTurret2Weight =
    rawSupportTurret2 !== undefined
      ? parseStrictNonNegativeNumber(
          rawSupportTurret2,
          'baseChassisTurret2Weight',
        )
      : 'baseChassisSecondaryTurretWeight' in unit
        ? unit.baseChassisSecondaryTurretWeight
        : undefined;
  const baseChassisSponsonPintleWeight =
    rawSupportSponsonPintle !== undefined
      ? parseStrictNonNegativeNumber(
          rawSupportSponsonPintle,
          'baseChassisSponsonPintleWeight',
        )
      : 'baseChassisSponsonPintleWeight' in unit
        ? unit.baseChassisSponsonPintleWeight
        : undefined;
  // BLKSupportTankFile.java:186-188; BLKSupportVTOLFile.java:193-195;
  // BLKLargeSupportTankFile.java:192-194 (MegaMek 48fcb2f64a1b);
  // BLKTankFile and BLKVTOLFile do not load <baseChassisFireConWeight>.
  const rawFireCon = isSupportVehicle
    ? findRawTag(document.rawTags, 'baseChassisFireConWeight')
    : undefined;
  const rawFuelType = firstTagValue(findRawTag(document.rawTags, 'fuelType'));
  const isOmni =
    ('isOmni' in unit && unit.isOmni === true) ||
    findRawTag(document.rawTags, 'omni') !== undefined;
  const isTrailer =
    ('isTrailer' in unit && unit.isTrailer === true) ||
    findRawTag(document.rawTags, 'trailer') !== undefined;
  // BLKTankFile.java:268-270, BLKLargeSupportTankFile.java:188-190,
  // BLKSupportVTOLFile.java:189-191 (MegaMek 48fcb2f64a1b); BLKVTOLFile and
  // BLKSupportTankFile never read hasNoControlSystems.
  const hasNoControlSystems =
    document.unitType !== 'VTOL' &&
    document.unitType !== 'SupportTank' &&
    (('hasNoControlSystems' in unit && unit.hasNoControlSystems === true) ||
      findRawTag(document.rawTags, 'hasNoControlSystems') !== undefined);

  return {
    motionType,
    movement: unit.movement,
    engine: {
      type: engineType,
      ...(Number.isFinite(unit.engineRating) &&
      unit.engineRating >= 0 &&
      unit.engineRating <= CONTRACT_MAX_ENGINE_RATING
        ? { rating: unit.engineRating }
        : {}),
    },
    ...(hasClanEngine ? { clanEngine } : {}),
    ...(isOmni ? { isOmni: true } : {}),
    ...(isTrailer ? { isTrailer: true } : {}),
    // Read by the unit handler (vehicleFeatureTags.ts); support vehicles have none.
    ...('extraCrewSeats' in unit && unit.extraCrewSeats
      ? { extraCrewSeats: unit.extraCrewSeats }
      : {}),
    ...(hasNoControlSystems ? { hasNoControlSystems: true } : {}),
    ...(baseChassisTurretWeight !== undefined
      ? { baseChassisTurretWeight }
      : {}),
    ...(baseChassisTurret2Weight !== undefined
      ? { baseChassisTurret2Weight }
      : {}),
    ...(baseChassisSponsonPintleWeight !== undefined
      ? { baseChassisSponsonPintleWeight }
      : {}),
    ...(rawFireCon === undefined
      ? {}
      : {
          baseChassisFireConWeight: parseStrictNonNegativeNumber(
            rawFireCon,
            'baseChassisFireConWeight',
          ),
        }),
    ...supportRatings,
    ...(needsArmorSide
      ? { componentTechBases: { armor: clanArmor ? 'CLAN' : 'INNER_SPHERE' } }
      : {}),
    ...(rawFuel === undefined
      ? {}
      : { fuel: parseStrictNonNegativeNumber(rawFuel, 'fuel') }),
    ...(rawFuelType === undefined ? {} : { fuelType: rawFuelType }),
    ...(document.internalType === undefined
      ? {}
      : { internalType: document.internalType }),
    ...(document.transporters?.length
      ? { transporters: [...document.transporters] }
      : {}),
    armor,
    equipment,
  };
}
