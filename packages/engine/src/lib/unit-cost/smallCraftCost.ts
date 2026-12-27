/**
 * The C-bill price of a small craft, after MegaMek 48fcb2f64
 * common/cost/SmallCraftCostCalculator.java. Its systems are a DropShip's too.
 */
import { aerospaceFuelWeight } from '@/utils/construction/aerospace/fuelCalculations';
import {
  dropshipEngineMultiplier,
  smallCraftEngineMultiplier,
} from '@/utils/construction/aerospace/sourceControls';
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
    : (dropShip ? dropshipEngineMultiplier : smallCraftEngineMultiplier)(
        unit.originalBuildYear ?? unit.year,
      );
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
    200 *
      aerospaceFuelWeight({
        family: dropShip ? 'dropShip' : 'smallCraft',
        tonnage,
        primitive: unit.armor?.type === 'PRIMITIVE_AERO',
        originalBuildYear: unit.originalBuildYear ?? unit.year,
        fuelPoints: fact(unit, 'fuel', unpriced),
      }) +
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
