/**
 * The C-bill price of a small craft, after MegaMek 48fcb2f64
 * common/cost/SmallCraftCostCalculator.java. Its systems are a DropShip's too.
 */
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

import type { IUnitCost } from './mechCost';
import type { EquipmentPriceLookup } from './priceLookup';

import { largeArmorCost } from './largeCraftArmor';
import { bayCost, quartersCost } from './largeCraftBays';
import { arcsWithGuns, largeCraftEquipmentCost } from './largeCraftEquipment';
import {
  fact,
  heatSinkCost,
  isClanChassis,
  type ILargeCraftUnit,
} from './largeCraftUnit';
import { wholeCents } from './mounts';

/** Engine tons per ton and thrust by build year (TestSmallCraft.java:236-288). */
function engineMultiplier(year: number, dropShip: boolean): number {
  const [second, third] = dropShip
    ? ([0.0715, 0.0845] as const)
    : ([0.078, 0.091] as const);
  if (year >= 2500) return 0.065;
  if (year >= (dropShip ? 2351 : 2400)) return second;
  if (year >= 2300) return third;
  if (year >= 2251) return dropShip ? 0.091 : 0.0975;
  if (year >= 2201) return dropShip ? 0.1104 : 0.1105;
  if (year >= 2151) return dropShip ? 0.117 : 0.1235;
  return dropShip ? 0.13 : 0.143;
}

/** Tons of fuel tank: points by size (Aero.java:1067, Dropship.java:347-412). */
function fuelTankTons(
  unit: ILargeCraftUnit,
  dropShip: boolean,
  unpriced: Set<string>,
): number {
  let perTon = 80;
  if (dropShip) {
    const column = [400, 800, 1_200, 1_900, 3_000, 20_000, 40_000].filter(
      (from) => unit.tonnage >= from,
    ).length;
    perTon = [80, 70, 60, 50, 40, 30, 20, 10][column] ?? perTon;
  }
  if (unit.armor?.type === 'PRIMITIVE_AERO') {
    // Dropship.java and SmallCraft.java primitiveFuelFactor.
    const year = unit.originalBuildYear ?? unit.year;
    const column = (
      dropShip
        ? [2151, 2201, 2251, 2351, 2400, 2500]
        : [2151, 2201, 2251, 2300, 2400, 2500]
    ).filter((from) => year >= from).length;
    perTon /=
      (dropShip
        ? [2, 1.8, 1.6, 1.4, 1.3, 1.1, 1]
        : [2.2, 1.9, 1.7, 1.5, 1.4, 1.2, 1])[column] ?? 1;
  }
  const tons = Math.round((2 * fact(unit, 'fuel', unpriced)) / perTon) / 2;
  return ceilToHalfTon(tons * 1.02);
}

/** Bridge to weapons, in MegaMek's order (SmallCraftCostCalculator.java:67-97). */
export function smallCraftSystemCost(
  unit: ILargeCraftUnit,
  dropShip: boolean,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  const { tonnage } = unit;
  const thrust = unit.movement?.safeThrust;
  if (thrust === undefined) unpriced.add('thrust');
  const engine = isClanChassis(unit)
    ? 0.061
    : engineMultiplier(unit.originalBuildYear ?? unit.year, dropShip);
  return (
    200_000 +
    10 * tonnage +
    200_000 +
    5_000 *
      (fact(unit, 'crew', unpriced) + fact(unit, 'passengers', unpriced)) +
    80_000 +
    100_000 +
    10_000 * arcsWithGuns(unit) +
    100_000 * fact(unit, 'structuralIntegrity', unpriced) +
    25_000 +
    10 * tonnage +
    1_000 * ceilToHalfTon(tonnage * (thrust ?? 0) * engine) +
    (500 * (thrust ?? 0) * tonnage) / 100 +
    200 * fuelTankTons(unit, dropShip, unpriced) +
    largeArmorCost(unit, false, unpriced) +
    heatSinkCost(unit, unpriced) +
    largeCraftEquipmentCost(unit, priceOf, unpriced)
  );
}

/**
 * A small craft pays for its bays and quarters as equipment
 * (CostCalculator.java:193-222), and its total rises by its weight
 * (SmallCraft.java:804, in Java's single precision).
 */
export function calculateSmallCraftCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const parts =
    smallCraftSystemCost(unit, false, priceOf, unpriced) +
    bayCost(unit, unpriced, false) +
    quartersCost(unit);
  const multiplier = 1 + Math.fround(unit.tonnage / 50);
  return {
    total: wholeCents(parts * multiplier),
    unpriced: Array.from(unpriced),
  };
}
