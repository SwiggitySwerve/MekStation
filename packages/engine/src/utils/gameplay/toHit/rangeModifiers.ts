import type { RangeBracket } from '@/types/gameplay';
import type { IToHitModifierDetail } from '@/types/gameplay';

import {
  getMinimumRangePenalty,
  rangeBracketForLimits as getRangeBracket,
} from '../range';
export { getRangeBracket };

import { RANGE_MODIFIERS } from './constants';

export function calculateRangeModifier(
  range: number,
  shortRange: number,
  mediumRange: number,
  longRange: number,
  extremeRange?: number,
): IToHitModifierDetail {
  const bracket = getRangeBracket(
    range,
    shortRange,
    mediumRange,
    longRange,
    extremeRange,
  );
  const value = RANGE_MODIFIERS[bracket];

  return {
    name: `Range (${bracket})`,
    value,
    source: 'range',
    description: `Target at ${range} hexes: ${bracket} range`,
  };
}

export function getRangeModifierForBracket(
  bracket: RangeBracket,
): IToHitModifierDetail {
  return {
    name: `Range (${bracket})`,
    value: RANGE_MODIFIERS[bracket],
    source: 'range',
    description: `${bracket} range modifier`,
  };
}

export function calculateMinimumRangeModifier(
  range: number,
  minRange: number,
): IToHitModifierDetail | null {
  if (minRange <= 0) return null;

  const penalty = getMinimumRangePenalty(range, { minimum: minRange });
  if (penalty === 0) return null;
  return {
    name: 'Minimum Range',
    value: penalty,
    source: 'range',
    description: `Target inside minimum range (${minRange}): +${penalty}`,
  };
}

/** A geometric or sensor refusal carries an unbounded range term. A finite
 * total over 12 is a difficult shot and remains representable in the log. */
export function impossibleRangeModifier(
  modifiers: readonly IToHitModifierDetail[],
): IToHitModifierDetail | undefined {
  return modifiers.find(
    (mod) => mod.source === 'range' && !Number.isFinite(mod.value),
  );
}
