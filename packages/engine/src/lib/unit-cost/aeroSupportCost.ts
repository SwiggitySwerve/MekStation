import type { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

/**
 * Fixed-wing support vehicles, after MegaMek 48fcb2f64
 * common/cost/FixedWingSupportCostCalculator.java ("FWSC").
 */
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import {
  computeSupportVehicleEngineWeight,
  FIXED_WING_SUPPORT_MOTION,
  isSmallSupportVehicle,
} from '@/utils/construction/vehicle/engine';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
  requiresPowerAmplifiers,
} from '@/utils/construction/vehicle/powerAmplifier';
import { getCatalogHeatNeutralWeaponHeat } from '@/utils/construction/vehicle/supportPayload';

import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  aeroEquipmentCost,
  aeroMounts,
  type IAeroEquipmentUnit,
} from './aeroEquipmentCost';
import { tonsOf, wholeCents, type IUnitMount } from './mounts';
import {
  barArmorCost,
  fittedChassisMods,
  supportEngineFactor,
} from './supportVehicleCost';
import { supportStructureTons } from './supportVehicleStructure';

/** The parts of a canonical support aircraft file that make its price. */
export interface IAeroSupportUnit extends IAeroEquipmentUnit {
  readonly tonnage: number;
  readonly isOmni?: boolean;
  readonly structuralTechRating?: number;
  readonly engineTechRating?: number;
  readonly movement?: { readonly safeThrust?: number };
  readonly engine?: { readonly type?: string };
  readonly armor?: {
    readonly type: string;
    readonly barRating?: number;
    readonly byArc?: Readonly<Record<string, number>>;
  };
}

/** 2500 a ton of structure, times the chassis changes. */
function chassisCost(
  unit: IAeroSupportUnit,
  mounts: readonly IUnitMount[],
): number {
  const tons = supportStructureTons(
    unit.tonnage,
    // The construction rule takes fixed wing; this function's type does not say so.
    FIXED_WING_SUPPORT_MOTION as GroundMotionType,
    unit.structuralTechRating,
    mounts,
  );
  // FWSC:58-78 multiplies by the same factors as a ground support vehicle.
  return fittedChassisMods(mounts).reduce(
    (cost, { price }) => cost * price,
    2_500 * tons,
  );
}

/** 5000 a ton of engine times the engine's factor (FWSC:82-87). */
function supportEngineCost(
  unit: IAeroSupportUnit,
  unpriced: Set<string>,
): number {
  const source = unit.engine?.type;
  const thrust = unit.movement?.safeThrust;
  const tons =
    source === undefined || thrust === undefined
      ? Number.NaN
      : computeSupportVehicleEngineWeight(
          0,
          mapEngineType(source, mapTechBase(unit.techBase)),
          {
            tonnage: unit.tonnage,
            motionType: FIXED_WING_SUPPORT_MOTION,
            cruiseMP: thrust,
            engineTechRating: unit.engineTechRating,
          },
        );
  const factor = supportEngineFactor(source ?? '', unit.techBase);
  if (!Number.isFinite(tons) || factor === undefined) {
    unpriced.add(`engine ${source ?? 'unknown'}`);
    return 0;
  }
  return 5_000 * tons * factor;
}

/** BAR armor is priced by the point (FWSC:99-104); other armor is named. */
function supportArmorCost(
  { armor }: IAeroSupportUnit,
  unpriced: Set<string>,
): number {
  if (armor?.type === 'BAR')
    return barArmorCost(armor.barRating, armor.byArc, unpriced);
  unpriced.add(`armor ${armor?.type ?? 'unknown'}`);
  return 0;
}

/**
 * Power amplifiers, and heat sinks for lasers and PPCs: a support vehicle's
 * engine gives none free (FWSC:120-137, Engine.java:480-484).
 */
function energyWeaponCost(
  unit: IAeroSupportUnit,
  mounts: readonly IUnitMount[],
  unpriced: Set<string>,
): number {
  const energy = mounts.filter(
    ({ entry, weapon }) =>
      weapon &&
      entry?.category === 'Energy' &&
      isPowerAmplifierEnergyWeapon({
        ...entry,
        category: EquipmentCategory.ENERGY_WEAPON,
      }),
  );
  const heat = energy.reduce(
    (sum, { entry }) =>
      sum + ((entry && getCatalogHeatNeutralWeaponHeat(entry)) ?? 0),
    0,
  );
  const engine = mapEngineType(
    unit.engine?.type ?? '',
    mapTechBase(unit.techBase),
  );
  const amplified =
    requiresPowerAmplifiers(engine) && !isSmallSupportVehicle(unit.tonnage)
      ? computePowerAmplifierWeight(tonsOf(energy, unpriced))
      : 0;
  return 20_000 * amplified + 2_000 * heat;
}

/** Price a fixed-wing support vehicle. */
export function calculateAeroSupportCost(
  unit: IAeroSupportUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const { mounts } = aeroMounts(unit);
  // FWSC:112-118: the tech rating raises chassis, engine and armor together.
  const structure =
    (chassisCost(unit, mounts) +
      supportEngineCost(unit, unpriced) +
      supportArmorCost(unit, unpriced)) *
    (0.5 + (unit.structuralTechRating ?? 3) * 0.25);
  const cost =
    structure +
    energyWeaponCost(unit, mounts, unpriced) +
    aeroEquipmentCost(unit, false, priceOf, unpriced);
  // FWSC:148-158, FixedWingSupport.java:358-363.
  const multiplier = (unit.isOmni ? 1.25 : 1) * (1 + unit.tonnage / 50);
  return {
    total: wholeCents(cost * multiplier),
    unpriced: Array.from(unpriced),
  };
}
