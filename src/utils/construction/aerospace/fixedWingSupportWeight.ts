/**
 * Pure additive TestSupportVehicle construction mass for FixedWingSupport BLKs.
 *
 * Delegates structure, engine, BAR armor, payload, transport, and rounding to
 * the single support-vehicle owners (`vehicle/supportWeight.ts`, `engine.ts`,
 * `supportPayload.ts`, `supportTransport.ts`, `supportRounding.ts`) and adds
 * the FixedWingSupport fuel-point formula (`FixedWingSupport.java:157-200`).
 *
 * Authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { blkEngineName } from '@/services/conversion/blkEngineIdentity';

import type { SupportRegistryMass } from '../vehicle/supportPayload';

import {
  FIXED_WING_SUPPORT_MOTION,
  getSupportVehicleSizeIndex,
} from '../vehicle/engine';
import { roundSupportComponentWeight } from '../vehicle/supportRounding';
import {
  computeSupportVehicleWeight,
  isSupportPropChassisMod,
} from '../vehicle/supportWeight';
import { parseFixedWingSupportBlk } from './fixedWingSupportBlk';

/** FixedWingSupport.java:160-164 (48fcb2f64a1b): kg per fuel point by size x tech A-F. */
const KG_PER_FUEL_POINT: readonly (readonly number[])[] = [
  [50, 30, 23, 15, 13, 10], // small (< 5 t)
  [63, 38, 25, 20, 18, 15], // medium (<= 100 t)
  [83, 50, 35, 28, 23, 20], // large (> 100 t)
];

export interface FixedWingSupportFuelInput {
  readonly tonnage: number;
  readonly fuelPoints: number;
  /** Engine tech rating index A = 0 .. F = 5. */
  readonly engineTechRating: number;
  /** Serialized BLK engine_type code (BLKFile.java:80-93). */
  readonly engineCode: number;
  readonly hasPropChassisMod: boolean;
}

/**
 * The 13 native TestSupportVehicle additive weight terms
 * (ConstructionReference.java:99-106; TestSupportVehicle.java:773-774 at 48fcb2f64a1b).
 */
export interface FixedWingSupportWeightTerms {
  readonly getWeightEngine: number;
  readonly getWeightStructure: number;
  readonly getWeightControls: number;
  readonly getWeightHeatSinks: number;
  readonly getWeightArmor: number;
  readonly getWeightMisc: number;
  readonly getWeightMiscEquip: number;
  readonly getWeightWeapon: number;
  readonly getWeightAmmo: number;
  readonly getWeightPowerAmp: number;
  readonly getWeightCarryingSpace: number;
  readonly getArmoredComponentWeight: number;
  readonly getFuelTonnage: number;
}

export interface FixedWingSupportWeightAvailable {
  readonly available: true;
  readonly terms: FixedWingSupportWeightTerms;
  /** TestSupportVehicle.calculateWeightExact() in tons. */
  readonly exact: number;
  /** TestSupportVehicle.calculateWeight() in tons (ceilSupportWeight). */
  readonly rounded: number;
}

export interface FixedWingSupportWeightUnavailable {
  readonly available: false;
  readonly reason: string;
  readonly unresolved?: readonly string[];
  /** Independent terms already resolved when only payload/transport failed. */
  readonly terms?: Partial<FixedWingSupportWeightTerms>;
}

export type FixedWingSupportWeightResult =
  | FixedWingSupportWeightAvailable
  | FixedWingSupportWeightUnavailable;

/**
 * FixedWingSupport fuel tonnage (`FixedWingSupport.java:157-200`,
 * `RoundWeight.java:62-68` at MegaMek 48fcb2f64a1b).
 *
 * Returns `undefined` when required inputs are invalid or out of range.
 */
