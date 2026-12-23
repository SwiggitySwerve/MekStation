import { isDead } from '@/lib/campaign/personnel/statusRules';
import {
  formatModelCheckFailure,
  verifyStateMachine,
} from '@/test-utils/stateMachineModelChecker';
import {
  ALL_PERSONNEL_STATUSES,
  PersonnelStatus,
} from '@/types/campaign/enums/PersonnelStatus';

import {
  getTransitionSideEffects,
  validateStatusTransition,
} from '../statusTransitions';

interface IPersonnelModelState {
  readonly status: PersonnelStatus;
  readonly hasDeathDate: boolean;
  readonly hasRetirementDate: boolean;
  readonly isCommander: boolean;
  readonly hasUnitAssignment: boolean;
}

describe('personnel statusTransitions exhaustive BFS model check', () => {
  it('proves dead-state terminal absorption, commander release on death, and side-effect invariants across all 37 statuses', () => {
    const result = verifyStateMachine<IPersonnelModelState, PersonnelStatus>({
      initialState: {
        status: PersonnelStatus.ACTIVE,
        hasDeathDate: false,
        hasRetirementDate: false,
        isCommander: true,
        hasUnitAssignment: true,
      },
      actions: ALL_PERSONNEL_STATUSES,
      step: (from, to) => {
        const validation = validateStatusTransition(from.status, to);
        if (!validation.valid) return null;

        let hasDeathDate = from.hasDeathDate;
        let hasRetirementDate = from.hasRetirementDate;
        let isCommander = from.isCommander;
        let hasUnitAssignment = from.hasUnitAssignment;

        for (const effect of validation.sideEffects) {
          switch (effect.type) {
            case 'set_death_date':
              hasDeathDate = true;
              break;
            case 'set_retirement_date':
              hasRetirementDate = true;
              break;
            case 'clear_retirement_date':
              hasRetirementDate = false;
              break;
            case 'release_commander_flag':
              isCommander = false;
              break;
            case 'clear_unit_assignment':
              hasUnitAssignment = false;
              break;
            case 'clear_doctor_assignment':
            case 'clear_tech_jobs':
              break;
          }
        }

        return {
          status: to,
          hasDeathDate,
          hasRetirementDate,
          isCommander,
          hasUnitAssignment,
        };
      },
      stateKey: (s) =>
        `${s.status}|${Number(s.hasDeathDate)}${Number(s.hasRetirementDate)}${Number(s.isCommander)}${Number(s.hasUnitAssignment)}`,
      invariants: [
        {
          name: 'dead-personnel-has-death-date-and-no-command-or-unit',
          check: (s) =>
            !isDead(s.status) ||
            (s.hasDeathDate && !s.isCommander && !s.hasUnitAssignment),
          describeFailure: (s) =>
            `dead status ${s.status} has hasDeathDate=${s.hasDeathDate}, isCommander=${s.isCommander}, hasUnitAssignment=${s.hasUnitAssignment}`,
        },
        {
          name: 'active-personnel-has-no-death-or-retirement-date',
          check: (s) =>
            s.status !== PersonnelStatus.ACTIVE ||
            (!s.hasDeathDate && !s.hasRetirementDate),
        },
      ],
      transitionInvariants: [
        {
          name: 'dead-cause-is-absorbing-no-change-to-other-status',
          check: (from, to) => !isDead(from.status) || to === from.status,
          describeFailure: (from, to) =>
            `dead status ${from.status} illegally transitioned to ${to}`,
        },
        {
          name: 'validate-and-side-effects-agree',
          check: (from, to) => {
            const effects = getTransitionSideEffects(from.status, to);
            const validation = validateStatusTransition(from.status, to);
            return (
              validation.valid &&
              validation.sideEffects.length === effects.length
            );
          },
        },
      ],
      maxStates: 5_000,
    });

    if (!result.proved) {
      throw new Error(formatModelCheckFailure(result, (a) => a));
    }
    expect(result.proved).toBe(true);
    expect(result.statesExplored).toBeGreaterThan(37);
  });
});
