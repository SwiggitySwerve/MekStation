/**
 * What JumpShips, WarShips and space stations price alike, after MegaMek
 * 48fcb2f64 common/cost/JumpShipCostCalculator.java (WarShip and SpaceStation
 * calculators have the same lines).
 */
import { capitalBaseFuelPointsPerTon } from '@/utils/construction/aerospace/fuelCalculations';

import type { EquipmentPriceLookup } from './priceLookup';

import { largeArmorCost } from './largeCraftArmor';
import { bayCost, docks } from './largeCraftBays';
import { arcsWithGuns, largeCraftEquipmentCost } from './largeCraftEquipment';
import { fact, heatSinkCost, type ILargeCraftUnit } from './largeCraftUnit';

/** Standard, large and huge grav decks by diameter (Jumpship.java:85-86,449-496). */
function gravDeckCost(unit: ILargeCraftUnit, unpriced: Set<string>): number {
  if (!unit.gravDecks) unpriced.add('gravDecks');
  return (unit.gravDecks ?? []).reduce(
    (sum, metres) =>
      sum +
      (metres < 100 ? 5_000_000 : metres <= 250 ? 10_000_000 : 40_000_000),
    0,
  );
}

/** Controls, structure, fittings, bays, HPG and weapons. */
export function capitalCommonCost(
  unit: ILargeCraftUnit,
  priceOf: EquipmentPriceLookup,
  unpriced: Set<string>,
): number {
  if (unit.hasHPG === undefined) unpriced.add('hasHPG');
  // Jumpship.java:1051-1059.
  const fuelPerTon = capitalBaseFuelPointsPerTon(unit.tonnage);
  return (
    200_000 +
    10 * unit.tonnage +
    200_000 +
    5_000 *
      (fact(unit, 'crew', unpriced) + fact(unit, 'passengers', unpriced)) +
    80_000 +
    100_000 +
    10_000 * arcsWithGuns(unit) +
    100_000 * fact(unit, 'structuralIntegrity', unpriced) +
    1_000 +
    25_000 +
    100_000 * docks(unit) +
    ((200 * fact(unit, 'fuel', unpriced)) / fuelPerTon) * 1.02 +
    largeArmorCost(unit, true, unpriced) +
    heatSinkCost(unit, unpriced) +
    5_000 *
      (fact(unit, 'lifeBoats', unpriced) + fact(unit, 'escapePods', unpriced)) +
    gravDeckCost(unit, unpriced) +
    bayCost(unit, unpriced) +
    (unit.hasHPG ? 1_000_000_000 : 0) +
    largeCraftEquipmentCost(unit, priceOf, unpriced)
  );
}

/**
 * The K-F drive's six parts, before any ship's own factor. `sailDivisor` is
 * the tons that add one to the sail, `integrity` the drive's integrity points.
 */
export function jumpDriveCost(
  unit: ILargeCraftUnit,
  sailDivisor: number,
  integrity: number,
  unpriced: Set<string>,
): number {
  if (unit.hasLFBattery === undefined) unpriced.add('hasLFBattery');
  const collars = docks(unit, true);
  const drive =
    60_000_000 +
    75_000_000 * collars +
    (25_000_000 + 5_000_000 * collars) +
    50_000_000 +
    50_000 * integrity +
    50_000 * (30 + unit.tonnage / sailDivisor) +
    (500_000 + 200_000 * collars);
  return drive * (unit.hasLFBattery ? 3 : 1);
}

/** Tons of drive core (Jumpship.java:93-98,849-855). */
export function driveCoreTons(
  unit: ILargeCraftUnit,
  unpriced: Set<string>,
): number {
  const type = fact(unit, 'driveCoreType', unpriced);
  const share =
    type === 4
      ? 0.05 + 0.03 * (unit.jumpRange ?? 0)
      : ([0.95, 0.4525, 0.5, 0][type] ?? 0);
  return Math.ceil(unit.tonnage * share);
}
