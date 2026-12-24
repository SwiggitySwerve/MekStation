/**
 * The C-bill price of a canonical combat vehicle, after MegaMek 48fcb2f64
 * common/cost/CombatVehicleCostCalculator.java ("CVC"). Support vehicles share
 * the equipment rules below; their other rules are in `supportVehicleCost.ts`.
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
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { computeVehicleControlsLiftWeights } from '@/utils/construction/vehicle/controlsLift';
import { NON_FUSION_ENGINE_TYPES } from '@/utils/construction/vehicle/engine';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
  requiresPowerAmplifiers,
} from '@/utils/construction/vehicle/powerAmplifier';
import { computeVehicleStructureWeight } from '@/utils/construction/vehicle/structure';
import { getCatalogHeatNeutralWeaponHeat } from '@/utils/construction/vehicle/supportPayload';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { IUnitCost } from './mechCost';
import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  AMMUNITION,
  EXPLOSIVE_ITEM,
  oneShotAmmoPrice,
} from './mechEquipmentCost';
import { armorCost, engineCost } from './mechSystemCost';
import {
  mountsCost,
  mountsOf,
  tonsOf,
  wholeCents,
  type IUnitMount,
} from './mounts';
import { vehicleBayCost } from './vehicleBays';
import {
  OFF_ROAD,
  SEALED_HULL,
  isVehicleWeapon,
  vehicleItemHeat,
  vehicleItemPrice,
  type IVehicleItemContext,
} from './vehicleItems';

/** The parts of a canonical vehicle file that its price is made from. */
export interface IVehicleCostUnit extends Pick<
  IMechCostUnit,
  'tonnage' | 'techBase' | 'engine' | 'isOmni'
> {
  readonly unitType: string;
  readonly motionType: string;
  readonly componentTechBases?: {
    readonly chassis?: string;
    readonly armor?: string;
  };
  readonly armor?: {
    readonly type: string;
    readonly byLocation?: Readonly<Record<string, number>>;
  };
  readonly hasNoControlSystems?: boolean;
  readonly transporters?: readonly string[];
  readonly baseChassisSponsonPintleWeight?: number;
  readonly equipment?: readonly {
    readonly name: string;
    readonly location: string;
  }[];
}

/**
 * Tons that add 100% to the price, by movement, grouped as in CVC:226-259.
 * These are price divisors; the support vehicle size limits, some of which are
 * the same numbers, belong to utils/construction/vehicle/weightClass.ts.
 */
const TONS_PER_DOUBLING: readonly (readonly [
  tons: number,
  modes: readonly GroundMotionType[],
])[] = [
  [25, [GroundMotionType.WIGE]],
  [30, [GroundMotionType.VTOL]],
  [50, [GroundMotionType.HOVER, GroundMotionType.SUBMARINE]],
  [75, [GroundMotionType.HYDROFOIL]],
  [100, [GroundMotionType.TRACKED]],
  [200, [GroundMotionType.NAVAL, GroundMotionType.WHEELED]],
  [250, [GroundMotionType.RAIL, GroundMotionType.MAGLEV]],
];

/** common/equipment/Engine.java:480-495, for a combat vehicle's engine. */
function freeHeatSinks(type: VehicleEngineType): number {
  if (type === EngineType.FUEL_CELL) return 1;
  if (type === EngineType.FISSION) return 5;
  return NON_FUSION_ENGINE_TYPES.has(type) ? 0 : 10;
}

/** Turrets: what a tenth of the turreted weapons weighs, at 5000 a ton (CVC:185-199). */
function turretCost(
  weapons: readonly IUnitMount[],
  roundTons: (tons: number) => number,
  unpriced: Set<string>,
): number {
  const turreted = weapons.filter(({ location }) => /^TURRET/.test(location));
  return 5_000 * roundTons(tonsOf(turreted, unpriced) / 10);
}

/**
 * Heat sinks beyond the engine's own, power amplifiers and turrets, for both
 * vehicle kinds (CVC:181-199). `free` is what the engine gives, `amplifiers`
 * whether the vehicle needs them. A PPC capacitor weighs 1 t with its PPC
 * (Entity.java:16167-16171, CVC:188-192).
 */
export function weaponSupportCost(
  { free, amplifiers }: { readonly free: number; readonly amplifiers: boolean },
  armorType: string,
  mounts: readonly IUnitMount[],
  roundTons: (tons: number) => number,
  unpriced: Set<string>,
): number {
  const weapons = mounts.filter(isVehicleWeapon);
  const capacitors = mounts.filter(({ key }) => /ppccapacitor/.test(key));
  const heat = weapons.reduce(
    (sum, { entry }) =>
      sum + ((entry && getCatalogHeatNeutralWeaponHeat(entry)) ?? 0),
    (/stealth/i.test(armorType) ? 10 : 0) + vehicleItemHeat(mounts),
  );
  const amplified = amplifiers
    ? weapons.filter(
        ({ entry }) =>
          entry?.category === 'Energy' &&
          isPowerAmplifierEnergyWeapon({
            ...entry,
            category: EquipmentCategory.ENERGY_WEAPON,
          }),
      )
    : [];
  return (
    20_000 *
      computePowerAmplifierWeight(
        tonsOf(
          amplifiers ? [...amplified, ...capacitors] : amplified,
          unpriced,
        ),
      ) +
    2_000 * Math.max(0, heat - free) +
    turretCost([...weapons, ...capacitors], roundTons, unpriced)
  );
}

