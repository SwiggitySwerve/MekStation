/**
 * The C-bill price of a ground or VTOL support vehicle, after MegaMek 48fcb2f64
 * common/cost/CombatVehicleCostCalculator.java ("CVC"): chassis, engine and
 * armor, raised by the structure tech rating, then weapon fittings, equipment
 * and bays, times the Omni and tonnage multipliers.
 */
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import {
  EngineType,
  VehicleOnlyEngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { computeSupportVehicleEngineWeight } from '@/utils/construction/vehicle/engine';
import { requiresPowerAmplifiers } from '@/utils/construction/vehicle/powerAmplifier';
import { isSmallSupportVehicle } from '@/utils/construction/vehicle/supportSize';

import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { armorCost } from './mechSystemCost';
import { mountsOf, wholeCents, type IUnitMount } from './mounts';
import { supportStructureTons } from './supportVehicleStructure';
import {
  vehicleEquipmentCost,
  vehicleMotion,
  weaponSupportCost,
  type IVehicleCostUnit,
} from './vehicleCost';
import { standardTons, type IVehicleItemContext } from './vehicleItems';

/** The parts of a canonical support vehicle file that its price is made from. */
export interface ISupportVehicleCostUnit extends IVehicleCostUnit {
  readonly movement?: { readonly cruiseMP?: number };
  readonly structuralTechRating?: number;
  readonly engineTechRating?: number;
  readonly armor?: IVehicleCostUnit['armor'] & { readonly barRating?: number };
}

/** Chassis price factors by the modification's mount (CVC:62-126). */
const CHASSIS_PRICE: readonly (readonly [mount: RegExp, factor: number])[] = [
  [/^amphibiouschassis/, 1.25],
  [/^armoredchassis/, 2],
  [/^bicyclechassis/, 0.75],
  [/^convertiblechassis/, 1.1],
  [/dunebuggychassis/, 1.25],
  [/^environmentalseal/, 1.75],
  [/^externalpowerpickup/, 1.1],
  [/^hydrofoilchassis/, 1.1],
  [/^monocyclechassis/, 1.3],
  [/offroad/, 1.2],
  [/^propchassis/, 0.75],
  [/^snowmobilechassis/, 1.3],
  [/^stolchassis/, 1.5],
  [/^submersiblechassis/, 3.5],
  [/tractor$/, 1.1],
  [/trailer$/, 0.75],
  [/^ultralightchassis/, 1.5],
  [/^vstolchassis/, 2],
];

/** C-bills a point of BAR armor, by rating (common/equipment/ArmorType.java:1843-2046). */
const BAR_POINT_COST: Readonly<Record<number, number>> = {
  2: 50,
  3: 100,
  4: 150,
  5: 200,
  6: 250,
  7: 300,
  8: 400,
  9: 500,
  10: 625,
};

/**
 * Engine price a ton, over 5000 (common/equipment/Engine.java:795-807), by the
 * engine's type, or by the file's own name where no type stands for it.
 */
const ENGINE_FACTOR: Readonly<Record<string, number>> = {
  [VehicleOnlyEngineType.STEAM]: 0.8,
  [EngineType.ICE]: 1,
  [VehicleOnlyEngineType.BATTERY]: 1.2,
  [EngineType.FUEL_CELL]: 1.4,
  SOLAR: 1.6,
  MAGLEV: 2.5,
  [EngineType.FISSION]: 3,
  [EngineType.STANDARD]: 2,
};

/** The engine a support vehicle's file names. */
function engineType(source: string, techBase: string): VehicleEngineType {
  const own = Object.values(VehicleOnlyEngineType).find(
    (one) => one.toUpperCase() === source,
  );
  return own ?? mapEngineType(source, mapTechBase(techBase));
}

/** Undefined for an engine a support vehicle has no price factor for. */
export const supportEngineFactor = (
  source: string,
  techBase: string,
): number | undefined =>
  ENGINE_FACTOR[source] ?? ENGINE_FACTOR[engineType(source, techBase)];

/** The chassis modifications mounted, with their price factors. */
export const fittedChassisMods = (
  mounts: readonly IUnitMount[],
): { readonly key: string; readonly price: number }[] =>
  // In CHASSIS_PRICE order, which is the order MegaMek multiplies in.
  CHASSIS_PRICE.flatMap(([pattern, price]) => {
    const mount = mounts.find(({ key }) => pattern.test(key));
    return mount ? [{ key: mount.key, price }] : [];
  });

/** BAR armor is priced by the point (CVC:133-147, FWSC:99-104). */
export function barArmorCost(
  barRating: number | undefined,
  points: Readonly<Record<string, number>> | undefined,
  unpriced: Set<string>,
): number {
  const perPoint = BAR_POINT_COST[barRating ?? 0];
  if (perPoint === undefined || !points) {
    unpriced.add(`armor BAR ${barRating ?? 'unknown'}`);
    return 0;
  }
  return perPoint * Object.values(points).reduce((a, b) => a + b, 0);
}

/** Points on the unit, at the BAR rating's price; other armor by the ton (CVC:133-147). */
function supportArmorCost(
  unit: ISupportVehicleCostUnit,
  unpriced: Set<string>,
): number {
  const { type = 'unknown', byLocation, barRating } = unit.armor ?? {};
  if (type !== 'BAR')
    return armorCost(
      {
        techBase: unit.componentTechBases?.armor ?? unit.techBase,
        armor: { type, allocation: byLocation },
      },
      unpriced,
    );
  return barArmorCost(barRating, byLocation, unpriced);
}

/**
 * C-bills a clip of the infantry weapons a support vehicle mounts with more
 * than one: InfantryRifleAutoRifleWeapon.java:81; InfantrySupportLaserWeapon
 * sets none. The catalog has no clip prices.
 */
const CLIP_COST: Readonly<Record<string, number>> = {
  'infantryassaultrifle-registry': 2,
  'support-laser-registry': 0,
};

/** Every clip after the first is paid for (CostCalculator.java:178-182). */
function extraClipCost(
  mounts: readonly IUnitMount[],
  unpriced: Set<string>,
): number {
  return mounts.reduce((sum, { entry, token }) => {
    const clips = Number(/:SIZE:([\d.]+)/i.exec(token)?.[1] ?? 1);
    if (!entry?.subType?.startsWith('Infantry') || clips <= 1) return sum;
    const price = CLIP_COST[entry.id];
    if (price === undefined) unpriced.add(`${token} extra clips`);
    return sum + (clips - 1) * (price ?? 0);
  }, 0);
}

/** Undefined for a design that names no movement. */
export function calculateSupportVehicleCost(
  design: object,
  priceOf: EquipmentPriceLookup,
): IUnitCost | undefined {
  const unit = design as ISupportVehicleCostUnit;
  if (!unit.motionType) return undefined;
  const unpriced = new Set<string>();
  const { tonnage } = unit;
  const { motion, perDoubling } = vehicleMotion(unit.motionType, unpriced);
  const mounts = mountsOf(unit);
  const source = unit.engine?.type ?? '';
  const type = engineType(source, unit.techBase);
  const factor = supportEngineFactor(source, unit.techBase);
  const engineTons =
    type === VehicleOnlyEngineType.NONE
      ? 0
      : computeSupportVehicleEngineWeight(unit.engine?.rating ?? 0, type, {
          tonnage,
          motionType: motion,
          cruiseMP: unit.movement?.cruiseMP ?? 0,
          engineTechRating: unit.engineTechRating,
        });
  if (type !== VehicleOnlyEngineType.NONE && factor === undefined)
    unpriced.add(`engine ${type}`);
  const fitted = fittedChassisMods(mounts);
  const chassisFactor = fitted.reduce((all, { price }) => all * price, 1);
  const rating = unit.structuralTechRating;
  if (rating === undefined) unpriced.add('structural tech rating');
  // CVC:154-163: chassis, engine and armor together, raised by the tech rating.
  const structural =
    (2_500 *
      supportStructureTons(tonnage, motion, rating, fitted) *
      chassisFactor +
      5_000 * engineTons * (factor ?? 0) +
      supportArmorCost(unit, unpriced)) *
    (0.5 + (rating ?? 0) * 0.25);
  const context: IVehicleItemContext = {
    tonnage,
    engineRating: unit.engine?.rating ?? 0,
    supportEngineTons: engineTons,
    baseChassisSponsonPintleWeight: unit.baseChassisSponsonPintleWeight,
    isOmni: unit.isOmni,
    equipment: unit.equipment ?? [],
    mounts,
    priceOf,
    unpriced,
  };
  const parts =
    structural +
    weaponSupportCost(
      {
        // Support engines give no free heat sinks (Engine.java:482). Small
        // support vehicles need no amplifiers (Entity.java:16152).
        free: 0,
        amplifiers:
          !isSmallSupportVehicle(tonnage) && requiresPowerAmplifiers(type),
      },
      unit.armor?.type ?? 'unknown',
      mounts,
      (tons) => standardTons(tons, context),
      unpriced,
    ) +
    vehicleEquipmentCost(unit, context) +
    extraClipCost(mounts, unpriced);
  // CVC:251-259: ships grow far slower than on a combat vehicle.
  const afloat =
    motion === GroundMotionType.NAVAL ||
    motion === GroundMotionType.HYDROFOIL ||
    motion === GroundMotionType.SUBMARINE;
  const exact =
    parts *
    (unit.isOmni ? 1.25 : 1) *
    (1 + tonnage / (afloat ? 100_000 : perDoubling));
  return { total: wholeCents(exact), unpriced: Array.from(unpriced) };
}
