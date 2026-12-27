/**
 * Whether a physical attack command can be given now, from the rules'
 * projection of the selected target.
 */
import type {
  CommandAvailability,
  ITacticalCommandContext,
} from '@/types/gameplay';
import type {
  IPhysicalAttackOption,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks/types';

import { REASON_COPY } from '../../PhysicalAttackPanel.helpers';
import { requireActiveAndTarget } from './commandDescriptorHelpers';

/** Whether the rules' projection lets one of `attackTypes` at the target. */
export function requireProjectedPhysicalAttack(
  ctx: ITacticalCommandContext,
  attackTypes: readonly PhysicalAttackType[],
): CommandAvailability {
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
  const [firstBlockedOption] = projectedOptions;
  if (!firstBlockedOption || projectedOptions.some(isPhysicalOptionAvailable)) {
    return { available: true };
  }
  return physicalOptionAvailability(firstBlockedOption);
}

/** One projected option as a command's availability. */
function physicalOptionAvailability(
  option: IPhysicalAttackOption,
): CommandAvailability {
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