/**
 * Weapons, equipment, ammunition, implicit Clan CASE (CostCalculator.java:117)
 * and transport bays, for both vehicle kinds.
 */
export function vehicleEquipmentCost(
  unit: IVehicleCostUnit,
  context: IVehicleItemContext,
): number {
  const { mounts, priceOf, unpriced } = context;
  const clan = (unit.componentTechBases?.chassis ?? unit.techBase) === 'CLAN';
  // Gauss ammunition is not explosive, though its name reads like the weapon.
  const inert = 'INERT';
  const explosive = new Set<string>();
  const cost = mountsCost(
    mounts.map((mount) =>
      AMMUNITION.test(mount.key) && EXPLOSIVE_ITEM.test(mount.key)
        ? { ...mount, location: inert }
        : mount,
    ),
    (mount) => vehicleItemPrice(mount, context),
    priceOf,
    unpriced,
    explosive,
  );
  explosive.delete(inert);
  // Plasma ammunition keeps MegaMek's explosive default (AmmoType.java:12143-12223).
  for (const { key, location } of mounts)
    if (/plasma(cannon|rifle)ammo|ammo.*plasma/.test(key))
      explosive.add(location);
  // A one-shot weapon and a support vehicle's infantry weapon carry their own
  // explosive rounds (AmmoType.java:2069).
  for (const mount of mounts)
    if (
      oneShotAmmoPrice(mount, priceOf) !== 'not one-shot' ||
      (context.supportEngineTons !== undefined &&
        mount.entry?.subType?.startsWith('Infantry'))
    )
      explosive.add(mount.location);
  // Tank.java:1838-1855.
  const cases = mounts.filter(({ key }) => /^(is|cl)case$/.test(key)).length;
  return (
    cost +
    (clan ? 50_000 * Math.max(0, explosive.size - cases) : 0) +
    vehicleBayCost(unit.transporters ?? [], clan, unpriced)
  );
}

/** The movement a file names, and the tons that add 100% to its price. */
export function vehicleMotion(
  motion: string,
  unpriced: Set<string>,
): { readonly motion: GroundMotionType; readonly perDoubling: number } {
  const motionType = Object.values(GroundMotionType).find(
    (one) => one.toLowerCase() === motion.toLowerCase(),
  );
  const perDoubling = TONS_PER_DOUBLING.find(
    ([, modes]) => motionType !== undefined && modes.includes(motionType),
  )?.[0];
  if (!motionType || !perDoubling) unpriced.add(`movement ${motion}`);
  return {
    motion: motionType ?? GroundMotionType.TRACKED,
    perDoubling: perDoubling ?? Number.POSITIVE_INFINITY,
  };
}

/** Price a combat vehicle; `priceOf` supplies the equipment catalog's prices. */
export function calculateVehicleCost(
  unit: IVehicleCostUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const { tonnage } = unit;
  const { motion, perDoubling } = vehicleMotion(unit.motionType, unpriced);
  const mounts = mountsOf(unit);
  const { controls, lift } = computeVehicleControlsLiftWeights({
    tonnage,
    motionType: motion,
    hasNoControlSystems: unit.hasNoControlSystems,
  });
  const armorType = unit.armor?.type ?? 'unknown';
  // A trailer's engine "NONE" costs nothing (Engine.getBaseCost, :769-785).
  const noEngine = unit.engine?.type === 'NONE';
  const engine = noEngine
    ? VehicleOnlyEngineType.NONE
    : mapEngineType(unit.engine?.type ?? '', mapTechBase(unit.techBase));
  const context: IVehicleItemContext = {
    tonnage,
    engineRating: unit.engine?.rating ?? 0,
    baseChassisSponsonPintleWeight: unit.baseChassisSponsonPintleWeight,
    isOmni: unit.isOmni,
    equipment: unit.equipment ?? [],
    mounts,
    priceOf,
    unpriced,
  };
  const parts =
    (noEngine ? 0 : engineCost(unit, unpriced)) +
    armorCost(
      {
        techBase: unit.componentTechBases?.armor ?? unit.techBase,
        armor: { type: armorType, allocation: unit.armor?.byLocation },
      },
      unpriced,
    ) +
    10_000 * computeVehicleStructureWeight(tonnage, undefined, motion) +
    10_000 * controls +
    // CVC:204-213.
    (motion === GroundMotionType.VTOL ? 40_000 : 20_000) * lift +
    weaponSupportCost(
      {
        free: freeHeatSinks(engine),
        amplifiers: requiresPowerAmplifiers(engine),
      },
      armorType,
      mounts,
      ceilToHalfTon,
      unpriced,
    ) +
    vehicleEquipmentCost(unit, context);
  const has = (item: RegExp) => mounts.some(({ key }) => item.test(key));
  const exact =
    parts *
    (unit.isOmni ? 1.25 : 1) *
    (1 + tonnage / perDoubling) *
    (has(SEALED_HULL) ? 1.25 : 1) *
    (has(OFF_ROAD) ? 1.2 : 1);
  return {
    // CVC:277-279.
    total: wholeCents(exact),
    unpriced: Array.from(unpriced),
  };
}
