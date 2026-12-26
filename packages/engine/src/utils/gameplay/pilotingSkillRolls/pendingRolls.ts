import type { IPendingPSR } from '@/types/gameplay';

/**
 * The waiting piloting rolls with one more. A roll that names the leg of its
 * actuator hit shares one roll with the others of that leg: the hardest stays,
 * and of two equal ones the first (MegaMek 48fcb2f64
 * CoreRulesPSR.checkLegActuatorPsrRolls). Any other roll is added at the end.
 */
export function withPendingPsr(
  pending: readonly IPendingPSR[] | undefined,
  added: IPendingPSR,
): readonly IPendingPSR[] {
  const rolls = pending ?? [];
  const waiting =
    added.actuatorLeg === undefined
      ? undefined
      : rolls.find(({ actuatorLeg }) => actuatorLeg === added.actuatorLeg);
  if (!waiting) return [...rolls, added];
  return added.additionalModifier > waiting.additionalModifier
    ? [...rolls.filter((roll) => roll !== waiting), added]
    : rolls;
}
