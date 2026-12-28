import { GamePhase, type IGameSession } from '@/types/gameplay';

import { createDamagePSR } from '../pilotingSkillRolls';

/** `session` in the physical phase, with one damage PSR waiting for 'unit'. */
export function withPendingDamagePSR(session: IGameSession): IGameSession {
  return {
    ...session,
    currentState: {
      ...session.currentState,
      phase: GamePhase.PhysicalAttack,
      units: {
        ...session.currentState.units,
        unit: {
          ...session.currentState.units.unit,
          pendingPSRs: [createDamagePSR('unit')],
        },
      },
    },
  };
}
