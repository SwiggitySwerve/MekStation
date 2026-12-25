import type {
  IPhysicalAttackRestriction,
  IPhysicalModifier,
  IPhysicalToHitResult,
} from './types';

/** The result for an attack that may not be made. */
export function refusedToHit(
  { reason, reasonCode }: IPhysicalAttackRestriction,
  baseToHit: number,
): IPhysicalToHitResult {
  return {
    baseToHit,
    finalToHit: Infinity,
    modifiers: [],
    allowed: false,
    restrictionReason: reason,
    restrictionReasonCode: reasonCode,
  };
}

/** The base number with every modifier added. */
export function modifiedToHit(
  baseToHit: number,
  modifiers: readonly IPhysicalModifier[],
): IPhysicalToHitResult {
  return {
    baseToHit,
    finalToHit: modifiers.reduce((sum, { value }) => sum + value, baseToHit),
    modifiers,
    allowed: true,
  };
}
