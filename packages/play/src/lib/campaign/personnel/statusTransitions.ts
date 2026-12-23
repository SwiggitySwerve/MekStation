import {
  DEPARTED_UNIT_STATUSES,
  isDead,
} from '@/lib/campaign/personnel/statusRules';
import { PersonnelStatus } from '@/types/campaign/enums/PersonnelStatus';

export interface IStatusTransitionResult {
  readonly valid: boolean;
  readonly reason?: string;
  readonly sideEffects: readonly IStatusTransitionEffect[];
}

export type IStatusTransitionEffect =
  | { type: 'clear_unit_assignment' }
  | { type: 'clear_doctor_assignment' }
  | { type: 'clear_tech_jobs' }
  | { type: 'set_death_date'; date?: string }
  | { type: 'set_retirement_date'; date?: string }
  | { type: 'clear_retirement_date' }
  | { type: 'release_commander_flag' };

/**
 * Employment-departure statuses for transition side effects: the canonical
 * `DEPARTED_UNIT_STATUSES` owner plus `RETIRED` (which sets a retirement date
 * and releases command even though `isDepartedUnit(RETIRED)` stays false for
 * roster-retention rules).
 */
function isDepartureTransitionStatus(status: PersonnelStatus): boolean {
  return (
    status === PersonnelStatus.RETIRED || DEPARTED_UNIT_STATUSES.has(status)
  );
}

export function validateStatusTransition(
  from: PersonnelStatus,
  to: PersonnelStatus,
): IStatusTransitionResult {
  if (isDead(from) && to !== from) {
    return {
      valid: false,
      reason: isDead(to)
        ? 'Cannot change cause of death for deceased personnel'
        : 'Cannot transition from dead status to non-dead status',
      sideEffects: [],
    };
  }

  const sideEffects = getTransitionSideEffects(from, to);

  return {
    valid: true,
    sideEffects,
  };
}

export function getTransitionSideEffects(
  from: PersonnelStatus,
  to: PersonnelStatus,
): readonly IStatusTransitionEffect[] {
  const effects: IStatusTransitionEffect[] = [];

  const fromIsDead = isDead(from);
  const toDead = isDead(to);
  const fromDeparted = isDepartureTransitionStatus(from);
  const toDeparted = isDepartureTransitionStatus(to);

  if (toDead && !fromIsDead) {
    effects.push({ type: 'set_death_date' });
    effects.push({ type: 'clear_unit_assignment' });
    effects.push({ type: 'clear_doctor_assignment' });
    effects.push({ type: 'clear_tech_jobs' });
    effects.push({ type: 'release_commander_flag' });
  }

  if (toDeparted && !fromDeparted) {
    effects.push({ type: 'set_retirement_date' });
    effects.push({ type: 'release_commander_flag' });
  }

  if (fromDeparted && !toDeparted && !toDead) {
    effects.push({ type: 'clear_retirement_date' });
  }

  return effects;
}
