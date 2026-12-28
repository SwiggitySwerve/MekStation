/** Jest steps shared by the version 4 (alternating) turn suites. */
import { expect } from '@jest/globals';

import { GameSide, type IGameSession, type IGameUnit } from '@/types/gameplay';

import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '../gameSessionCore';
import { chooseFirstMover } from '../turnSequence';
import { rebuild } from './replayForms.test-helpers';
import { sequencedConfig } from './sequencedRoster';

/** The JSON rebuild of the log, which must reach the live state. */
export function cold(session: IGameSession): IGameSession {
  const restored = rebuild(session);
  expect(restored.currentState).toEqual(session.currentState);
  return restored;
}

/**
 * A radius-8 alternating battle in its first movement phase, the Player side
 * having won initiative and chosen to move first.
 */
export function startSequencedMovement(
  id: string,
  units: readonly IGameUnit[],
): IGameSession {
  const session = startGame(
    createGameSession(sequencedConfig(8), units, {
      id,
      sequencedTurns: true,
    }),
    GameSide.Player,
  );
  const rolled = rollInitiative(session, undefined, () => 4);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}