export function computeFixedWingSupportFuelTonnage(
  input: FixedWingSupportFuelInput,
): number | undefined {
  const {
    tonnage,
    fuelPoints,
    engineTechRating,
    engineCode,
    hasPropChassisMod,
  } = input;
  if (
    !Number.isFinite(tonnage) ||
    tonnage <= 0 ||
    !Number.isFinite(fuelPoints) ||
    fuelPoints < 0 ||
    !Number.isInteger(engineTechRating) ||
    engineTechRating < 0 ||
    engineTechRating > 5
  ) {
    return undefined;
  }

  let engineName: string;
  try {
    engineName = blkEngineName(engineCode);
  } catch {
    return undefined;
  }

  // FixedWingSupport.java:193-197: prop-driven Fusion, Fission, and Solar engines require no fuel.
  if (
    hasPropChassisMod &&
    (engineName === 'FUSION' ||
      engineName === 'FISSION' ||
      engineName === 'SOLAR')
  ) {
    return 0;
  }

  const sizeIndex = getSupportVehicleSizeIndex(
    tonnage,
    FIXED_WING_SUPPORT_MOTION,
  );
  let kg = KG_PER_FUEL_POINT[sizeIndex][engineTechRating];
  if (hasPropChassisMod) kg = Math.ceil(kg * 0.75);
  return roundSupportComponentWeight((fuelPoints * kg) / 1000, tonnage);
}

/**
 * Pure typed additive TestSupportVehicle mass for a FixedWingSupport BLK document.
 *
 * Returns the 13 native additive terms plus `exact` and `rounded` totals, or an
 * explicit `{ available: false, reason, unresolved?, terms? }` diagnostic when
 * required source facts are missing, invalid, or unsupported.
 */
export function computeFixedWingSupportWeight(
  document: IBlkDocument,
  registryMassOf?: SupportRegistryMass,
): FixedWingSupportWeightResult {
  const parsed = parseFixedWingSupportBlk(document);
  if (!parsed.ok) return { available: false, reason: parsed.reason };
  const fws = parsed.data;

  const fuelTonnage = computeFixedWingSupportFuelTonnage({
    tonnage: fws.tonnage,
    fuelPoints: fws.fuelPoints,
    engineTechRating: fws.engineTechRating,
    engineCode: fws.engineCode,
    hasPropChassisMod: fws.equipment.some((m) =>
      isSupportPropChassisMod(m.equipmentId),
    ),
  });
  if (fuelTonnage === undefined) {
    return {
      available: false,
      reason: 'Could not compute FixedWingSupport fuel tonnage',
    };
  }

  let weights: ReturnType<typeof computeSupportVehicleWeight>;
  try {
    weights = computeSupportVehicleWeight(
      {
        tonnage: fws.tonnage,
        motionType: FIXED_WING_SUPPORT_MOTION,
        structuralTechRating: fws.structuralTechRating,
        engineRating: 0,
        engineType: fws.engineCode,
        engineTechRating: fws.engineTechRating,
        movement: { cruiseMP: fws.safeThrust },
        armorType: fws.armorType,
        totalArmorPoints: fws.totalArmorPoints,
        barRating: fws.barRating,
        armorTechRating: fws.armorTechRating,
        fuelTonnage,
        equipment: fws.equipment,
        transporters: fws.transporters,
        techBase: fws.techBase,
        baseChassisFireConWeight: fws.baseChassisFireConWeight,
        baseChassisSponsonPintleWeight: undefined,
        metadata: { year: fws.year },
      },
      registryMassOf,
    );
  } catch (error) {
    return {
      available: false,
      reason:
        error instanceof Error
          ? error.message
          : `Failed to compute FixedWingSupport weight: ${String(error)}`,
    };
  }

  if (weights.unresolved.length > 0) {
    return {
      available: false,
      reason: `Unresolved FixedWingSupport construction items: ${weights.unresolved.join(', ')}`,
      unresolved: weights.unresolved,
      terms: {
        getWeightEngine: weights.engine,
        getWeightStructure: weights.structure,
        getWeightArmor: weights.armor,
        getFuelTonnage: weights.fuel,
        getArmoredComponentWeight: weights.armoredComponents,
      },
    };
  }

  return {
    available: true,
    terms: {
      getWeightEngine: weights.engine,
      getWeightStructure: weights.structure,
      getWeightControls: weights.controls,
      getWeightHeatSinks: weights.heatSinks,
      getWeightArmor: weights.armor,
      getWeightMisc: weights.misc,
      getWeightMiscEquip: weights.miscEquipment,
      getWeightWeapon: weights.weapons,
      getWeightAmmo: weights.ammo,
      getWeightPowerAmp: weights.powerAmplifiers,
      getWeightCarryingSpace: weights.carryingSpace,
      getArmoredComponentWeight: weights.armoredComponents,
      getFuelTonnage: weights.fuel,
    },
    exact: weights.exact,
    rounded: weights.total,
  };
}
