/** @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md */
import type {
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
  IUnitFellPayload,
} from '@/types/gameplay';
import type { IPSRTriggerTarget } from '@/types/gameplay/GameSessionStateTypes';

import { plural } from '@/utils/formatting/plural';

import { rollComparison } from './rollReadout';

/** The sheet and the event log show the target supplied by the game. */
export function pilotingTargetLabel(check: IPSRTriggerTarget): string {
  if (check.automaticFailure === true) return 'automatic failure';
  return Number.isFinite(check.fixedTargetNumber)
    ? `TN ${check.fixedTargetNumber}+`
    : 'PSR required';
}

function checkLabel(reason: string, result?: string): string {
  const fields = ['Piloting check'];
  if (typeof reason === 'string' && reason.trim()) fields.push(reason);
  if (result) fields.push(result);
  return fields.join(' · ');
}

export function pilotingTriggerText(check: IPSRTriggeredPayload): string {
  if (typeof check.reason !== 'string' || !check.reason.trim())
    return 'Piloting check';
  return checkLabel(check.reason, pilotingTargetLabel(check));
}

export function pilotingResultText(check: IPSRResolvedPayload): string {
  const { reason, roll, targetNumber, passed } = check;
  if (check.automaticFailure === true)
    return checkLabel(reason, pilotingTargetLabel(check));
  if (roll === 0 && targetNumber === 0 && passed === false)
    return checkLabel(reason, 'not rolled');
  if (
    !Number.isFinite(roll) ||
    targetNumber === undefined ||
    !Number.isFinite(targetNumber) ||
    typeof passed !== 'boolean'
  )
    return checkLabel(reason);
  const verdict = passed ? 'passed' : 'failed';
  const label = check.edgeSuperseded
    ? 'replaced by Edge'
    : check.edgeReroll
      ? `Edge reroll ${verdict}`
      : verdict;
  return checkLabel(reason, label + rollComparison(roll, targetNumber));
}

export function fallText({
  fallDamage,
  pilotDamage,
}: IUnitFellPayload): string {
  if (!Number.isFinite(fallDamage)) return 'Unit fell';
  const wounds =
    Number.isFinite(pilotDamage) && pilotDamage > 0
      ? ` · ${plural(pilotDamage, 'pilot wound')}`
      : '';
  return `Fell · ${fallDamage} damage${wounds}`;
}
