/** The P2P opening the PSR wiring tests translate a guest move in. */

import { makeUnit } from '@/engine/__tests__/interactiveTerrainPsr.test-helpers';
import { GameSide, type IGameSession } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';

export const HOST = 'host-peer';
export const GUEST = 'guest-peer';

/** Turn 1 Movement between `host-0` and `guest-0`. */
export function openP2pMovement(): IGameSession {
  let session = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
    },
    [
      makeUnit('host-0', GameSide.Player),
      makeUnit('guest-0', GameSide.Opponent),
    ],
    {
      id: 'match-1',
      createdAt: '2026-04-30T00:00:00.000Z',
      hostPeerId: HOST,
      guestPeerId: GUEST,
      sideOwners: { [GameSide.Player]: HOST, [GameSide.Opponent]: GUEST },
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  return advancePhase(session);
}
