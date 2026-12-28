import { withUnitState } from '@/__tests__/helpers/sessionState';
import { GameSide, type IGameSession } from '@/types/gameplay';

import { createGameSession, startGame } from '../gameSession';
import { createTestConfig, createTestUnit } from './game.test-helpers';

export function guardianEcmSuites() {
  return [
    { type: 'guardian' as const, sourceEquipmentId: 'ISGuardianECMSuite' },
  ];
}

/**
 * A started game where player-1 has a Triple-Core Processor with VDNI and
 * opponent-1, with a Guardian ECM suite, stands in the same hex.
 */
export function sessionUnderEnemyEcm(): IGameSession {
  const units = [
    createTestUnit({
      id: 'player-1',
      side: GameSide.Player,
      abilities: ['triple_core_processor', 'vdni'],
    }),
    createTestUnit({ id: 'opponent-1', side: GameSide.Opponent }),
  ];
  let session = createGameSession(createTestConfig(), units);
  session = startGame(session, GameSide.Player);
  const { units: states } = session.currentState;
  return withUnitState(session, 'opponent-1', {
    ...states['opponent-1'],
    position: { ...states['player-1'].position },
    ecmSuites: guardianEcmSuites(),
  });
}
