import { roundTonnage } from '@/utils/physical/tonnage';
import {
  ceilToHalfTon,
  isValidWeight,
  roundWeightToNearestKg,
} from '@/utils/physical/weightUtils';

/**
 * Standard final construction mass in tons. BattleMechs and combat vehicles
 * round the sum to kilograms before applying the half-ton ceiling. Support
 * vehicles and units using kilogram construction have their own final rules.
 * MegaMek 48fcb2f64, TestEntity.java:339–341,355–357,993–1003,2069–2078.
 */
export function roundStandardConstructionMass(exactTons: number): number {
  if (!isValidWeight(exactTons)) return NaN;
  const tons = roundWeightToNearestKg(exactTons);
  // ceilToHalfTon uses zero as a display fallback for nonfinite inputs.
  if (!Number.isFinite(tons)) return NaN;
  return tons === 0 ? 0 : ceilToHalfTon(tons);
}

/**
 * MekStation measures the completed sum once, to 0.01 t. Applying the
 * verifier's final half-ton ceiling here would consume real free space.
 * Keep the exact sum available to both calculations.
 */
export function constructionAllocation(exactTons: number): number {
  return isValidWeight(exactTons) ? roundTonnage(exactTons) : NaN;
}
