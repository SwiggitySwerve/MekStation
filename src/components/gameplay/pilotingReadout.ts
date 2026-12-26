import type {
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
  IUnitFellPayload,
} from '@/types/gameplay';
import type { IPSRTriggerTarget } from '@/types/gameplay/GameSessionStateTypes';

import { PSRTrigger } from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import {
  DROP_ON_SWARM_REASON,
  SHAKE_OFF_SWARM_REASON,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { FIRE_CHECK_REASON } from '@/utils/gameplay/unitsInFire';

import { rollComparison } from './rollReadout';

/** The sheet and the event log show the target supplied by the game. */
export function pilotingTargetLabel(check: IPSRTriggerTarget): string {
  if (check.automaticFailure === true) return 'automatic failure';
  return Number.isFinite(check.fixedTargetNumber)
    ? `TN ${check.fixedTargetNumber}+`
    : 'PSR required';
}

/** A MASC or Supercharger roll is no piloting check and has its own name. */
export function boosterCheckName(reasonCode?: string): string | undefined {
  if (reasonCode === PSRTrigger.MASCFailure) return 'MASC check';
  if (reasonCode === PSRTrigger.SuperchargerFailure)
    return 'Supercharger check';
  return undefined;
}

/** What a resolved or pending check is called in the log. */
export function checkName(reasonCode?: string, reason?: string): string {
  if (reason === SHAKE_OFF_SWARM_REASON) return 'Shake off swarm';
  if (reason === DROP_ON_SWARM_REASON) return 'Drop on swarm';
  if (reason === FIRE_CHECK_REASON) return 'Fire check';
  if (reasonCode === PSRTrigger.OutOfControl) return 'Control roll';
  if (reasonCode === PSRTrigger.StructuralStress) return 'Structure check';
  if (reasonCode === PSRTrigger.GForces) return 'G-force check';
  if (reasonCode === PSRTrigger.TakeOff) return 'Take-off roll';
  if (reasonCode === PSRTrigger.Landing) return 'Landing roll';
  if (reasonCode === PSRTrigger.BombBayHit) return 'Bomb bay';
  if (reasonCode === PSRTrigger.FuelAirBlast) return 'Infantry survival';
  return boosterCheckName(reasonCode) ?? 'Piloting check';
}

function checkLabel(
  { reason, reasonCode }: Pick<IPSRResolvedPayload, 'reason' | 'reasonCode'>,
  result?: string,
): string {
  const booster = boosterCheckName(reasonCode);
  const fields = [checkName(reasonCode)];
  if (!booster && typeof reason === 'string' && reason.trim())
    fields.push(reason);
  if (result) fields.push(result);
  return fields.join(' · ');
}

export function pilotingTriggerText(check: IPSRTriggeredPayload): string {
  if (typeof check.reason !== 'string' || !check.reason.trim())
    return 'Piloting check';
  return checkLabel(check, pilotingTargetLabel(check));
}

export function pilotingResultText(check: IPSRResolvedPayload): string {
  const { roll, targetNumber, passed } = check;
  if (check.automaticFailure === true)
    return checkLabel(check, pilotingTargetLabel(check));
  if (roll === 0 && targetNumber === 0 && passed === false)
    return checkLabel(check, 'not rolled');
  if (
    !Number.isFinite(roll) ||
    targetNumber === undefined ||
    !Number.isFinite(targetNumber) ||
    typeof passed !== 'boolean'
  )
    return checkLabel(check);
  if (check.reasonCode === PSRTrigger.BombBayHit)
    return checkLabel(
      check,
      `${passed ? 'holds' : 'explodes'} (rolled ${roll}, explodes on ${targetNumber}+)`,
    );
  const verdict = passed ? 'passed' : 'failed';
  const label = check.edgeSuperseded
    ? 'replaced by Edge'
    : check.edgeReroll
      ? `Edge reroll ${verdict}`
      : verdict;
  const lost = check.altitudeLost
    ? `, ${plural(check.altitudeLost, 'altitude')} lost`
    : '';
  const flight = check.outOfControl ? ` · out of control${lost}` : '';
  return checkLabel(check, label + rollComparison(roll, targetNumber) + flight);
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
