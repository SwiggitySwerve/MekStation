import type { IToHitModifier } from '@/types/gameplay';
import type { IToHitCalculation, IToHitModifierDetail } from '@/types/gameplay';

import { MovementType, type RangeBracket } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { bestTwoOfThreeProbability } from '../naturalAptitude';
import { createBaseModifier } from './baseModifier';
import { PROBABILITY_TABLE } from './constants';
import { calculateHeatModifier } from './environmentModifiers';
import {
  calculateAttackerMovementModifier,
  calculateTMM,
} from './movementModifiers';
import { getRangeModifierForBracket } from './rangeModifiers';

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

export function simpleToHit(
  gunnery: number,
  rangeBracket: RangeBracket,
  attackerMovement: MovementType = MovementType.Stationary,
  targetMovement: MovementType = MovementType.Stationary,
  hexesMoved: number = 0,
  heat: number = 0,
): IToHitCalculation {
  const modifiers: IToHitModifierDetail[] = [
    createBaseModifier(gunnery),
    getRangeModifierForBracket(rangeBracket),
    calculateAttackerMovementModifier(attackerMovement),
    calculateTMM(targetMovement, hexesMoved),
    calculateHeatModifier(heat),
  ];

  return aggregateModifiers(modifiers);
}

export function formatToHitBreakdown(calc: IToHitCalculation): string {
  const lines = calc.modifiers.map((modifier) => {
    const sign = modifier.value >= 0 ? '+' : '';
    return `  ${modifier.name}: ${sign}${modifier.value}`;
  });

  lines.push('  ─────────────');
  lines.push(
    `  Total: ${calc.finalToHit}${calc.impossible ? ' (impossible)' : ''}`,
  );

  if (!calc.impossible) {
    lines.push(`  Probability: ${(calc.probability * 100).toFixed(1)}%`);
  }

  return lines.join('\n');
}
