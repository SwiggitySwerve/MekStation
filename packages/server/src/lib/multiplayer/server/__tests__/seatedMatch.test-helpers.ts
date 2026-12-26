/** A hosted match in which one player may hold several seats. */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { buildMatchRoster } from '@/lib/multiplayer/matchRoster';
import { sideAssignmentsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import {
  defaultSeats,
  type IMatchSeat,
  type TeamLayout,
} from '@/types/multiplayer/Lobby';

import { CrewBattle } from './coopUnitControl.test-helpers';

/** A battle whose seats, in order, are played by these; null is the computer. */
export async function openSeated(
  layout: TeamLayout,
  players: readonly (string | null)[],
  config: Partial<IMatchMeta['config']> = {},
  authority = false,
): Promise<CrewBattle> {
  const seated = (meta: IMatchMeta): IMatchMeta => {
    const { unitRef } = meta.unitBootstrap![0];
    const seats: IMatchSeat[] = defaultSeats(layout).map((seat, index) => {
      const playerId = players[index];
      return {
        ...seat,
        kind: playerId ? 'human' : 'ai',
        occupant: playerId ? { playerId, displayName: playerId } : null,
        ready: true,
      };
    });
    return {
      ...meta,
      config: { ...meta.config, ...config },
      layout,
      seats,
      sideAssignments: sideAssignmentsOfSeats(seats),
      playerIds: Array.from(new Set(players.flatMap((id) => id ?? []))),
      unitBootstrap: buildMatchRoster(layout, {}, meta.config.mapRadius).map(
        ({ side, startHex }, index) => ({
          unitId: `unit-${index + 1}`,
          unitRef,
          side,
          startHex,
        }),
      ),
    };
  };
  const battle = await CrewBattle.open({
    versus: true,
    authority,
    neverJoined: ['host', 'guest'],
    meta: seated,
  });
  // Only the reconnect timer is simulated; the store and queue are real.
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setInterval',
      'clearInterval',
    ],
  });
  for (const id of new Set(players)) if (id) await battle.join(id);
  return battle;
}
