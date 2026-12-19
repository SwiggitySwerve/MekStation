/**
 * The Atlas takes the first activation against the Marauder. Legacy
 * budget and disclosure checks can also start on the six-phase path.
 *
 * @spec openspec/changes/version-battle-turn-sequence/specs/multiplayer-game-surface/spec.md
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import type {
  IGameSession,
  IHexCoordinate,
  IMovementCapability,
} from '@/types/gameplay';
import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { GameSide } from '@/types/gameplay';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import {
  coordToKey,
  hexDistance,
  hexNeighbors,
} from '@/utils/gameplay/hexMath';
import {
  chooseFirstMover,
  rollInitiative,
} from '@/utils/gameplay/turnSequence';

export const SEATS: readonly IMatchSeat[] = [
  {
    slotId: 'alpha-1',
    side: 'Alpha',
    seatNumber: 1,
    occupant: { playerId: 'pid_host', displayName: 'Host' },
    kind: 'human',
    ready: true,
  },
  {
    slotId: 'bravo-1',
    side: 'Bravo',
    seatNumber: 1,
    occupant: { playerId: 'pid_guest', displayName: 'Guest' },
    kind: 'human',
    ready: true,
  },
];

export const CAPABILITY: IMovementCapability = {
  walkMP: 3,
  runMP: 5,
  jumpMP: 0,
};
export const CAPABILITIES = new Map([
  ['player-1', CAPABILITY],
  ['opponent-1', CAPABILITY],
]);

export function hostedMovementSession(
  sequencedTurns = true,
  id = 'match-fixture',
): IGameSession {
  const created = startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        {
          id: 'player-1',
          name: 'Atlas',
          side: GameSide.Player,
          unitRef: 'atlas-as7-d',
          pilotRef: 'pilot-1',
          gunnery: 4,
          piloting: 5,
        },
        {
          id: 'opponent-1',
          name: 'Marauder',
          side: GameSide.Opponent,
          unitRef: 'marauder-mad-3r',
          pilotRef: 'pilot-2',
          gunnery: 4,
          piloting: 5,
        },
      ],
      {
        sequencedTurns,
        id,
        createdAt: '2026-05-19T00:00:00.000Z',
      },
    ),
    GameSide.Player,
  );
  if (!sequencedTurns)
    return advancePhase(rollInitiative(created, GameSide.Player));
  const dice = [6, 6, 1, 1];
  const rolled = rollInitiative(created, undefined, () => dice.shift()!);
  return advancePhase(
    chooseFirstMover(rolled, GameSide.Player, GameSide.Player),
  );
}

export function freeNeighbour(mirror: IGameSession): IHexCoordinate {
  const origin = mirror.currentState.units['player-1'].position;
  return hexNeighbors(origin).find(
    (hex) =>
      Object.values(mirror.currentState.units).every(
        (unit) => coordToKey(unit.position) !== coordToKey(hex),
      ) && hexDistance(hex, { q: 0, r: 0 }) <= mirror.config.mapRadius,
  )!;
}
