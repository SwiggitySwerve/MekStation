import type { IBlkDocument } from '@/types/formats/BlkFormat';
import type {
  IVehicle,
  IVehicleIntroductionSourceContext,
  IVehicleTurretSourceContext,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';
import type { VehicleWeightBreakdown } from '@/utils/construction/vehicle/weightComposition';

import {
  readBlkArmorTechLevel,
  readSupportArmorTechLevel,
} from '@/services/conversion/blkConstructionFields';
import { isClanBlkEngine } from '@/services/conversion/blkEngineIdentity';
import { isClanSourceChassis } from '@/services/conversion/ValueMappings';
import { JAVA_PATCHWORK_ARMOR_CODE } from '@/types/construction/ArmorType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { assessUnitWeight } from '@/utils/validation/unitWeight';

import { measureCombatVehicleWeight } from './combatVehicleWeightMeasure';

export {
  type CombatVehicleWeightFailureKind,
  type CombatVehicleWeightInput,
  type CombatVehicleWeightMeasurement,
  measureCombatVehicleWeight,
  resolveNativeVehicleMounts,
} from './combatVehicleWeightMeasure';

type NativeTankWeightUnit = Pick<
  IVehicle,
  | 'engineType'
  | 'clanEngine'
  | 'engineRating'
  | 'motionType'
  | 'armorType'
  | 'armorTechLevel'
  | 'armorLayoutError'
  | 'totalArmorPoints'
  | 'internalStructureType'
  | 'equipment'
  | 'turret'
  | 'secondaryTurret'
  | keyof IVehicleTurretSourceContext
>;

type NativeCombatVehicleWeightUnit = NativeTankWeightUnit & {
  readonly unitType: UnitType.VEHICLE | UnitType.VTOL;
  readonly hasNoControlSystems: boolean;
};

type NativeVTOLWeightUnit = Pick<
  IVTOL,
  | 'unitType'
  | 'engineType'
  | 'engineRating'
  | 'motionType'
  | 'armorType'
  | 'armorLayoutError'
  | 'totalArmorPoints'
  | 'internalStructureType'
  | 'equipment'
  | 'chinTurret'
  | keyof IVehicleTurretSourceContext
>;

/**
 * MegaMek 48fcb2f64 BLKTankFile.java:143-151, BLKVTOLFile.java:94-102,
 * BLKSupportTankFile.java:99-107, BLKSupportVTOLFile.java:99-107 and
 * BLKLargeSupportTankFile.java:99-110. Only combat loaders read clan_engine.
 */
export function nativeVehicleTechnology(
  source: IBlkDocument,
  loader: 'Tank' | 'VTOL' | 'SupportTank' | 'SupportVTOL' | 'LargeSupportTank',
): IVehicleIntroductionSourceContext & {
  readonly clanEngine: boolean;
  readonly armorSourceError?: string;
} {
  const combat = loader === 'Tank' || loader === 'VTOL';
  const flag = combat ? source.rawTags?.clan_engine : undefined;
  const level = combat
    ? readBlkArmorTechLevel(source.rawTags, source.armorTech)
    : readSupportArmorTechLevel(source.rawTags);
  // BLKFile.java:484-525 reads patchwork technology per location.
  const uniform = combat || source.armorType !== JAVA_PATCHWORK_ARMOR_CODE;
  const armorTechLevel = uniform ? level.value : undefined;
  return {
    clanEngine: isClanBlkEngine(loader, source.type, flag),
    ...(source.originalBuildYear !== undefined
      ? { originalBuildYear: source.originalBuildYear }
      : {}),
    ...(armorTechLevel !== undefined ? { armorTechLevel } : {}),
    ...(!combat && uniform && level.present && level.value === undefined
      ? {
          armorSourceError:
            'Invalid support vehicle <armor_tech_level> block: expected an integer',
        }
      : {}),
  };
}

/** Native-input transport into the shared construction owner. */
export function computeNativeTankWeight(
  source: IBlkDocument,
  unit: NativeTankWeightUnit,
): VehicleWeightBreakdown | undefined {
  return computeNativeCombatVehicleWeight(source, {
    ...unit,
    unitType: UnitType.VEHICLE,
    // BLKTankFile.java:268-269 uses tag presence, regardless of its payload.
    hasNoControlSystems: Object.keys(source.rawTags).some(
      (key) => key.toLowerCase() === 'hasnocontrolsystems',
    ),
  });
}

/**
 * Native VTOL fields use the same construction owners as Tank.
 * TestTank.java:229-239 (48fcb2f64): rotor mass is the existing lifting term.
 * @spec openspec/changes/establish-all-unit-data-parity/specs/vehicle-unit-system/spec.md
 */
export function computeNativeVTOLWeight(
  source: IBlkDocument,
  unit: NativeVTOLWeightUnit,
): VehicleWeightBreakdown | undefined {
  return computeNativeCombatVehicleWeight(source, {
    ...unit,
    unitType: UnitType.VTOL,
    internalStructureType: unit.internalStructureType ?? 0,
    ...nativeVehicleTechnology(source, 'VTOL'),
    turret: unit.chinTurret,
    // BLKVTOLFile.java:132-133,164-172 installs at most one chin turret.
    secondaryTurret: undefined,
    // Unlike BLKTankFile, BLKVTOLFile never reads hasNoControlSystems.
    hasNoControlSystems: false,
  });
}

function computeNativeCombatVehicleWeight(
  source: IBlkDocument,
  unit: NativeCombatVehicleWeightUnit,
): VehicleWeightBreakdown | undefined {
  const clan = isClanSourceChassis(source.type);
  const techBase = clan ? TechBase.CLAN : TechBase.INNER_SPHERE;
  const techBaseMode = clan ? TechBaseMode.CLAN : TechBaseMode.INNER_SPHERE;
  const result = measureCombatVehicleWeight({
    unitType: unit.unitType,
    tonnage: source.tonnage,
    year: source.year,
    techBase,
    techBaseMode,
    clanChassis: clan,
    motionType: unit.motionType,
    cruiseMP: source.cruiseMP,
    engineType: unit.engineType,
    clanEngine: unit.clanEngine ?? clan,
    engineRating: unit.engineRating,
    internalStructureType: unit.internalStructureType,
    armorType: unit.armorType,
    armorTechLevel: unit.armorTechLevel,
    armorLayoutError: unit.armorLayoutError,
    totalArmorPoints: unit.totalArmorPoints,
    turret: unit.turret,
    secondaryTurret: unit.secondaryTurret,
    isOmni: unit.isOmni,
    baseChassisTurretWeight: unit.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: unit.baseChassisSecondaryTurretWeight,
    baseChassisSponsonPintleWeight: unit.baseChassisSponsonPintleWeight,
    equipment: unit.equipment,
    transporters: source.transporters ?? [],
    hasNoControlSystems: unit.hasNoControlSystems,
  });
  return result.ok ? result.breakdown : undefined;
}

/** Populate common validation fields only from a complete construction result. */
export function withNativeTankWeight<
  T extends NativeTankWeightUnit & { readonly errors: readonly string[] },
>(
  source: IBlkDocument,
  fields: T,
): T & Partial<Pick<IVehicle, 'totalWeight' | 'remainingTonnage'>> {
  const weights = fields.errors.length
    ? undefined
    : computeNativeTankWeight(source, fields);
  return withNativeVehicleWeight(source, fields, weights);
}

/** Publish only complete source-derived VTOL mass, without changing legacy APIs. */
export function withNativeVTOLWeight<
  T extends NativeVTOLWeightUnit & { readonly errors: readonly string[] },
>(
  source: IBlkDocument,
  fields: T,
): T & Partial<Pick<IVTOL, 'totalWeight' | 'remainingTonnage'>> {
  const weights = fields.errors.length
    ? undefined
    : computeNativeVTOLWeight(source, fields);
  return withNativeVehicleWeight(source, fields, weights);
}

function withNativeVehicleWeight<
  T extends { readonly errors: readonly string[] },
>(
  source: IBlkDocument,
  fields: T,
  weights: VehicleWeightBreakdown | undefined,
): T & Partial<Pick<IVehicle, 'totalWeight' | 'remainingTonnage'>> {
  if (!weights?.isComplete || weights.exact === null) return fields;
  // TestEntity.java:1083 (48fcb2f64a1b) and UnitVerifierOptions.xml:135-137
  // (mm-data 50f7efef) enforce strict 0 t <tank> limits; MekStation local
  // policy publishes decision/remaining tonnage in integer hundredths.
  const assessment = assessUnitWeight(weights.exact, source.tonnage);
  if (
    !Number.isFinite(assessment.allocated) ||
    !Number.isFinite(assessment.remaining)
  )
    return fields;
  return {
    ...fields,
    totalWeight: assessment.allocated,
    remainingTonnage: assessment.remaining,
  };
}

/**
 * The number-only legacy handler API cannot represent construction completeness.
 * @spec openspec/changes/reject-incomplete-combat-vehicle-handler-weight/specs/vehicle-unit-system/spec.md
 */
export function rejectIncompleteCombatVehicleWeight(): never {
  throw new Error(
    'Combat vehicle handler weight is incomplete: resolved equipment masses and complete construction terms are unavailable',
  );
}
