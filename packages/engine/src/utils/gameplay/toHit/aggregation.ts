import type { IToHitModifier } from '@/types/gameplay';
import type { IToHitCalculation, IToHitModifierDetail } from '@/types/gameplay';

import { itemAt } from '@/utils/indexed';

import { bestTwoOfThreeProbability } from '../naturalAptitude';
import { PROBABILITY_TABLE } from './constants';

/**
 * MegaMek 48fcb2f64a1b, TargetRoll.java:328–338 sums all ordinary terms.
 * MekStation represents an impossible ranged roll as 13 after summation.
 */
export function capRangedTargetNumber(total: number): number {
  return Math.min(total, 13);
}

export function rangedTargetNumber(
  modifiers: readonly Pick<IToHitModifierDetail, 'value'>[],
): number {
  return capRangedTargetNumber(
    modifiers.reduce((sum, mod) => sum + mod.value, 0),
  );
}

export function modifiersEqual(
  left: readonly IToHitModifier[],
  right: readonly IToHitModifier[],
): boolean {
  return (
    left.length === right.length &&
    left.every((item, i) => {
      const other = itemAt(right, i);
      return (
        item.name === other.name &&
        item.value === other.value &&
        item.source === other.source &&
        item.description === other.description
      );
    })
  );
}

export function aggregateModifiers(
  modifiers: readonly IToHitModifierDetail[],
  aptitude = false,
): IToHitCalculation {
  const finalToHit = rangedTargetNumber(modifiers);
  const impossible = finalToHit > 12;
  const probability = impossible ? 0 : getProbability(finalToHit, aptitude);

  return {
    baseToHit: modifiers[0]?.value ?? 0,
    modifiers,
    finalToHit,
    impossible,
    probability,
  };
}

export function getProbability(target: number, aptitude = false): number {
  if (aptitude) return bestTwoOfThreeProbability(target);
  if (target <= 2) return 1.0;
  if (target > 12) return 0;
  return PROBABILITY_TABLE[target] ?? 0;
}
