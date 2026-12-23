import { HEAT_TO_HIT_TABLE } from '@/constants/heat';
import { MovementType, RangeBracket } from '@/types/gameplay';

import { getRangeModifier } from '../range';

/** Public lookup for callers that need the whole bracket table. */
export const RANGE_MODIFIERS: Readonly<Record<RangeBracket, number>> =
  Object.fromEntries(
    Object.values(RangeBracket).map((bracket) => [
      bracket,
      getRangeModifier(bracket),
    ]),
  ) as Record<RangeBracket, number>;

export const ATTACKER_MOVEMENT_MODIFIERS: Readonly<
  Record<MovementType, number>
> = {
  [MovementType.Stationary]: 0,
  [MovementType.Walk]: 1,
  [MovementType.Run]: 2,
  [MovementType.Sprint]: 2,
  [MovementType.Evade]: 2,
  [MovementType.Jump]: 3,
};

export const HEAT_THRESHOLDS = HEAT_TO_HIT_TABLE;

export const PROBABILITY_TABLE: Readonly<Record<number, number>> = {
  2: 1.0,
  3: 35 / 36,
  4: 33 / 36,
  5: 30 / 36,
  6: 26 / 36,
  7: 21 / 36,
  8: 15 / 36,
  9: 10 / 36,
  10: 6 / 36,
  11: 3 / 36,
  12: 1 / 36,
  13: 0,
};

export { TMM_BRACKETS } from '@/constants/movement';
