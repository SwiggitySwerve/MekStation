/** A two-unit hosted match and a writer defect for the host's refusal suites. */
import type { InteractiveSession } from '@/engine/InteractiveSession';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameEventType, GameSide } from '@/types/gameplay';

import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { ServerMatchHost } from '../ServerMatchHost';
import { createPersistedHost } from './matchHostPersistence.test-helpers';

export const AT = '2026-11-11T00:00:00.000Z';
export const SEED = 8721;

export async function refusalHost(matchId: string, journalAuthority: boolean) {
  const store = new InMemoryMatchStore({ quiet: true });
  await store.createMatch({
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  });
  const random = new SeededRandom(SEED);
  const host = await createPersistedHost(() =>
    ServerMatchHost.create(matchId, store, {
      mapRadius: 4,
      turnLimit: 5,
      random,
      randomSeed: SEED,
      diceSeed: SEED,
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      journalAuthority,
      gameUnits: [GameSide.Player, GameSide.Opponent].map((side, index) => ({
        id: `mek-${index}`,
        name: `Mek ${index}`,
        unitRef: `mek-${index}`,
        side,
        pilotRef: 'Regular',
        gunnery: 4,
        piloting: 5,
      })),
    }),
  );
  return { host, store, random };
}

/** Appends an event no stored-image reader accepts. */
export function appendUnreadable(
  session: InteractiveSession,
  id: string,
): void {
  const current = session.getSession();
  session.appendEvent({
    id,
    gameId: current.id,
    sequence: current.events.length,
    timestamp: AT,
    type: GameEventType.PSRResolved,
    turn: current.currentState.turn,
    phase: current.currentState.phase,
    payload: {
      unitId: 'mek-0',
      targetNumber: Infinity,
      roll: 0,
      modifiers: 0,
      passed: false,
      reason: 'Injected writer defect',
    },
  });
}
