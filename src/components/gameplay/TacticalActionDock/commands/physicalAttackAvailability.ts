/**
 * Whether a physical attack command can be given now, from the rules'
 * projection of the selected target.
 */
import type { ITacticalCommandContext } from '@/types/gameplay';
import type {
  IPhysicalAttackOption,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { REASON_COPY } from '../../PhysicalAttackPanel.helpers';

/** Whether an active unit that may act has an enemy selected. */
export function requireActiveAndTarget(ctx: {
  activeUnitId: string | null;
  canAct: boolean;
  targetUnitId: string | null;
}): { available: true } | { available: false; reason: string } {
  if (!ctx.activeUnitId)
    return { available: false, reason: 'No unit is active.' };
  if (!ctx.canAct) return { available: false, reason: 'Not your turn.' };
  if (!ctx.targetUnitId) {
    return { available: false, reason: 'Select an enemy target first.' };
  }
  return { available: true };
}

/** Whether the rules' projection lets one of `attackTypes` at the target. */
export function requireProjectedPhysicalAttack(
  ctx: ITacticalCommandContext,
  attackTypes: readonly PhysicalAttackType[],
): { available: true } | { available: false; reason: string } {
  const base = requireActiveAndTarget(ctx);
  if (!base.available) return base;

  const projectedOption = ctx.targetPhysicalAttackOption;
  if (projectedOption && attackTypes.includes(projectedOption.attackType)) {
    return physicalOptionAvailability(projectedOption);
  }

  const projectedOptions =
    ctx.targetPhysicalAttackOptions?.filter((option) =>
      attackTypes.includes(option.attackType),
    ) ?? [];
  if (projectedOptions.length === 0) {
    return { available: true };
  }
  if (projectedOptions.some(isPhysicalOptionAvailable)) {
    return { available: true };
  }

  const firstBlockedOption = projectedOptions[0];
  return firstBlockedOption
    ? physicalOptionAvailability(firstBlockedOption)
    : { available: true };
}

/** One projected option as a command's availability. */
function physicalOptionAvailability(
  option: IPhysicalAttackOption,
): { available: true } | { available: false; reason: string } {
  if (isPhysicalOptionAvailable(option)) return { available: true };

  return {
    available: false,
    reason: physicalProjectionBlockedReason(option),
  };
}

/** Whether the projection allows this option. */
export function isPhysicalOptionAvailable(
  option: IPhysicalAttackOption,
): boolean {
  return option.toHit.allowed && option.restrictionsFailed.length === 0;
}

/** Why a projected option is blocked. */
function physicalProjectionBlockedReason(
  projectedOption: IPhysicalAttackOption,
): string {
  const reasonCode =
    projectedOption.restrictionsFailed[0] ??
    projectedOption.toHit.restrictionReasonCode;

  return (
    projectedOption.toHit.restrictionReason ??
    (reasonCode ? REASON_COPY[reasonCode] : undefined) ??
    'Physical attack is blocked by the current projection.'
  );
}
