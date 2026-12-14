/**
 * Pure additive TestSupportVehicle construction mass for FixedWingSupport BLKs.
 *
 * Delegates structure, engine, uniform/patchwork armor, payload, transport,
 * and rounding to the single support-vehicle owners (`vehicle/supportWeight.ts`,
 * `engine.ts`, `supportPayload.ts`, `supportTransport.ts`, `supportRounding.ts`)
 * and adds the FixedWingSupport fuel-point formula (`FixedWingSupport.java:157-200`).
 *
 * Authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587.
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import type { SupportRegistryMass } from '../vehicle/supportPayload';

import { FIXED_WING_SUPPORT_MOTION } from '../vehicle/engine';
import { computeSupportVehicleWeight } from '../vehicle/supportWeight';
import { parseFixedWingSupportBlk } from './fixedWingSupportBlk';
import {
  computeFixedWingSupportFuelTonnage,
  equipmentHasPropChassisMod,
} from './fixedWingSupportFuel';

export {
  computeFixedWingSupportFuelTonnage,
  type FixedWingSupportFuelInput,
} from './fixedWingSupportFuel';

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
  readonly charged: number;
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
    hasPropChassisMod: equipmentHasPropChassisMod(fws.equipment),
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
        ...(fws.armorTechLevel !== undefined
          ? { armorTechLevel: fws.armorTechLevel }
          : {}),
        totalArmorPoints: fws.totalArmorPoints,
        barRating: fws.barRating,
        armorTechRating: fws.armorTechRating,
        ...(fws.patchworkArmors !== undefined
          ? { patchworkArmors: fws.patchworkArmors }
          : {}),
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
    const terms: Partial<FixedWingSupportWeightTerms> = {
      ...(Number.isFinite(weights.engine)
        ? { getWeightEngine: weights.engine }
        : {}),
      ...(Number.isFinite(weights.structure)
        ? { getWeightStructure: weights.structure }
        : {}),
      ...(Number.isFinite(weights.armor)
        ? { getWeightArmor: weights.armor }
        : {}),
      ...(Number.isFinite(weights.fuel)
        ? { getFuelTonnage: weights.fuel }
        : {}),
      ...(Number.isFinite(weights.armoredComponents)
        ? { getArmoredComponentWeight: weights.armoredComponents }
        : {}),
    };
    return {
      available: false,
      reason: `Unresolved FixedWingSupport construction items: ${weights.unresolved.join(', ')}`,
      unresolved: weights.unresolved,
      ...(Object.keys(terms).length > 0 ? { terms } : {}),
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
    charged: weights.charged,
  };
}
