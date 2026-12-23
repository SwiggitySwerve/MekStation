/**
 * The C-bill price of a canonical BattleMech, after MegaMek 48fcb2f64
 * common/cost/MekCostCalculator.java ("MCC"). Full head ejection is not priced:
 * unit files do not record it.
 */
import type { IMechCostUnit } from './mechCostSlots';
import type { EquipmentPriceLookup } from './priceLookup';

import { mechCostSlots } from './mechCostSlots';
import { mechEquipmentCost } from './mechEquipmentCost';
import { mechStructureCost, mechSystemCost } from './mechSystemCost';

export type { IMechCostUnit } from './mechCostSlots';

export interface IUnitCost {
  /** C-bills, rounded up to the cent. Leaves out everything in `unpriced`. */
  readonly total: number;
  /** Each part with no known price, once. */
  readonly unpriced: string[];
}

/** MCC:150-157: LAMs and QuadVees pay again for structure and equipment. */
function conversionRate(unit: IMechCostUnit): number {
  if (unit.configuration === 'QuadVee') return 0.5;
  if (unit.configuration !== 'LAM') return 0;
  return /bimodal/i.test(unit.lamType ?? '') ? 0.65 : 0.75;
}

/** MCC:165-171; 1.1f is not exactly 1.1. */
function reputationMultiplier(unit: IMechCostUnit): number {
  if (unit.quirks?.includes('good_rep_1')) return Math.fround(1.1);
  return unit.quirks?.includes('good_rep_2') ? 1.25 : 1;
}

/** Price a BattleMech; `priceOf` supplies the equipment catalog's prices. */
export function calculateMechCost(
  unit: IMechCostUnit,
  priceOf: EquipmentPriceLookup,
): IUnitCost {
  const unpriced = new Set<string>();
  const slots = mechCostSlots(unit);
  if (slots.length === 0) unpriced.add('critical slots');
  const structure = mechStructureCost(unit, slots, unpriced);
  const equipment = mechEquipmentCost(unit, slots, priceOf, unpriced);
  const parts =
    mechSystemCost(unit, slots, unpriced) +
    structure +
    equipment +
    (structure + equipment) * conversionRate(unit);
  // Unit files do not say "Omni"; a pod-mounted item does (MCC:174-178).
  const omni = unit.isOmni || slots.some((slot) => slot.omniPod) ? 1.25 : 1;
  // MCC:181-184: industrial meks are those with industrial structure.
  const industrial = /industrial/i.test(unit.structure?.type ?? '');
  const weight = 1 + unit.tonnage / (industrial ? 400 : 100);
  const exact = parts * reputationMultiplier(unit) * omni * weight;
  return {
    // MCC:186-188 rounds up; drop binary noise below a hundredth of a cent.
    total: Math.ceil(Math.round(exact * 10_000) / 100) / 100,
    unpriced: Array.from(unpriced),
  };
}
