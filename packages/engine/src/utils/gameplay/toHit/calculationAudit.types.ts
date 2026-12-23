import type { IToHitModifier } from '@/types/gameplay';

/**
 * Modifier observation accepted by the read-only ranged attack calculation
 * audit. Works with both `IToHitModifier` (events/projections) and
 * `IToHitModifierDetail` (`calculateToHit`).
 */
export type RangedAttackModifierObservation = Pick<
  IToHitModifier,
  'name' | 'value' | 'source' | 'description'
>;
