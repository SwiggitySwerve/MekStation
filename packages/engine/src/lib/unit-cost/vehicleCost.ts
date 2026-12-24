/**
 * The C-bill price of a canonical combat vehicle, after MegaMek 48fcb2f64
 * common/cost/CombatVehicleCostCalculator.java ("CVC"). Support vehicles follow
 * other rules and are not priced here. A part whose price MegaMek works out
 * from the unit is named in `unpriced`, apart from the few priced below.
 */
import {
  mapEngineType,
  mapTechBase,
} from '@/services/units/unitLoaderService/componentMappers';
import { EngineType } from '@/types/construction/EngineType';
import { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { isNonExplosiveAmmo } from '@/utils/construction/battleValueExplosivePenalties';
import { countsTowardTargetingComputer } from '@/utils/construction/targetingComputerMass';
import { computeVehicleControlsLiftWeights } from '@/utils/construction/vehicle/controlsLift';
import {
  computePowerAmplifierWeight,
  isPowerAmplifierEnergyWeapon,
  requiresPowerAmplifiers,
} from '@/utils/construction/vehicle/powerAmplifier';
import { computeVehicleStructureWeight } from '@/utils/construction/vehicle/structure';
import { getCatalogHeatNeutralWeaponHeat } from '@/utils/construction/vehicle/supportPayload';
import { isFireWeaponCategory } from '@/utils/equipment/ammunitionCompatibility';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { IUnitCost } from './mechCost';
import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import {
  AMMUNITION,
  ammunitionCost,
  catalogItem,
  EXPLOSIVE_ITEM,
  oneShotAmmoPrice,
} from './mechEquipmentCost';
import { armorCost, engineCost } from './mechSystemCost';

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
  readonly extraCrewSeats?: number;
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

/** Hull changes that cost nothing themselves and raise the total (CVC:263-275). */
const SEALED_HULL = /flotationhull$|environmentalsealing/;
const OFF_ROAD = /offroad/;

/** common/equipment/Engine.java:480-495. */
function freeHeatSinks(type: EngineType): number {
  if (type === EngineType.ICE) return 0;
  if (type === EngineType.FUEL_CELL) return 1;
  return type === EngineType.FISSION ? 5 : 10;
}

/** One mounted weapon, item or ammunition bin of the file. */
function mountsOf(unit: IVehicleCostUnit) {
  return (unit.equipment ?? []).map(({ name, location }) => {
    const token = name.replace(/(?::OMNI|\(ST\))+$/i, '').trim();
    const key = token.toLowerCase().replace(/[^a-z0-9]/g, '');
    const entry = AMMUNITION.test(key) ? undefined : catalogItem(token, unit);
    return {
      token,
      key,
      location,
      entry,
      weapon: !!entry && isFireWeaponCategory(entry.category),
    };
  });
}

type VehicleMount = ReturnType<typeof mountsOf>[number];

/** A weight every one of these weapons must have; an unknown one is named. */
function tonsOf(
  weapons: readonly VehicleMount[],
  unpriced: Set<string>,
): number {
  return weapons.reduce((sum, { entry, token }) => {
    if (entry?.weight === undefined) unpriced.add(`weight of ${token}`);
    return sum + (entry?.weight ?? 0);
  }, 0);
}

/** Heat sinks beyond the engine's own, power amplifiers, turrets (CVC:181-199). */
function weaponSupportCost(
  engine: EngineType,
  armorType: string,
  weapons: readonly VehicleMount[],
  unpriced: Set<string>,
): number {
  const heat = weapons.reduce(
    (sum, { entry }) =>
      sum + ((entry && getCatalogHeatNeutralWeaponHeat(entry)) ?? 0),
    /stealth/i.test(armorType) ? 10 : 0,
  );
  const amplified = requiresPowerAmplifiers(engine)
    ? weapons.filter(
        ({ entry }) =>
          entry?.category === 'Energy' &&
          isPowerAmplifierEnergyWeapon({
            ...entry,
            category: EquipmentCategory.ENERGY_WEAPON,
          }),
      )
    : [];
  const turreted = weapons.filter(({ location }) => /^TURRET/.test(location));
  return (
    20_000 * computePowerAmplifierWeight(tonsOf(amplified, unpriced)) +
    2_000 * Math.max(0, heat - freeHeatSinks(engine)) +
    5_000 * ceilToHalfTon(tonsOf(turreted, unpriced) / 10)
  );
}

/** What an item priced from the unit costs; undefined for any other item. */
function variablePrice(
  { key }: VehicleMount,
  unit: IVehicleCostUnit,
  weapons: readonly VehicleMount[],
  unpriced: Set<string>,
): number | undefined {
  if (SEALED_HULL.test(key) || OFF_ROAD.test(key)) return 0;
  if (/^cargo|^liquidstorage/.test(key)) return 0;
  // MiscType.java:1046.
  const radio = /^communicationsequipmentsize(\d+)0$/.exec(key)?.[1];
  if (radio) return Number(radio) * 10_000;
  // MiscType.java:949.
  if (key === 'supercharger') return (unit.engine?.rating ?? 0) * 10_000;
  // MiscType.java:960-964.
  const computer = /^(is|cl)targetingcomputer$/.exec(key)?.[1];
  if (!computer) return undefined;
  const aimed = weapons.filter(
    ({ entry }) =>
      entry &&
      countsTowardTargetingComputer(entry.id, EquipmentCategory.ENERGY_WEAPON),
  );
  return (
    10_000 * Math.ceil(tonsOf(aimed, unpriced) / (computer === 'is' ? 4 : 5))
  );
}

/** Weapons, equipment, ammunition and implicit Clan CASE (CostCalculator.java:117). */
function equipmentCost(
  unit: IVehicleCostUnit,
  mounts: readonly VehicleMount[],
  weapons: readonly VehicleMount[],
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const explosive = new Set(
    mounts.filter((m) => EXPLOSIVE_ITEM.test(m.key)).map((m) => m.location),
  );
  let cost = 0;
  for (const mount of mounts) {
    if (AMMUNITION.test(mount.key)) continue;
    const variable = variablePrice(mount, unit, weapons, unpriced);
    const price =
      variable ?? (mount.entry && priceOf(mount.entry.id, 'equipment'));
    const shot = oneShotAmmoPrice(mount, priceOf);
    if (price === undefined || (price === 0 && variable === undefined))
      unpriced.add(mount.token);
    else cost += price;
    if (shot === undefined) unpriced.add(`${mount.token} one-shot ammunition`);
    else if (shot !== 'not one-shot') cost += shot;
  }
  cost += ammunitionCost(
    mounts.filter(({ key }) => AMMUNITION.test(key)),
    priceOf,
    unpriced,
    explosive,
  );
  // Tank.java:1838-1855.
  const clan = (unit.componentTechBases?.chassis ?? unit.techBase) === 'CLAN';
  const cases = mounts.filter(({ key }) => /^(is|cl)case$/.test(key)).length;
  return cost + (clan ? 50_000 * Math.max(0, explosive.size - cases) : 0);
}

/** Price a combat vehicle; `priceOf` supplies the equipment catalog's prices. */
export function calculateVehicleCost(
  unit: IVehicleCostUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const { tonnage } = unit;
  const motionType = Object.values(GroundMotionType).find(
    (one) => one.toLowerCase() === unit.motionType.toLowerCase(),
  );
  const perDoubling = TONS_PER_DOUBLING.find(
    ([, modes]) => motionType !== undefined && modes.includes(motionType),
  )?.[0];
  if (!motionType || !perDoubling) unpriced.add(`movement ${unit.motionType}`);
  const motion = motionType ?? GroundMotionType.TRACKED;
  const mounts = mountsOf(unit);
  const weapons = mounts.filter(({ weapon }) => weapon);
  const { controls, lift } = computeVehicleControlsLiftWeights({
    tonnage,
    motionType: motion,
    hasNoControlSystems: unit.hasNoControlSystems,
  });
  const armorType = unit.armor?.type ?? 'unknown';
  const engine = mapEngineType(
    unit.engine?.type ?? '',
    mapTechBase(unit.techBase),
  );
  const parts =
    engineCost(unit, unpriced) +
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
    weaponSupportCost(engine, armorType, weapons, unpriced) +
    equipmentCost(unit, mounts, weapons, priceOf, unpriced) +
    // CVC:189.
    100 * (unit.extraCrewSeats ?? 0);
  const has = (item: RegExp) => mounts.some(({ key }) => item.test(key));
  const exact =
    parts *
    (unit.isOmni ? 1.25 : 1) *
    (1 + tonnage / (perDoubling ?? Number.POSITIVE_INFINITY)) *
    (has(SEALED_HULL) ? 1.25 : 1) *
    (has(OFF_ROAD) ? 1.2 : 1);
  return {
    // CVC:277-279 rounds up; drop binary noise below a hundredth of a cent.
    total: Math.ceil(Math.round(exact * 10_000) / 100) / 100,
    unpriced: Array.from(unpriced),
  };
}
